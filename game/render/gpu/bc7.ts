/**
 * BC7 mode 6 on the CPU: the twin of the fragment shader in texture-compressor.ts, with the same steps in the same order, so
 * the block layout and the choices can be tested without a GPU. A block is 4 by 4 texels in 16 bytes (four little-endian
 * words): one pair of RGBA endpoints, 7 bits a channel plus one shared low bit (the p-bit) each, and a 4-bit index a texel
 * along the line between them. Texel 0 is the anchor: its index is stored in 3 bits, so its top bit must be 0.
 */
export const BC7_WEIGHTS = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64] as const;

/** `e0`, `e1`: 7-bit RGBA endpoints (0..127); `p0`, `p1`: their low bits; `indices`: 16 values 0..15, texel 0 first, row by row. */
export type Mode6 = { e0: number[]; e1: number[]; p0: number; p1: number; indices: number[] };

/** The two 8-bit channel values an endpoint pair reaches at index `i`. */
export const bc7Lerp = (a: number, b: number, i: number) => ((64 - BC7_WEIGHTS[i]) * a + BC7_WEIGHTS[i] * b + 32) >> 6;

export function packBc7Mode6(block: Mode6): Uint32Array {
  let { e0, e1, p0, p1, indices } = block;
  // The anchor's top bit is not stored: swapping the ends and turning the indices round gives the same texels.
  if (indices[0] >= 8) { [e0, e1, p0, p1] = [e1, e0, p1, p0]; indices = indices.map(i => 15 - i); }
  const words = new Uint32Array(4);
  words[0] = 64 | e0[0] << 7 | e1[0] << 14 | e0[1] << 21 | (e1[1] & 15) << 28;
  words[1] = e1[1] >>> 4 | e0[2] << 3 | e1[2] << 10 | e0[3] << 17 | e1[3] << 24 | p0 << 31;
  let low = p1 | indices[0] << 1, high = 0;
  for (let i = 1; i < 8; i++) low |= indices[i] << i * 4;
  for (let i = 8; i < 16; i++) high |= indices[i] << (i - 8) * 4;
  words[2] = low; words[3] = high;
  return words;
}

export function unpackBc7Mode6(words: ArrayLike<number>): Mode6 {
  const [a, b, c, d] = [words[0] >>> 0, words[1] >>> 0, words[2] >>> 0, words[3] >>> 0];
  const e0 = [a >>> 7 & 127, a >>> 21 & 127, b >>> 3 & 127, b >>> 17 & 127];
  const e1 = [a >>> 14 & 127, (a >>> 28 | b << 4) & 127, b >>> 10 & 127, b >>> 24 & 127];
  const indices = [c >>> 1 & 7];
  for (let i = 1; i < 16; i++) indices.push((i < 8 ? c >>> i * 4 : d >>> (i - 8) * 4) & 15);
  return { e0, e1, p0: b >>> 31, p1: c & 1, indices };
}

/** 16 RGBA texels, as a GPU decodes the block. */
export function decodeBc7Mode6(words: ArrayLike<number>): Uint8Array {
  const { e0, e1, p0, p1, indices } = unpackBc7Mode6(words), out = new Uint8Array(64);
  for (let t = 0; t < 16; t++) for (let k = 0; k < 4; k++) out[t * 4 + k] = bc7Lerp(e0[k] << 1 | p0, e1[k] << 1 | p1, indices[t]);
  return out;
}

const clamp = (v: number) => v < 0 ? 0 : v > 255 ? 255 : v;

/**
 * Encode 16 RGBA texels (values 0..255): the ends start on the block's principal axis (power iteration on its covariance),
 * two rounds of least squares move them to fit the indices they produce, and all four p-bit pairs are tried.
 */
