import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { placeWayside, along, distanceToPaths, WAYSIDE, WAYSIDE_APART, WAYSIDE_FROM_PLACES } = await import('../../../game/sim/world/wayside-sites.ts');

/** A flat island of two long paths with one named place in the middle of the first. */
const world = (over = {}) => ({
  pois: [{ id: 'chapel', asset: 'chapel', x: 0, z: 0, yaw: 0, pad: { radius: 8, falloff: 6 } }], scatter: [],
  paths: [[[-400, 0], [400, 0]], [[-400, 200], [0, 230], [400, 200]]],
  height: () => 4, dry: () => true, offRoad: () => 200, offRiver: () => 200, shore: () => 60, reserved: [], radiusOf: () => 1, ...over,
});

test('points along a line are evenly spaced and carry its direction', () => {
  const spots = along([[0, 0], [10, 0], [10, 10]], 4);
  assert.deepEqual(spots.map(s => [s.x, s.z]), [[2, 0], [6, 0], [10, 0], [10, 4], [10, 8]]);
  assert.deepEqual([spots[4].ux, spots[4].uz], [0, 1]);
});

test('sites stand beside a path, face it, keep apart from each other and from the named places', () => {
  const w = world(), { placements, pads } = placeWayside(w);
  assert.equal(placements.length, WAYSIDE.length); assert.equal(pads.length, placements.length);
  for (const p of placements) {
    const kind = WAYSIDE.find(k => k.asset === p.asset), gap = distanceToPaths(p.x, p.z, w.paths);
    assert.ok(gap > kind.reach + 1.5 && gap < kind.beside + 3, `${p.id} is ${gap.toFixed(1)} m from its path`);
    const ahead = distanceToPaths(p.x + Math.sin(p.yaw) * 3, p.z + Math.cos(p.yaw) * 3, w.paths);
    assert.ok(ahead < gap - 2.5, `${p.id} turns its back on the path`);
    assert.ok(Math.hypot(p.x, p.z) - 8 > WAYSIDE_FROM_PLACES - kind.beside - 3, `${p.id} crowds the chapel`);
    for (const q of placements) if (q !== p) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > WAYSIDE_APART - 25, `${p.id} and ${q.id}`);
  }
});

test('nothing is placed on a slope, in water, on the road, on kept ground or on another prop, and a site with no room is left out', () => {
  assert.equal(placeWayside(world({ height: x => x * .5 })).placements.length, 0);
  assert.equal(placeWayside(world({ dry: () => false })).placements.length, 0);
  assert.equal(placeWayside(world({ offRoad: () => 6 })).placements.length, 0);
  assert.equal(placeWayside(world({ reserved: [{ x: 0, z: 100, r: 900 }] })).placements.length, 0);
  const inland = placeWayside(world({ shore: () => 300 })).placements;
  assert.ok(!inland.some(p => p.asset === 'site_racks'), 'net racks stand by the sea');
  assert.equal(inland.length, WAYSIDE.length - 1);
});
