/** 测试用的 GIF 解码器：返回每一帧的停留时间（1/100 秒）和那时屏幕上的 RGB 像素。 */
export function readGif(bytes) {
  const u16 = (p) => bytes[p] | (bytes[p + 1] << 8);
  const colors = (p, flags) => bytes.subarray(p, p + 3 * (2 << (flags & 7)));
  const [width, height] = [u16(6), u16(8)];
  const screen = new Uint8Array(width * height * 3);
  const frames = [];
  let p = 13;
  let global;
  if (bytes[10] & 0x80) {
    global = colors(p, bytes[10]);
    p += global.length;
  }
  const readBlocks = () => {
    const data = [];
    for (; bytes[p]; p += bytes[p] + 1) data.push(...bytes.subarray(p + 1, p + 1 + bytes[p]));
    p++;
    return data;
  };

  let control;
  while (bytes[p] !== 0x3b) {
    if (bytes[p] === 0x21) {
      const label = bytes[p + 1];
      p += 2;
      const data = readBlocks();
      if (label === 0xf9) control = { delay: data[1] | (data[2] << 8), transparent: data[0] & 1 ? data[3] : -1 };
      continue;
    }
    if (bytes[p] !== 0x2c) throw new Error(`bad block at ${p}`);
    const [x, y, w, h] = [1, 3, 5, 7].map((i) => u16(p + i));
    const flags = bytes[p + 9];
    p += 10;
    let palette = global;
    if (flags & 0x80) {
      palette = colors(p, flags);
      p += palette.length;
    }
    const minSize = bytes[p++];
    const pixels = unlzw(readBlocks(), minSize);
    if (pixels.length !== w * h) throw new Error('bad pixel count');
    pixels.forEach((v, i) => {
      if (v === control.transparent) return;
      const to = ((y + Math.floor(i / w)) * width + x + (i % w)) * 3;
      screen.set(palette.subarray(v * 3, v * 3 + 3), to);
    });
    frames.push({ delay: control.delay, rgb: screen.slice() });
  }
  return { width, height, frames };
}

function unlzw(data, minSize) {
  const CLEAR = 1 << minSize;
  const out = [];
  let table;
  let size;
  let prev;
  let acc = 0;
  let bits = 0;
  const reset = () => {
    table = Array.from({ length: CLEAR + 2 }, (_, i) => [i]);
    size = minSize + 1;
    prev = null;
  };
  reset();
  for (const byte of data) {
    acc |= byte << bits;
    bits += 8;
    while (bits >= size) {
      const code = acc & ((1 << size) - 1);
      acc >>>= size;
      bits -= size;
      if (code === CLEAR) {
        reset();
        continue;
      }
      if (code === CLEAR + 1) return out;
      const entry = table[code] ?? [...prev, prev[0]];
      for (const v of entry) out.push(v);
      if (prev && table.length < 4096) table.push([...prev, entry[0]]);
      if (table.length === 1 << size && size < 12) size++;
      prev = entry;
    }
  }
  throw new Error('no end code');
}