export function encodeBc7Mode6(px: ArrayLike<number>): Uint32Array {
  const mean = [0, 0, 0, 0];
  for (let t = 0; t < 16; t++) for (let k = 0; k < 4; k++) mean[k] += px[t * 4 + k] / 16;
  const cov = [0, 0, 0, 0].map(() => [0, 0, 0, 0]);
  for (let t = 0; t < 16; t++) for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) cov[i][j] += (px[t * 4 + i] - mean[i]) * (px[t * 4 + j] - mean[j]);
  // Start from the covariance's longest column: never at right angles to the principal axis, as a box diagonal can be.
  let best = 0;
  for (let i = 1; i < 4; i++) if (cov[i][i] > cov[best][best]) best = i;
  let axis = cov[best].slice();
  const unit = (v: number[]) => { const l = Math.hypot(...v); return l > 1e-6 ? v.map(x => x / l) : [0, 0, 0, 0]; };
  axis = unit(axis);
  for (let n = 0; n < 6; n++) axis = unit(cov.map(row => row[0] * axis[0] + row[1] * axis[1] + row[2] * axis[2] + row[3] * axis[3]));
  let lo = 0, hi = 0;
  for (let t = 0; t < 16; t++) {
    let d = 0;
    for (let k = 0; k < 4; k++) d += (px[t * 4 + k] - mean[k]) * axis[k];
    lo = Math.min(lo, d); hi = Math.max(hi, d);
  }
  let a = mean.map((m, k) => clamp(m + axis[k] * lo)), b = mean.map((m, k) => clamp(m + axis[k] * hi));
  const indexOf = (x: number[], y: number[], t: number) => {
    let dot = 0, len = 0;
    for (let k = 0; k < 4; k++) { dot += (px[t * 4 + k] - x[k]) * (y[k] - x[k]); len += (y[k] - x[k]) ** 2; }
    return len > 0 ? Math.round(Math.min(1, Math.max(0, dot / len)) * 15) : 0;
  };
  for (let round = 0; round < 2; round++) {
    let aa = 0, ab = 0, bb = 0;
    const ax = [0, 0, 0, 0], bx = [0, 0, 0, 0];
    for (let t = 0; t < 16; t++) {
      const w = BC7_WEIGHTS[indexOf(a, b, t)] / 64, u = 1 - w;
      aa += u * u; ab += u * w; bb += w * w;
      for (let k = 0; k < 4; k++) { ax[k] += u * px[t * 4 + k]; bx[k] += w * px[t * 4 + k]; }
    }
    const det = aa * bb - ab * ab;
    if (det < 1e-4) break;
    a = ax.map((v, k) => clamp((bb * v - ab * bx[k]) / det));
    b = bx.map((v, k) => clamp((aa * v - ab * ax[k]) / det));
  }
  let found: Mode6 | undefined, error = Infinity;
  for (let pair = 0; pair < 4; pair++) {
    const p0 = pair & 1, p1 = pair >> 1;
    const e0 = a.map(v => Math.min(127, Math.max(0, Math.round((v - p0) / 2)))), e1 = b.map(v => Math.min(127, Math.max(0, Math.round((v - p1) / 2))));
    const x = e0.map(v => v * 2 + p0), y = e1.map(v => v * 2 + p1), indices: number[] = [];
    let sum = 0;
    for (let t = 0; t < 16; t++) {
      const i = indexOf(x, y, t);
      indices.push(i);
      for (let k = 0; k < 4; k++) sum += (bc7Lerp(x[k], y[k], i) - px[t * 4 + k]) ** 2;
    }
    if (sum < error) { error = sum; found = { e0, e1, p0, p1, indices }; }
  }
  return packBc7Mode6(found!);
}

/*
 * Mode 4, for maps whose channels do not move together (the X and Y of a normal, the parts of a packed map): one channel
 * gets its own 6-bit ends and its own indices, the other three share 5-bit ends. `rotation` says which channel was swapped
 * into alpha (0 none, 1 red, 2 green, 3 blue). One index set has 2 bits a texel and the other 3; `select` 1 gives the
 * colour the 3-bit one. Each set's anchor (texel 0) is stored a bit short.
 */
export const BC7_WEIGHTS2 = [0, 21, 43, 64] as const;
export const BC7_WEIGHTS3 = [0, 9, 18, 27, 37, 46, 55, 64] as const;

