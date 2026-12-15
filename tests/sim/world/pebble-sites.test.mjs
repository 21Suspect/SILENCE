import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { search: '?seed=' + (process.env.WORLD_SEED || 7741) };
const { pebbleSites } = await import('../../../game/sim/world/pebble-sites.ts');
const { POI_PLACEMENTS, ROAD_CROSSING, SCATTER_PLACEMENTS, TRAIL_LINES, placeLocal } = await import('../../../game/sim/world/world-layout.ts');
const { default: assets } = await import('../../../game/data/world-assets.json');
const { caseSite } = await import('../../../game/sim/run/field-cases.ts');
const { cabinBikeBay } = await import('../../../game/sim/player/bicycle.ts');
const { coastDistance, beachWidth } = await import('../../../game/sim/world/coastal-geography.ts');
const { roadDistance, riverSurfaceAt, structureClearance, surveyHeightAt: floor, terrainHeightStats, trailDistanceV2 } = await import('../../../game/sim/world/world.ts');
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const before = terrainHeightStats().computed;
const sites = pebbleSites();

test('the same island gives each client one stable list without generating terrain tiles', async () => {
  assert.equal(terrainHeightStats().computed, before);
  assert.strictEqual(pebbleSites(), sites);
  const other = await import('../../../game/sim/world/pebble-sites.ts?second-client');
  assert.deepEqual(other.pebbleSites(), sites);
  assert.ok(sites.length >= 600 && sites.length <= 1200, sites.length);
  assert.equal(new Set(sites.map(p => p.id)).size, sites.length);
  for (const p of sites) {
    assert.match(p.id, /^[a-z0-9]{1,8}$/);
    assert.ok(p.size >= .06 && p.size <= .1 && p.yaw >= 0 && p.yaw < 2 * Math.PI);
  }
});

test('three stones lie near the cabin steps, clear of the parked bikes', () => {
  const cabin = POI_PLACEMENTS.find(p => p.id === 'cabin');
  const [x, z] = placeLocal(cabin, ...cabin.entrance);
  const close = sites.filter(p => distance(p, { x, z }) < 2.5);
  assert.ok(close.length >= 3);
  assert.ok(close.some(p => distance(p, { x, z }) < 1));
  for (let slot = 0; slot < 4; slot++) {
    const [x, z] = placeLocal(cabin, ...cabinBikeBay(slot));
    assert.ok(close.every(p => distance(p, { x, z }) >= .72));
  }
});

test('stones sit on dry walkable ground with room to pick them up', () => {
  for (const p of sites) {
    const { id, x, z } = p;
    assert.equal(riverSurfaceAt(x, z), undefined, id);
    assert.ok(structureClearance(x, z) >= .55, id);
    assert.ok(distance(p, ROAD_CROSSING) >= assets.roadbridge.radius, id);
    for (const q of SCATTER_PLACEMENTS) {
      assert.ok(distance(p, q) > (q.scale ?? 1) * assets[q.asset].radius + p.size, `${id} under ${q.id}`);
    }
    const slope = Math.hypot(floor(x + .35, z) - floor(x - .35, z), floor(x, z + .35) - floor(x, z - .35)) / .7;
    assert.ok(slope < .95, `${id} on slope ${slope}`);
  }
});

test('most side-trail points have a loose stone within six metres', () => {
  let samples = 0, close = 0;
  for (const line of TRAIL_LINES) for (const [x, z] of line) {
    samples++;
    if (sites.some(p => (p.x - x) ** 2 + (p.z - z) ** 2 <= 6 ** 2)) close++;
  }
  assert.ok(close / samples > .75, `${close} of ${samples} trail points within six metres`);
});

test('single stones and small clusters cover paths, cases, the strand and road verges', () => {
  let grouped = 0;
  for (const p of sites) {
    const nearby = sites.filter(q => q !== p && distance(p, q) < 1.3);
    assert.ok(nearby.length <= 2 && nearby.every(q => distance(p, q) >= .26), p.id);
    if (nearby.length) grouped++;
  }
  assert.ok(grouped > .2 * sites.length && grouped < .6 * sites.length);
  assert.ok(sites.filter(p => trailDistanceV2(p.x, p.z) < 1).length > 400);
  assert.ok(sites.filter(p => coastDistance(p.x, p.z) < beachWidth(p.x, p.z)).length >= 25);
  assert.ok(sites.filter(p => Math.abs(roadDistance(p.x, p.z) - 3) < .7).length >= 45);
  const cases = POI_PLACEMENTS.map(caseSite).filter(Boolean);
  assert.ok(cases.filter(c => sites.some(p => distance(p, c) < 10)).length >= 6);
});
