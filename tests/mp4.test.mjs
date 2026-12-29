import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMp4 } from '../mp4.js';

const u8 = (...v) => Buffer.from(v);
const u32 = (...v) => Buffer.concat(v.map((n) => u8(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255)));
const box = (type, ...body) => {
  const data = Buffer.concat(body);
  return Buffer.concat([u32(data.length + 8), Buffer.from(type), data]);
};

/** 只有结构、没有真实画面的 MP4：60 帧，20fps，共 3 秒。 */
function makeMp4({ playedMs = 3000, pasp, longEdit = false } = {}) {
  const frames = 60;
  const ftyp = box('ftyp', Buffer.from('isom'));
  const build = (dataStart) => {
    const avc1 = box(
      'avc1',
      Buffer.alloc(78),
      box('avcC', u8(1, 0x64, 0, 0x1e, 0xff)),
      ...(pasp ? [box('pasp', u32(...pasp))] : []),
    );
    const stbl = box(
      'stbl',
      box('stsd', u32(0, 1), avc1),
      box('stts', u32(0, 1, frames, 50)),
      box('stss', u32(0, 1, 1)),
      box('stsc', u32(0, 1, 1, frames, 1)),
      box('stsz', u32(0, 4, frames)),
      box('stco', u32(0, 1, dataStart)),
    );
    const matrix = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
    const edit = longEdit ? [u8(1, 0, 0, 0), u32(1, 0, playedMs, 0, 0, 0x10000)] : [u32(0, 1, playedMs, 0, 0x10000)];
    return box(
      'moov',
      box('mvhd', u32(0, 0, 0, 1000, playedMs)),
      box(
        'trak',
        box('tkhd', Buffer.alloc(40), matrix, u32(0, 0)),
        box('edts', box('elst', ...edit)),
        box(
          'mdia',
          box('mdhd', u32(0, 0, 0, 1000, frames * 50, 0)),
          box('hdlr', u32(0, 0), Buffer.from('vide'), Buffer.alloc(13)),
          box('minf', stbl),
        ),
      ),
    );
  };
  const dataStart = ftyp.length + build(0).length + 8;
  const file = Buffer.concat([ftyp, build(dataStart), box('mdat', Buffer.alloc(frames * 4, 7))]);
  return new Uint8Array(file).buffer;
}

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
