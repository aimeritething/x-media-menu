import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GifWriter, planFrames } from '../gif.js';
import { readGif } from './read-gif.mjs';

const steady = (fps, count) => Array.from({ length: count }, (_, i) => i / fps);
const sum = (list) => list.reduce((a, b) => a + b, 0);
const delays = (starts, duration) => planFrames(starts, duration).map((f) => f.delay);

// ---------- 节奏 ----------

test('常见帧率一帧不丢，每帧时长均匀，总时长不变', () => {
  for (const fps of [8, 10, 12.5, 15, 20, 24, 25, 30, 33.3, 50]) {
    const count = Math.round(fps * 4);
    const list = delays(steady(fps, count), count / fps);
    assert.equal(list.length, count, `${fps}fps 丢帧`);
    assert.ok(Math.max(...list) - Math.min(...list) <= 1, `${fps}fps 不均匀`);
    assert.equal(sum(list), Math.round((count / fps) * 100), `${fps}fps 总时长`);
  }
});

test('时长不一的帧保留各自的时长', () => {
  assert.deepEqual(delays([0, 0.07, 0.13, 0.63], 0.7), [7, 6, 50, 7]);
});

test('60fps 超出 GIF 的上限，隔一帧取一帧', () => {
  const plan = planFrames(steady(60, 120), 2);
  assert.deepEqual(plan.slice(0, 3).map((f) => f.index), [0, 2, 4]);
  assert.ok(plan.every((f) => f.delay === 3 || f.delay === 4));
  assert.equal(sum(plan.map((f) => f.delay)), 200);
});

test('很长的视频最多 600 帧，仍然均匀', () => {
  const list = delays(steady(30, 1800), 60);
  assert.equal(list.length, 600);
  assert.ok(list.every((d) => d === 10));
});

test('任何一帧都不短于 1/50 秒，否则浏览器会放慢它', () => {
  const list = delays([0, 0.1, 0.105, 0.2, 0.295], 0.3);
  assert.ok(list.every((d) => d >= 2));
  assert.equal(sum(list), 30);
});

test('开头不在 0 秒也能对齐，只有一帧也能用', () => {
  assert.deepEqual(delays([0.08, 0.12, 0.16], 0.12), [4, 4, 4]);
  assert.deepEqual(planFrames([-0.08, -0.04, 0, 0.04], 0.08), [{ index: 2, at: 0, delay: 4 }, { index: 3, at: 4, delay: 4 }]);
  assert.deepEqual(delays([0], 0), [2]);
});

// ---------- 颜色 ----------

const SIZE = 64;
const paint = (color) => {
  const px = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0, i = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++, i += 4) px.set([...color(x, y), 255], i);
  return px;
};
const encode = (frames, delay = 5) => {
  const gif = new GifWriter(SIZE, SIZE);
  for (const px of frames) gif.addFrame(px, delay);
  return readGif(gif.finish());
};
const averageError = (rgb, px) => {
  let total = 0;
  for (let p = 0; p < SIZE * SIZE; p++) for (let c = 0; c < 3; c++) total += Math.abs(rgb[p * 3 + c] - px[p * 4 + c]);
  return total / (SIZE * SIZE * 3);
};

test('只出现几帧的颜色不会失真', () => {
  const grey = (shift) => paint((x) => Array(3).fill((x * 4 + shift) % 256));
  const red = (shift) => paint((x, y) => [200 + (x >> 2), (y >> 2) + shift, 20]);
  const source = Array.from({ length: 120 }, (_, i) => (i >= 2 && i <= 6 ? red(i * 8) : grey(i * 8)));
  const { frames } = encode(source);
  assert.equal(frames.length, 120);
  frames.forEach(({ rgb }, i) => {
    const error = averageError(rgb, source[i]);
    assert.ok(error < 6, `第 ${i} 帧平均误差 ${error.toFixed(1)}`);
  });
});

test('没变的帧合并，局部变化只改动那一块', () => {
  const still = paint((x, y) => [x * 4, y * 4, 128]);
  const moved = paint((x, y) => (x >= 10 && x < 20 && y >= 30 && y < 40 ? [255, 0, 0] : [x * 4, y * 4, 128]));
  const { frames } = encode([still, still, still, moved], 7);
  assert.deepEqual(frames.map((f) => f.delay), [21, 7]);
  for (let p = 0; p < SIZE * SIZE; p++) {
    const [x, y] = [p % SIZE, Math.floor(p / SIZE)];
    const at = (f) => [...f.rgb.subarray(p * 3, p * 3 + 3)];
    if (x >= 10 && x < 20 && y >= 30 && y < 40) assert.deepEqual(at(frames[1]), [255, 0, 0]);
    else assert.deepEqual(at(frames[1]), at(frames[0]));
  }
});
