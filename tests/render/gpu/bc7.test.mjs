import test from 'node:test';
import assert from 'node:assert/strict';
import { packBc7Mode6, decodeBc7Mode6, encodeBc7Mode6, packBc7Mode4, decodeBc7Mode4, encodeBc7Mode4, decodeBc7 } from '../../../game/render/gpu/bc7.ts';

// A decoder written from the BC7 specification on its own (bits read in order from the lowest), to check the encoder's layout.
function specDecode(words) {
  let at = 0;
  const bit = () => { const b = (words[at >>> 5] >>> (at & 31)) & 1; at++; return b; };
  const read = n => { let v = 0; for (let i = 0; i < n; i++) v |= bit() << i; return v >>> 0; };
  let mode = 0; while (mode < 8 && !bit()) mode++;
  const W = { 2: [0, 21, 43, 64], 3: [0, 9, 18, 27, 37, 46, 55, 64], 4: [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64] };
  const lerp = (a, b, w) => (a * (64 - w) + b * w + 32) >> 6;
  const indices = bits => Array.from({ length: 16 }, (_, i) => read(i ? bits : bits - 1));
  const out = new Uint8Array(64);
  if (mode === 6) {
    const e = [[], []];
    for (let c = 0; c < 4; c++) { e[0][c] = read(7); e[1][c] = read(7); }
    const p = [read(1), read(1)];
    const full = e.map((v, k) => v.map(x => x << 1 | p[k]));
    const idx = indices(4);
    for (let t = 0; t < 16; t++) for (let c = 0; c < 4; c++) out[t * 4 + c] = lerp(full[0][c], full[1][c], W[4][idx[t]]);
  } else if (mode === 4) {
    const rotation = read(2), select = read(1), e = [[], []];
    for (let c = 0; c < 3; c++) { e[0][c] = read(5); e[1][c] = read(5); }
    e[0][3] = read(6); e[1][3] = read(6);
    const full = e.map(v => v.map((x, c) => c < 3 ? x << 3 | x >> 2 : x << 2 | x >> 4));
    const two = indices(2), three = indices(3);
    for (let t = 0; t < 16; t++) {
      const rgba = [0, 1, 2].map(c => lerp(full[0][c], full[1][c], select ? W[3][three[t]] : W[2][two[t]]));
      rgba[3] = lerp(full[0][3], full[1][3], select ? W[2][two[t]] : W[3][three[t]]);
      if (rotation) [rgba[rotation - 1], rgba[3]] = [rgba[3], rgba[rotation - 1]];
      out.set(rgba, t * 4);
    }
  } else throw new Error('mode ' + mode);
  assert.equal(at, 128, 'a block is 128 bits');
  return out;
}

const psnr = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2; return s ? 10 * Math.log10(255 * 255 / (s / a.length)) : Infinity; };
let seed = 7;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
/** A block along a line in colour space with a little grain: what textures mostly look like. */
function gradient(grain = 3) {
  const a = [0, 1, 2, 3].map(() => random() * 255), b = a.map(v => Math.max(0, Math.min(255, v + (random() - .5) * 120)));
  return Uint8Array.from({ length: 64 }, (_, i) => { const t = (Math.floor(i / 4) % 4) / 3; return Math.max(0, Math.min(255, Math.round(a[i % 4] + (b[i % 4] - a[i % 4]) * t + (random() - .5) * grain))); });
}

test('mode 6 blocks lay their bits out as the specification reads them', () => {
  const block = { e0: [1, 2, 3, 4], e1: [127, 126, 125, 124], p0: 1, p1: 0, indices: [7, 0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 15] };
  const words = packBc7Mode6(block);
  assert.equal(words[0] & 127, 64, 'mode 6 is six zero bits then a one');
  assert.deepEqual(specDecode(words), decodeBc7Mode6(words));
});

test('a mode 6 block that starts at its high end swaps its ends so the anchor index fits three bits', () => {
  const pixels = Uint8Array.from({ length: 64 }, (_, i) => 250 - Math.floor(i / 4) * 16);
  const words = encodeBc7Mode6(pixels);
  const out = specDecode(words);
  assert.ok(psnr(out, pixels) > 45, `psnr ${psnr(out, pixels)}`);
  assert.ok(out[0] > out[60], 'the first texel is still the bright one');
});

test('mode 6 encodes gradients well past the 38 dB bar, alpha included', () => {
  let total = 0;
  for (let i = 0; i < 200; i++) {
    const pixels = gradient(), words = encodeBc7Mode6(pixels), out = specDecode(words);
    assert.deepEqual(out, decodeBc7Mode6(words));
    total += psnr(out, pixels);
  }
  assert.ok(total / 200 > 45, `mean ${total / 200}`);
});

test('mode 4 lays its bits out as the specification reads them, for every channel rotation and index split', () => {
  for (let rotation = 0; rotation < 4; rotation++) for (let select = 0; select < 2; select++) {
    const colour = Array.from({ length: 16 }, (_, i) => (i * 5 + 3) % (select ? 8 : 4));
    const alpha = Array.from({ length: 16 }, (_, i) => (i * 3 + 7) % (select ? 4 : 8));
    const words = packBc7Mode4({ rotation, select, c0: [31, 0, 9], c1: [2, 30, 17], a0: 61, a1: 5, colour, alpha });
    assert.equal(words[0] & 31, 16, 'mode 4 is four zero bits then a one');
    assert.deepEqual(specDecode(words), decodeBc7Mode4(words), `rotation ${rotation} select ${select}`);
    assert.deepEqual(decodeBc7(words), decodeBc7Mode4(words));
  }
});

test('mode 4 keeps two channels that move independently, as a normal map does', () => {
  // X follows the column, Y the row: no single line through colour space holds both.
  const pixels = Uint8Array.from({ length: 64 }, (_, i) => { const t = Math.floor(i / 4), c = i % 4; return c === 0 ? 80 + (t % 4) * 30 : c === 1 ? 70 + Math.floor(t / 4) * 35 : c === 2 ? 235 : 255; });
  const six = psnr(specDecode(encodeBc7Mode6(pixels)), pixels);
  let best = 0;
  for (let rotation = 0; rotation < 4; rotation++) for (let select = 0; select < 2; select++) {
    const words = encodeBc7Mode4(pixels, rotation, select), out = specDecode(words);
    assert.deepEqual(out, decodeBc7Mode4(words));
    best = Math.max(best, psnr(out, pixels));
  }
  assert.ok(best > six + 6, `mode 4 ${best.toFixed(1)} dB against mode 6 ${six.toFixed(1)} dB`);
});
