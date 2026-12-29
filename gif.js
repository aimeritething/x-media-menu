// 精简 GIF 编码器：全局调色板 + 有序抖动 + 只写入变化的区域。

const TRANSPARENT = 255;
const TOLERANCE = 6; // 与屏幕上已有像素相差不超过此值就视为没变（滤掉视频压缩噪点）
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v - 7.5) * 0.7);

/** 对若干帧 RGBA 像素做中位切分，返回最多 255 个颜色 [r, g, b]。 */
export function buildPalette(frames) {
  const n = new Float64Array(32768);
  const sum = [new Float64Array(32768), new Float64Array(32768), new Float64Array(32768)];
  for (const px of frames) {
    for (let i = 0; i < px.length; i += 4) {
      const bin = ((px[i] >> 3) << 10) | ((px[i + 1] >> 3) << 5) | (px[i + 2] >> 3);
      n[bin]++;
      for (let c = 0; c < 3; c++) sum[c][bin] += px[i + c];
    }
  }
  const mean = (bin, c) => sum[c][bin] / n[bin];

  const makeBox = (bins) => {
    let axis = 0;
    let range = -1;
    let weight = 0;
    for (const b of bins) weight += n[b];
    for (let c = 0; c < 3; c++) {
      let lo = 255;
      let hi = 0;
      for (const b of bins) {
        lo = Math.min(lo, mean(b, c));
        hi = Math.max(hi, mean(b, c));
      }
      if (hi - lo > range) [range, axis] = [hi - lo, c];
    }
    // 开方压低大面积纯色的权重，给小面积颜色留位置
    return { bins, axis, weight, score: bins.length > 1 ? range * Math.sqrt(weight) : -1 };
  };

  const boxes = [makeBox([...n.keys()].filter((b) => n[b]))];
  while (boxes.length < 255) {
    const box = boxes.reduce((a, b) => (b.score > a.score ? b : a));
    if (box.score < 0) break;
    box.bins.sort((a, b) => mean(a, box.axis) - mean(b, box.axis));
    let cut = 0;
    for (let acc = 0; cut < box.bins.length - 1 && acc < box.weight / 2; cut++) acc += n[box.bins[cut]];
    boxes.splice(boxes.indexOf(box), 1, makeBox(box.bins.slice(0, cut)), makeBox(box.bins.slice(cut)));
  }
  return boxes.map(({ bins, weight }) => sum.map((s) => Math.round(bins.reduce((t, b) => t + s[b], 0) / weight)));
}

class Bytes {
  buf = new Uint8Array(1 << 20);
  len = 0;
  push(...values) {
    for (const v of values) this.byte(v);
  }
  byte(v) {
    if (this.len === this.buf.length) {
      const bigger = new Uint8Array(this.len * 2);
      bigger.set(this.buf);
      this.buf = bigger;
    }
    this.buf[this.len++] = v;
  }
  u16(v) {
    this.push(v & 255, v >> 8);
  }
  ascii(s) {
    for (const ch of s) this.byte(ch.charCodeAt(0));
  }
}

export class GifWriter {
  constructor(width, height, palette) {
    this.width = width;
    this.height = height;
    this.palette = palette;
    this.nearest = new Int16Array(32768).fill(-1);
    this.shown = null; // 当前屏幕上的像素（原始颜色）
    this.pending = null; // 等下一帧变化后才知道该停留多久

    const out = (this.out = new Bytes());
    out.ascii('GIF89a');
    out.u16(width);
    out.u16(height);
    out.push(0xf7, 0, 0); // 256 色全局调色板
    for (let i = 0; i < 256; i++) out.push(...(palette[i] ?? [0, 0, 0]));
    out.push(0x21, 0xff, 11);
    out.ascii('NETSCAPE2.0');
    out.push(3, 1, 0, 0, 0); // 无限循环
  }