/** `c0`, `c1`: 5-bit RGB ends; `a0`, `a1`: 6-bit ends; `colour`, `alpha`: each texel's index in its set (2 or 3 bits, by `select`). */
export type Mode4 = { rotation: number; select: number; c0: number[]; c1: number[]; a0: number; a1: number; colour: number[]; alpha: number[] };

const expand = (v: number, bits: number) => v << (8 - bits) | v >>> (2 * bits - 8);
const swapped = (rgba: number[], rotation: number) => { if (rotation) [rgba[rotation - 1], rgba[3]] = [rgba[3], rgba[rotation - 1]]; return rgba; };

export function packBc7Mode4(block: Mode4): Uint32Array {
  let { c0, c1, a0, a1, colour, alpha } = block;
  const { rotation, select } = block, colourLevels = select ? 8 : 4, alphaLevels = select ? 4 : 8;
  if (colour[0] >= colourLevels / 2) { [c0, c1] = [c1, c0]; colour = colour.map(i => colourLevels - 1 - i); }
  if (alpha[0] >= alphaLevels / 2) { [a0, a1] = [a1, a0]; alpha = alpha.map(i => alphaLevels - 1 - i); }
  const words = new Uint32Array(4);
  const put = (at: number, bits: number, value: number) => {
    const i = at >>> 5, shift = at & 31;
    words[i] |= value << shift;
    if (shift + bits > 32) words[i + 1] |= value >>> (32 - shift);
  };
  put(0, 5, 16); put(5, 2, rotation); put(7, 1, select);
  for (let k = 0; k < 3; k++) { put(8 + k * 10, 5, c0[k]); put(13 + k * 10, 5, c1[k]); }
  put(38, 6, a0); put(44, 6, a1);
  const two = select ? alpha : colour, three = select ? colour : alpha;
  put(50, 1, two[0]); put(81, 2, three[0]);
  for (let i = 1; i < 16; i++) { put(51 + (i - 1) * 2, 2, two[i]); put(83 + (i - 1) * 3, 3, three[i]); }
  return words;
}

export function unpackBc7Mode4(words: ArrayLike<number>): Mode4 {
  const get = (at: number, bits: number) => {
    const i = at >>> 5, shift = at & 31;
    let v = words[i] >>> shift;
    if (shift + bits > 32) v |= words[i + 1] << (32 - shift);
    return (v & ((1 << bits) - 1)) >>> 0;
  };
  const two = [get(50, 1)], three = [get(81, 2)];
  for (let i = 1; i < 16; i++) { two.push(get(51 + (i - 1) * 2, 2)); three.push(get(83 + (i - 1) * 3, 3)); }
  const select = get(7, 1);
  return { rotation: get(5, 2), select, c0: [get(8, 5), get(18, 5), get(28, 5)], c1: [get(13, 5), get(23, 5), get(33, 5)],
    a0: get(38, 6), a1: get(44, 6), colour: select ? three : two, alpha: select ? two : three };
}

export function decodeBc7Mode4(words: ArrayLike<number>): Uint8Array {
  const b = unpackBc7Mode4(words), out = new Uint8Array(64);
  const colourWeights = b.select ? BC7_WEIGHTS3 : BC7_WEIGHTS2, alphaWeights = b.select ? BC7_WEIGHTS2 : BC7_WEIGHTS3;
  const mix = (x: number, y: number, w: number) => ((64 - w) * x + w * y + 32) >> 6;
  for (let t = 0; t < 16; t++) {
    const rgba = [0, 1, 2].map(k => mix(expand(b.c0[k], 5), expand(b.c1[k], 5), colourWeights[b.colour[t]]));
    rgba.push(mix(expand(b.a0, 6), expand(b.a1, 6), alphaWeights[b.alpha[t]]));
    out.set(swapped(rgba, b.rotation), t * 4);
  }
  return out;
}

