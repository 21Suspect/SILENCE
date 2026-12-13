import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { search: '?seed=7741' };
const { mountainCrest } = await import('../../../game/sim/world/mountain-crest.ts');
const { riverX } = await import('../../../game/sim/world/world-noise.ts');
const { landform } = await import('../../../game/sim/world/world-landform.ts');

test('only the high northern wall changes, clear of the lower island, portals, coastline and stream', () => {
  for (let x = -500; x <= 500; x += 10) for (let z = 300; z <= 650; z += 5) {
    for (const h of [-6, 12, 54]) assert.equal(mountainCrest(x, z, h), h);
    if (z <= 450 || Math.abs(x) >= 400) assert.equal(mountainCrest(x, z, 156), 156);
  }
  for (let z = 450; z <= 650; z += 2) for (const side of [-24, -12, 0, 12, 24]) {
    assert.equal(mountainCrest(riverX(z) + side, z, 173), 173);
  }
});

test('one dominant western summit, lower eastern shoulder and a broad gap survive the 4 m horizon grid', () => {
  const section = (start, end) => {
    const heights = [];
    for (let x = start; x <= end; x += 4) {
      let top = 0;
      for (let z = 452; z <= 640; z += 4) top = Math.max(top, mountainCrest(x, z, landform(x, z)));
      heights.push(top);
    }
    return heights;
  };
  const west = section(-340, -80), valley = section(0, 120), east = section(144, 360);
  const peak = Math.max(...west), shoulder = Math.max(...east);
  assert.ok(peak > 195 && peak < 230 && peak - shoulder > 16, `west ${peak}, east ${shoulder}`);
  assert.ok(shoulder - Math.max(...valley) > 25);
  // A single exaggerated vertex should never be enough to pass for a summit.
  assert.ok(west.filter(y => y > peak - 25).length >= 9);
  assert.ok(east.filter(y => y > shoulder - 20).length >= 22);
});