  colorIndex(r, g, b) {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    if (this.nearest[key] >= 0) return this.nearest[key];
    const [cr, cg, cb] = [(r & 248) + 4, (g & 248) + 4, (b & 248) + 4];
    let best = 0;
    let bestDist = Infinity;
    this.palette.forEach(([pr, pg, pb], i) => {
      const dist = 3 * (pr - cr) ** 2 + 6 * (pg - cg) ** 2 + (pb - cb) ** 2;
      if (dist < bestDist) [bestDist, best] = [dist, i];
    });
    return (this.nearest[key] = best);
  }

  /** px: RGBA 像素；delay: 1/100 秒 */
  addFrame(px, delay) {
    const { width, height } = this;
    const first = !this.shown;
    this.shown ??= new Uint8ClampedArray(px.length);
    const { shown } = this;
    const index = new Uint8Array(width * height).fill(TRANSPARENT);
    let [x0, y0, x1, y1] = [width, height, -1, -1];

    for (let y = 0, p = 0, i = 0; y < height; y++) {
      for (let x = 0; x < width; x++, p++, i += 4) {
        const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
        if (
          !first &&
          Math.abs(r - shown[i]) <= TOLERANCE &&
          Math.abs(g - shown[i + 1]) <= TOLERANCE &&
          Math.abs(b - shown[i + 2]) <= TOLERANCE
        ) continue;
        shown[i] = r;
        shown[i + 1] = g;
        shown[i + 2] = b;
        const d = BAYER[((y & 3) << 2) | (x & 3)];
        index[p] = this.colorIndex(clamp(r + d), clamp(g + d), clamp(b + d));
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }

    if (x1 < 0) {
      this.pending.delay += delay;
      return;
    }
    this.flush();
    this.pending = { index, delay, x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  flush() {
    if (!this.pending) return;
    const { index, delay, x0, y0, w, h } = this.pending;
    const { out } = this;
    out.push(0x21, 0xf9, 4, 0x05); // 保留上一帧，并启用透明色
    out.u16(Math.min(delay, 65535));
    out.push(TRANSPARENT, 0, 0x2c);
    for (const v of [x0, y0, w, h]) out.u16(v);
    out.push(0);
    const crop = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const from = (y0 + y) * this.width + x0;
      crop.set(index.subarray(from, from + w), y * w);
    }
    lzw(crop, out);
    this.pending = null;
  }

  finish() {
    this.flush();
    this.out.byte(0x3b);
    return this.out.buf.subarray(0, this.out.len);
  }
}

const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);

const HASH_SIZE = 16384;
const keys = new Int32Array(HASH_SIZE);
const codes = new Uint16Array(HASH_SIZE);

function lzw(pixels, out) {
  const CLEAR = 256;
  const END = 257;
  let size = 9;
  let next = END + 1;
  let acc = 0;
  let bits = 0;
  const block = new Uint8Array(255);
  let blockLen = 0;

  const flushBlock = () => {
    if (!blockLen) return;
    out.byte(blockLen);
    for (let i = 0; i < blockLen; i++) out.byte(block[i]);
    blockLen = 0;
  };
  const emitByte = (b) => {
    block[blockLen++] = b;
    if (blockLen === 255) flushBlock();
  };
  const emit = (code) => {
    acc |= code << bits;
    bits += size;
    while (bits >= 8) {
      emitByte(acc & 255);
      acc >>>= 8;
      bits -= 8;
    }
  };

  out.byte(8);
  keys.fill(-1);
  emit(CLEAR);
  let prefix = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const key = (prefix << 8) | pixels[i];
    let slot = (Math.imul(key, 0x9e3779b1) >>> 18) & (HASH_SIZE - 1);
    while (keys[slot] !== -1 && keys[slot] !== key) slot = (slot + 1) & (HASH_SIZE - 1);
    if (keys[slot] === key) {
      prefix = codes[slot];
      continue;
    }
    emit(prefix);
    if (next === 4096) {
      emit(CLEAR);
      keys.fill(-1);
      size = 9;
      next = END + 1;
    } else {
      if (next >= 1 << size) size++;
      keys[slot] = key;
      codes[slot] = next++;
    }
    prefix = pixels[i];
  }
  emit(prefix);
  emit(END);
  if (bits > 0) emitByte(acc & 255);
  flushBlock();
  out.byte(0);
}
