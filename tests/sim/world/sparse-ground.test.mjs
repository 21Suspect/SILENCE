import test from 'node:test';
import assert from 'node:assert/strict';
import { createSparseGround } from '../../../game/sim/world/sparse-ground.ts';

const raw = (x, z) => 210 * Math.sin(.035 * x + z * .017) + 32 * Math.cos(z) - x * .014;
const step = 32 / 48;
const tile = (bx, bz) => Float32Array.from({ length: 49 * 49 }, (_, i) => raw(bx * 32 + i % 49 * step, bz * 32 + Math.floor(i / 49) * step));

test('bit-identical to both triangles of the cached grid, including negative tiles and seams', () => {
  const sparse = createSparseGround(32, 48, raw, () => undefined), tiles = new Map();
  const values = [-32.00000001, -32, -31.9999, -17.48, -.6, 0, .0034, 1.59, 2, 31.99999, 32, 32.01];
  for (const x of values) for (const z of values) {
    const bx = Math.floor(x / 32), bz = Math.floor(z / 32), key = [bx, bz].join();
    if (!tiles.has(key)) tiles.set(key, tile(bx, bz));
    const u = (x - bx * 32) / step, v = (z - bz * 32) / step;
    const i = Math.floor(u), j = Math.floor(v), fx = u - i, fz = v - j, k = i + 49 * j;
    const data = tiles.get(key), a = data[k], b = data[k + 1], c = data[k + 49], d = data[k + 50];
    const expected = fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (b - d) * (1 - fz) + (c - d) * (1 - fx);
    assert.equal(sparse.height(x, z), expected);
  }
  assert.ok(sparse.samples <= values.length ** 2 * 3);
});

test('one isolated query costs three raw heights, a repeat or resident tile costs none', () => {
  const block = tile(0, 0), s = createSparseGround(32, 48, raw, k => k === '0,0' ? block : undefined);
  s.height(.1, .2); assert.equal(s.samples, 0);
  s.height(232.49, -132.48); assert.equal(s.samples, 3);
  s.height(232.49, -132.48); assert.equal(s.samples, 3);
});
