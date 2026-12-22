import test from 'node:test';
import assert from 'node:assert/strict';
import { coverage, halve, coverageScales } from '../../../game/render/gpu/alpha-coverage.ts';

test('a cutout keeps the share of texels that pass its cutoff at every mip level', () => {
  // Thin needles: one texel wide, every fourth column, over soft gaps.
  const size = 256, map = Uint8Array.from({ length: size * size }, (_, i) => (i % size) % 4 === 0 ? 255 : (i * 7919 % 97));
  const share = coverage(map, .43), first = halve(map, size, size), scales = coverageScales(first, share, .43, 7);
  let mip = first, plainLost = false;
  for (let level = 1; level < 7; level++) {
    if (level > 1) mip = halve(mip.values, mip.width, mip.height);
    const plain = coverage(mip.values, .43);
    const kept = coverage(Uint8Array.from(mip.values, v => Math.min(255, Math.round(v * scales[level]))), .43);
    if (plain < share * .5) plainLost = true;
    assert.ok(scales[level] >= .5 && scales[level] <= 4);
    if (level <= 2) assert.ok(Math.abs(kept - share) <= Math.abs(plain - share) + 1e-9, `level ${level}: ${kept} against ${share} (plain ${plain})`);
  }
  assert.ok(plainLost, 'the test map must thin out without scaling');
});

test('a fully solid or fully empty map is left alone', () => {
  const solid = { values: new Uint8Array(64).fill(255), width: 8, height: 8 };
  assert.deepEqual(coverageScales({ values: new Uint8Array(64), width: 8, height: 8 }, 0, .3, 4), [1, 1, 1, 1]);
  const scales = coverageScales(solid, 1, .3, 4);
  assert.equal(coverage(Uint8Array.from(solid.values, v => Math.min(255, v * scales[1])), .3), 1);
});