/** Encode 16 RGBA texels in mode 4 with one channel choice and index split (the shader tries each and keeps the best). */
export function encodeBc7Mode4(px: ArrayLike<number>, rotation: number, select: number): Uint32Array {
  const q = Array.from({ length: 16 }, (_, t) => swapped([px[t * 4], px[t * 4 + 1], px[t * 4 + 2], px[t * 4 + 3]], rotation));
  const fit = (values: number[][], weights: readonly number[]) => {
    const n = values[0].length, mean = Array.from({ length: n }, (_, k) => values.reduce((s, v) => s + v[k], 0) / 16);
    const cov = mean.map((_, i) => mean.map((__, j) => values.reduce((s, v) => s + (v[i] - mean[i]) * (v[j] - mean[j]), 0)));
    let best = 0;
    for (let i = 1; i < n; i++) if (cov[i][i] > cov[best][best]) best = i;
    const unit = (v: number[]) => { const l = Math.hypot(...v); return l > 1e-6 ? v.map(x => x / l) : v.map(() => 0); };
    let axis = unit(cov[best].slice());
    for (let i = 0; i < 6; i++) axis = unit(cov.map(row => row.reduce((s, c, k) => s + c * axis[k], 0)));
    const along = values.map(v => v.reduce((s, x, k) => s + (x - mean[k]) * axis[k], 0));
    let a = mean.map((m, k) => clamp(m + axis[k] * Math.min(0, ...along))), b = mean.map((m, k) => clamp(m + axis[k] * Math.max(0, ...along)));
    const top = weights.length - 1;
    const indexOf = (v: number[]) => {
      let dot = 0, len = 0;
      for (let k = 0; k < n; k++) { dot += (v[k] - a[k]) * (b[k] - a[k]); len += (b[k] - a[k]) ** 2; }
      return len > 0 ? Math.round(Math.min(1, Math.max(0, dot / len)) * top) : 0;
    };
    for (let round = 0; round < 2; round++) {
      let aa = 0, ab = 0, bb = 0;
      const ax = mean.map(() => 0), bx = mean.map(() => 0);
      for (const v of values) {
        const w = weights[indexOf(v)] / 64, u = 1 - w;
        aa += u * u; ab += u * w; bb += w * w;
        for (let k = 0; k < n; k++) { ax[k] += u * v[k]; bx[k] += w * v[k]; }
      }
      const det = aa * bb - ab * ab;
      if (det < 1e-4) break;
      a = ax.map((v, k) => clamp((bb * v - ab * bx[k]) / det));
      b = bx.map((v, k) => clamp((aa * v - ab * ax[k]) / det));
    }
    return { a, b };
  };
  const project = (values: number[][], lo: number[], hi: number[], weights: readonly number[]) => values.map(v => {
    const len = lo.reduce((s, x, k) => s + (hi[k] - x) ** 2, 0), t = len > 0 ? lo.reduce((s, x, k) => s + (v[k] - x) * (hi[k] - x), 0) / len : 0;
    return Math.floor(Math.min(1, Math.max(0, t)) * (weights.length - 1) + .5);
  });
  const rgb = q.map(v => v.slice(0, 3)), one = q.map(v => [v[3]]);
  const colourWeights = select ? BC7_WEIGHTS3 : BC7_WEIGHTS2, alphaWeights = select ? BC7_WEIGHTS2 : BC7_WEIGHTS3;
  const c = fit(rgb, colourWeights), s = fit(one, alphaWeights);
  const c0 = c.a.map(v => Math.round(v * 31 / 255)), c1 = c.b.map(v => Math.round(v * 31 / 255)), a0 = Math.round(s.a[0] * 63 / 255), a1 = Math.round(s.b[0] * 63 / 255);
  return packBc7Mode4({ rotation, select, c0, c1, a0, a1, colour: project(rgb, c0.map(v => expand(v, 5)), c1.map(v => expand(v, 5)), colourWeights), alpha: project(one, [expand(a0, 6)], [expand(a1, 6)], alphaWeights) });
}

/** Either mode's block, by the unary mode number in its low bits. */
export const decodeBc7 = (words: ArrayLike<number>) => (words[0] & 127) === 64 ? decodeBc7Mode6(words) : decodeBc7Mode4(words);
