import { buildPalette, GifWriter } from './gif.js';
import { parseMp4 } from './mp4.js';

const MAX_SIDE = 640;
const MAX_FRAMES = 600;
const PALETTE_SAMPLES = 16;

// 没下载的 GIF 很快释放，但要比后台的缓存（KEEP_MS，1 分钟）活得久；开始下载的多留一会儿
const UNUSED_MS = 90_000;
const DOWNLOADING_MS = 5 * 60_000;
const timers = new Map(); // blob 地址 → 释放它的定时器

function releaseAfter(blobUrl, ms) {
  clearTimeout(timers.get(blobUrl));
  const release = () => {
    URL.revokeObjectURL(blobUrl);
    timers.delete(blobUrl);
  };
  timers.set(blobUrl, setTimeout(release, ms));
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.op === 'keepGif') {
    if (timers.has(msg.blobUrl)) releaseAfter(msg.blobUrl, DOWNLOADING_MS);
    reply({ ok: true });
    return;
  }
  if (msg.op !== 'gif') return;
  convert(msg.url).then(
    (blob) => {
      const blobUrl = URL.createObjectURL(blob);
      releaseAfter(blobUrl, UNUSED_MS);
      reply({ ok: true, blobUrl });
    },
    (err) => reply({ ok: false, error: err.detail ? 'loadFailed' : 'gifFailed', detail: err.detail }),
  );
  return true;
});

async function convert(url) {
  const res = await fetch(url);
  if (!res.ok) throw Object.assign(new Error('loadFailed'), { detail: res.status });
  const buffer = await res.arrayBuffer();
  const mp4 = parseMp4(buffer);
  const gif = (mp4 && (await convertDecoded(mp4).catch(() => null))) ?? (await convertVideo(buffer));
  return new Blob([gif.finish()], { type: 'image/gif' });
}

function createReader(sourceWidth, sourceHeight) {
  const scale = Math.min(1, MAX_SIDE / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  const read = (source) => {
    ctx.drawImage(source, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height).data;
  };
  return { width, height, read };
}

// GIF 的帧间隔以 1/100 秒计；默认 20fps，重复的帧会在写入时合并
function plan(duration) {
  const total = duration * 100;
  const delay = Math.max(5, Math.ceil(total / MAX_FRAMES));
  const frames = Math.max(1, Math.round(total / delay));
  const count = Math.min(PALETTE_SAMPLES, frames);
  return {
    delay,
    times: Array.from({ length: frames }, (_, i) => Math.min(((i + 0.5) * delay) / 100, duration - 0.001)),
    samples: Array.from({ length: count }, (_, s) => Math.floor((s * frames) / count)),
  };
}

// ---------- 快：WebCodecs 从头到尾顺序解码 ----------

function decode({ config, samples }, onFrame) {
  let decoder;
  let decoded = 0;
  return new Promise((resolve, reject) => {
    decoder = new VideoDecoder({
      output: (frame) => {
        try {
          onFrame(frame, decoded++);
        } catch (err) {
          reject(err);
        } finally {
          frame.close();
        }
      },
      error: reject,
    });
    // 别为了提速强制软解（prefer-software）：颜色会和 <video> 里看到的有偏差
    decoder.configure(config);
    for (const sample of samples) decoder.decode(new EncodedVideoChunk(sample));
    decoder.flush().then(resolve, reject);
  })
    .then(() => {
      if (decoded !== samples.length) throw new Error('missing frames');
    })
    .finally(() => decoder?.state !== 'closed' && decoder?.close());
}

async function convertDecoded(mp4) {
  const { delay, times, samples } = plan(mp4.duration);
  // 每个时刻屏幕上显示的是第几帧（解码器按显示顺序输出）
  const shownAt = mp4.samples.map((s) => s.timestamp / 1e6).sort((a, b) => a - b);
  let k = 0;
  const frameAt = times.map((t) => {
    while (shownAt[k + 1] <= t) k++;
    return k;
  });
  const countBy = (list) => list.reduce((map, i) => map.set(i, (map.get(i) ?? 0) + 1), new Map());

  // 先解一遍取调色板，再解一遍编码：解码很快，这样不用把所有帧都留在内存里
  let reader;
  const palettePixels = [];
  const wanted = countBy(samples.map((i) => frameAt[i]));
  await decode(mp4, (frame, i) => {
    reader ??= createReader(frame.displayWidth, frame.displayHeight);
    if (!wanted.has(i)) return;
    const px = reader.read(frame);
    for (let n = wanted.get(i); n > 0; n--) palettePixels.push(px);
  });

  const gif = new GifWriter(reader.width, reader.height, buildPalette(palettePixels));
  const repeats = countBy(frameAt);
  await decode(mp4, (frame, i) => {
    if (repeats.has(i)) gif.addFrame(reader.read(frame), delay * repeats.get(i));
  });
  return gif;
}

// ---------- 慢：解析不了或解码失败时，用 <video> 逐帧跳转 ----------

const once = (video, event) =>
  new Promise((resolve, reject) => {
    video.addEventListener(event, resolve, { once: true });
    video.addEventListener('error', () => reject(new Error(video.error?.message)), { once: true });
  });

async function convertVideo(buffer) {
  const src = URL.createObjectURL(new Blob([buffer], { type: 'video/mp4' }));
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  try {
    const loaded = once(video, 'loadeddata');
    video.src = src;
    await loaded;

    const { width, height, read } = createReader(video.videoWidth, video.videoHeight);
    const { delay, times, samples } = plan(video.duration);
    const grab = async (time) => {
      const seeked = once(video, 'seeked');
      video.currentTime = time;
      await seeked;
      return read(video);
    };

    const palettePixels = [];
    for (const i of samples) palettePixels.push(await grab(times[i]));
    const gif = new GifWriter(width, height, buildPalette(palettePixels));
    for (const time of times) gif.addFrame(await grab(time), delay);
    return gif;
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(src);
  }
}
