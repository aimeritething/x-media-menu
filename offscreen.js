import { GifWriter, planFrames } from './gif.js';
import { parseMp4 } from './mp4.js';

const MAX_SIDE = 640;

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
  ctx.imageSmoothingQuality = 'high'; // 默认的 low 缩小时会有锯齿和摩尔纹
  const read = (source) => {
    ctx.drawImage(source, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height).data;
  };
  return { width, height, read };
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
  // 解码器按显示顺序输出，所以时间戳也要排好序才能对上
  const starts = mp4.samples.map((s) => s.timestamp / 1e6).sort((a, b) => a - b);
  const delays = new Map(planFrames(starts, mp4.duration).map((f) => [f.index, f.delay]));

  let reader;
  let gif;
  await decode(mp4, (frame, i) => {
    if (!delays.has(i)) return;
    reader ??= createReader(frame.displayWidth, frame.displayHeight);
    gif ??= new GifWriter(reader.width, reader.height);
    gif.addFrame(reader.read(frame), delays.get(i));
  });
  return gif;
}

// ---------- 慢：解析不了或解码失败时，用 <video> 逐帧跳转 ----------

const FALLBACK_FPS = 20;
const MAX_SEEKS = 600;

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
    // <video> 不提供每帧的时间，只能按 20fps 取，重复的帧会在写入时合并
    const step = Math.max(1 / FALLBACK_FPS, video.duration / MAX_SEEKS);
    const starts = Array.from({ length: Math.max(1, Math.round(video.duration / step)) }, (_, i) => i * step);
    const grab = async (time) => {
      const seeked = once(video, 'seeked');
      video.currentTime = time;
      await seeked;
      return read(video);
    };

    const gif = new GifWriter(width, height);
    for (const { at, delay } of planFrames(starts, video.duration)) {
      gif.addFrame(await grab(Math.min((at + delay / 2) / 100, video.duration - 0.001)), delay);
    }
    return gif;
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(src);
  }
}
