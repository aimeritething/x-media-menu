import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeMp4 } from './make-mp4.mjs';
import { readGif } from './read-gif.mjs';

test('转换 GIF：保留每一帧和原来的节奏，缩小时用高质量缩放', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); // 释放 GIF 的定时器会拖住测试进程
  let listener;
  let blob;
  const draws = [];

  // 假的解码器和画布：每一帧是一种纯色，尺寸 1280×32
  class VideoDecoder {
    constructor({ output }) {
      this.output = output;
      this.count = 0;
    }
    configure() {}
    decode() {
      this.output({ displayWidth: 1280, displayHeight: 32, level: (this.count++ % 10) * 20, close() {} });
    }
    async flush() {}
    close() {}
  }
  class OffscreenCanvas {
    getContext() {
      let level;
      return {
        imageSmoothingQuality: 'low',
        drawImage(frame, x, y, width, height) {
          level = frame.level;
          draws.push([this.imageSmoothingQuality, width, height]);
        },
        getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(level) }),
      };
    }
  }
  t.mock.method(URL, 'createObjectURL', (b) => ((blob = b), 'blob:gif'));
  Object.assign(globalThis, {
    chrome: { runtime: { onMessage: { addListener: (fn) => (listener = fn) } } },
    fetch: async () => new Response(makeMp4({ frameMs: 40 })), // 25fps，60 帧
    VideoDecoder,
    OffscreenCanvas,
    EncodedVideoChunk: class {},
  });

  await import('../offscreen.js');
  const res = await new Promise((reply) => listener({ op: 'gif', url: 'https://video.twimg.com/tweet_video/a.mp4' }, {}, reply));
  assert.deepEqual(res, { ok: true, blobUrl: 'blob:gif' });

  const gif = readGif(new Uint8Array(await blob.arrayBuffer()));
  assert.deepEqual([gif.width, gif.height], [640, 16]);
  assert.deepEqual(gif.frames.map((f) => f.delay), Array(60).fill(4));
  assert.ok(draws.length === 60 && draws.every(([quality]) => quality === 'high'));
});
