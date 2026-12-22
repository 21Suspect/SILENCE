import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const m = await import('../../../game/render/post/ambient-occlusion-math.ts');

test('quality levels: off does nothing, medium is cheaper than high, both run at half resolution', () => {
  assert.equal(m.aoQuality(0).on, false);
  assert.equal(m.aoQuality(-3).on, false);
  const mid = m.aoQuality(1), high = m.aoQuality(2);
  assert.ok(mid.on && high.on);
  assert.ok(mid.slices * mid.steps < high.slices * high.steps);
  assert.equal(high.scale, .5);
  assert.equal(m.aoQuality(7).slices, high.slices);
  // The shader loops are unrolled to at most 4 slices and 8 steps.
  assert.ok(high.slices <= 4 && high.steps <= 8);
});

test('the effect fades with distance and is gone where trunks turn into fog', () => {
  assert.equal(m.aoDistanceFade(1), 1);
  assert.equal(m.aoDistanceFade(m.AO_FADE_NEAR), 1);
  assert.equal(m.aoDistanceFade(m.AO_FADE_FAR), 0);
  assert.equal(m.aoDistanceFade(500), 0);
  let last = 2;
  for (let d = 0; d <= 80; d += 2) { const f = m.aoDistanceFade(d); assert.ok(f <= last); last = f; }
});

test('a sample is thinner than the radius it is looked for in, so light passes behind a blade', () => {
  assert.ok(m.AO_THICK > 0 && m.AO_THICK < m.AO_RADIUS / 4);
});
