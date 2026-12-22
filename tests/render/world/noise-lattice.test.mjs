import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { FOUR_AT, LATTICE, LATTICE_WIDTH, latticeData, useNoiseLattice } = await import('../../../game/render/world/noise-lattice.ts');
const data = latticeData(), at = (i, j, c) => data[(((j + LATTICE) % LATTICE) * LATTICE_WIDTH + ((i + LATTICE) % LATTICE)) * 4 + c];

test('each texel holds the four corners of its cell, across the seam as well', () => {
  for (let j = 0; j < LATTICE; j += 5) for (const i of [0, 1, 77, LATTICE - 1]) {
    assert.equal(at(i, j, 1), at(i + 1, j, 0)); assert.equal(at(i, j, 2), at(i, j + 1, 0)); assert.equal(at(i, j, 3), at(i + 1, j + 1, 0));
  }
});

test('the four numbers of noise4 meet themselves at the seam, so the sampler blends across it', () => {
  const four = (i, j, c) => data[(j * LATTICE_WIDTH + FOUR_AT + i) * 4 + c];
  for (let k = 0; k < LATTICE; k += 3) for (let c = 0; c < 4; c++) { assert.equal(four(LATTICE, k, c), four(0, k, c)); assert.equal(four(k, LATTICE, c), four(k, 0, c)); }
  assert.ok([0, 1, 2, 3].some(c => four(9, 9, c) !== four(9, 9, 0)));
});

test('its numbers are spread evenly and neighbours have nothing to do with each other', () => {
  let sum = 0, square = 0, beside = 0; const n = LATTICE * LATTICE, bins = new Array(8).fill(0);
  for (let j = 0; j < LATTICE; j++) for (let i = 0; i < LATTICE; i++) { const v = at(i, j, 0) / 255; sum += v; square += v * v; beside += (v - .5) * (at(i + 1, j, 0) / 255 - .5); bins[Math.min(7, Math.floor(v * 8))]++; }
  assert.ok(Math.abs(sum / n - .5) < .01); assert.ok(Math.abs(square / n - 1 / 3) < .01); assert.ok(Math.abs(beside / n) < .002);
  for (const b of bins) assert.ok(Math.abs(b / n - .125) < .008, String(b / n));
});

test('the switch stands above all of the shader', () => {
  const shader = { fragmentShader: 'void main(){}', uniforms: {} };
  useNoiseLattice(shader);
  assert.ok(shader.fragmentShader.startsWith('#define NOISE_LATTICE\n')); assert.ok(shader.uniforms.uNoiseLattice.value.isDataTexture);
});
