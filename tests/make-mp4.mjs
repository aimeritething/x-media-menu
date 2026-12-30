const u8 = (...v) => Buffer.from(v);
const u32 = (...v) => Buffer.concat(v.map((n) => u8(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255)));
const box = (type, ...body) => {
  const data = Buffer.concat(body);
  return Buffer.concat([u32(data.length + 8), Buffer.from(type), data]);
};

/** 只有结构、没有真实画面的 MP4：60 帧，默认 20fps，共 3 秒。 */
export function makeMp4({ frameMs = 50, playedMs = 60 * frameMs, pasp, longEdit = false } = {}) {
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
      box('stts', u32(0, 1, frames, frameMs)),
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
          box('mdhd', u32(0, 0, 0, 1000, frames * frameMs, 0)),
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
