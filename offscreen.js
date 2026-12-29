import { buildPalette, GifWriter } from './gif.js';

const MAX_SIDE = 640;
const MAX_FRAMES = 600;
const PALETTE_SAMPLES = 16;

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.op !== 'gif') return;
  convert(msg.url).then(
    (blob) => {
      const blobUrl = URL.createObjectURL(blob);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 5 * 60_000);
      reply({ ok: true, blobUrl });
    },
    (err) => reply({ ok: false, error: err.detail ? 'loadFailed' : 'gifFailed', detail: err.detail }),
  );
  return true;
});

const once = (video, event) =>
  new Promise((resolve, reject) => {
    video.addEventListener(event, resolve, { once: true });
    video.addEventListener('error', () => reject(new Error(video.error?.message)), { once: true });
  });

async function convert(url) {
  const res = await fetch(url);
  if (!res.ok) throw Object.assign(new Error('loadFailed'), { detail: res.status });
  const src = URL.createObjectURL(await res.blob());
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  try {
    const loaded = once(video, 'loadeddata');
    video.src = src;
    await loaded;

    const scale = Math.min(1, MAX_SIDE / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });

    // GIF 的帧间隔以 1/100 秒计；默认 20fps，重复的帧会在写入时合并
    const total = video.duration * 100;
    const delay = Math.max(5, Math.ceil(total / MAX_FRAMES));
    const frames = Math.max(1, Math.round(total / delay));

    const grab = async (i) => {
      const seeked = once(video, 'seeked');
      video.currentTime = Math.min(((i + 0.5) * delay) / 100, video.duration - 0.001);
      await seeked;
      ctx.drawImage(video, 0, 0, width, height);
      return ctx.getImageData(0, 0, width, height).data;
    };

    const samples = [];
    const count = Math.min(PALETTE_SAMPLES, frames);
    for (let s = 0; s < count; s++) samples.push(await grab(Math.floor((s * frames) / count)));

    const gif = new GifWriter(width, height, buildPalette(samples));
    for (let i = 0; i < frames; i++) gif.addFrame(await grab(i), delay);
    return new Blob([gif.finish()], { type: 'image/gif' });
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(src);
  }
}
