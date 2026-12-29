// 精简 MP4 解析器：只取 H.264 视频轨，整理成 WebCodecs 能直接解码的数据。
// 遇到不认识的结构返回 null，由调用方改用 <video>。

export function parseMp4(buffer) {
  try {
    return parse(buffer);
  } catch {
    return null; // 文件不完整或结构特殊
  }
}

function parse(buffer) {
  const view = new DataView(buffer);
  const u32 = (p) => view.getUint32(p);
  const u64 = (p) => Number(view.getBigUint64(p));

  function* boxes(start, end) {
    for (let p = start; p + 8 <= end; ) {
      let size = u32(p);
      let head = 8;
      if (size === 1) [size, head] = [u64(p + 8), 16];
      if (size === 0) size = end - p;
      if (size < head) throw new Error('bad box');
      yield { type: String.fromCharCode(...new Uint8Array(buffer, p + 4, 4)), start: p + head, end: p + size };
      p += size;
    }
  }
  const find = (box, ...path) =>
    path.reduce((b, type) => b && [...boxes(b.start, b.end)].find((x) => x.type === type), box);
  // 表格类的 box：4 字节版本和标志，4 字节条数，然后是定长的条目
  const table = (box, width, read) =>
    box ? Array.from({ length: u32(box.start + 4) }, (_, i) => read(box.start + 8 + i * width)) : [];

  const moov = find({ start: 0, end: buffer.byteLength }, 'moov');
  const trak = [...boxes(moov.start, moov.end)].find(
    (b) => b.type === 'trak' && u32(find(b, 'mdia', 'hdlr').start + 8) === 0x76696465, // 'vide'
  );
  const stbl = find(trak, 'mdia', 'minf', 'stbl');

  // 画面带旋转或翻转时交给 <video> 处理
  const tkhd = find(trak, 'tkhd');
  const matrix = tkhd.start + (view.getUint8(tkhd.start) ? 52 : 40);
  if (u32(matrix) !== 0x10000 || u32(matrix + 16) !== 0x10000) return null;

  const stsd = find(stbl, 'stsd');
  const avc1 = [...boxes(stsd.start + 8, stsd.end)][0];
  if (u32(stsd.start + 4) !== 1 || avc1.type !== 'avc1') return null;
  const avcC = find({ start: avc1.start + 78, end: avc1.end }, 'avcC');
  // 像素不是正方形时，要按容器里写的比例拉伸，交给 <video> 处理
  const pasp = find({ start: avc1.start + 78, end: avc1.end }, 'pasp');
  if (pasp && u32(pasp.start) !== u32(pasp.start + 4)) return null;
  const description = new Uint8Array(buffer, avcC.start, avcC.end - avcC.start);
  const codec = `avc1.${[...description.subarray(1, 4)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;

  const mdhd = find(trak, 'mdia', 'mdhd');
  const timescale = u32(mdhd.start + (view.getUint8(mdhd.start) ? 20 : 12));

  // 剪辑表：只支持“从某一刻开始完整播放”这种最常见的写法
  const elst = find(trak, 'edts', 'elst');
  let offset = 0;
  let played = 0; // 实际播放的秒数，0 表示没写
  if (elst) {
    if (u32(elst.start + 4) !== 1) return null;
    const long = view.getUint8(elst.start);
    const mvhd = find(moov, 'mvhd');
    played = (long ? u64(elst.start + 8) : u32(elst.start + 8)) / u32(mvhd.start + (view.getUint8(mvhd.start) ? 20 : 12));
    offset = long ? Number(view.getBigInt64(elst.start + 16)) : view.getInt32(elst.start + 12);
    if (offset < 0) return null;
  }

  const stsz = find(stbl, 'stsz');
  const fixedSize = u32(stsz.start + 4);
  const count = u32(stsz.start + 8);
  const co64 = find(stbl, 'co64');
  const chunks = co64 ? table(co64, 8, u64) : table(find(stbl, 'stco'), 4, u32);
  const perChunk = table(find(stbl, 'stsc'), 12, (p) => ({ first: u32(p) - 1, samples: u32(p + 4) }));
  const durations = table(find(stbl, 'stts'), 8, (p) => [u32(p), u32(p + 4)]).flatMap(([n, d]) => Array(n).fill(d));
  const shifts = table(find(stbl, 'ctts'), 8, (p) => [u32(p), view.getInt32(p + 4)]).flatMap(([n, d]) => Array(n).fill(d));
  const stss = find(stbl, 'stss');
  const keys = stss && new Set(table(stss, 4, (p) => u32(p) - 1));

  const samples = [];
  let dts = 0;
  for (let c = 0, run = 0; c < chunks.length; c++) {
    while (perChunk[run + 1]?.first <= c) run++;
    let at = chunks[c];
    for (let k = 0; k < perChunk[run].samples && samples.length < count; k++) {
      const i = samples.length;
      const size = fixedSize || u32(stsz.start + 12 + i * 4);
      samples.push({
        type: !keys || keys.has(i) ? 'key' : 'delta',
        timestamp: Math.round(((dts + (shifts[i] ?? 0) - offset) / timescale) * 1e6), // 微秒
        data: new Uint8Array(buffer, at, size),
      });
      at += size;
      dts += durations[i];
    }
  }
  if (!samples.length || samples.length !== count) return null;
  const duration = dts / timescale;
  // 只播放其中一段（差出一帧以上）
  if (played && Math.abs(played - duration) > duration / count) return null;
  return { config: { codec, description }, samples, duration };
}
