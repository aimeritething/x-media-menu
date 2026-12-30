import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMp4 } from '../mp4.js';
import { makeMp4 } from './make-mp4.mjs';

test('普通的 GIF 视频可以直接解码', () => {
  const mp4 = parseMp4(makeMp4({ pasp: [1, 1] }));
  assert.equal(mp4.config.codec, 'avc1.64001e');
  assert.equal(mp4.samples.length, 60);
  assert.equal(mp4.duration, 3);
  assert.deepEqual(mp4.samples.slice(0, 2).map((s) => [s.type, s.timestamp]), [['key', 0], ['delta', 50_000]]);
  assert.deepEqual([...mp4.samples.at(-1).data], [7, 7, 7, 7]);
});

test('时长只差不到一帧，不算剪辑过', () => {
  assert.ok(parseMp4(makeMp4({ playedMs: 3040 })));
});

test('剪辑表只播放其中一段时，交给 <video>', () => {
  assert.equal(parseMp4(makeMp4({ playedMs: 2000 })), null);
  assert.ok(parseMp4(makeMp4({ longEdit: true })));
  assert.equal(parseMp4(makeMp4({ playedMs: 2000, longEdit: true })), null);
});

test('像素不是正方形时，交给 <video>', () => {
  assert.equal(parseMp4(makeMp4({ pasp: [4, 3] })), null);
  assert.ok(parseMp4(makeMp4({ pasp: [2, 2] })));
});

test('不是 MP4 时返回 null', () => {
  assert.equal(parseMp4(new ArrayBuffer(16)), null);
});
