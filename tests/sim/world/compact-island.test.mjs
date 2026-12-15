import test from 'node:test';
import assert from 'node:assert/strict';
import '../../helpers/register-ts-hooks.mjs';

// This river crosses the road obliquely. The cut used to reach beyond the west abutment.
globalThis.location = { search: '?seed=3903' };
const { heightAt, waterGradeAt, waterHeightAt, riverX } = await import('../../../game/sim/world/world.ts');
const { SEA_LEVEL, coastZ } = await import('../../../game/sim/world/coastal-geography.ts');
const { ROAD_CROSSING, BRIDGE_HALF_SPAN, placeLocal, MAIN_TRAIL_BOUNDS, POI_PLACEMENTS, TRAIL_LINES, inlandOfSand } = await import('../../../game/sim/world/world-layout.ts');

test('both road approaches meet the deck across the width of the carriageway', () => {
  for (const side of [-1, 1]) for (let across = -3; across <= 3; across += .5) {
    const [x, z] = placeLocal(ROAD_CROSSING, side * BRIDGE_HALF_SPAN, across);
    assert.ok(Math.abs(heightAt(x, z) - ROAD_CROSSING.level) < .15, `step at ${x},${z}`);
  }
});

test('the outlet reaches sea level before the inlet and its grade follows the water', () => {
  for (let z = -320; z < -45; z += .5) {
    if (z <= coastZ(riverX(z))) assert.equal(waterHeightAt(z), SEA_LEVEL);
    const slope = (waterHeightAt(z + .001) - waterHeightAt(z - .001)) / .002;
    assert.ok(Math.abs(slope - waterGradeAt(z)) < .000001);
  }
});

test('the first supply stops stay close to the cabin and every door has an inland path', () => {
  const cabin = POI_PLACEMENTS.find(p => p.id === 'cabin');
  assert.ok(MAIN_TRAIL_BOUNDS.south > -300);
  for (const id of ['trailhead-board', 'watertower', 'ruin', 'well', 'logging-camp', 'pumphouse']) {
    const p = POI_PLACEMENTS.find(p => p.id === id);
    assert.ok(Math.hypot(p.x - cabin.x, p.z - cabin.z) < 225, id);
  }
  for (const p of POI_PLACEMENTS.filter(p => p.entrance)) {
    const [x, z] = placeLocal(p, ...p.entrance);
    assert.ok(inlandOfSand(x, z) > 0, p.id);
    assert.ok(TRAIL_LINES.some(line => [line[0], line.at(-1)].some(([u, v]) => Math.hypot(x - u, z - v) < 1)), p.id);
  }
});

test('the board and its tool case face the cabin from the far verge', async () => {
  const { roadFoot } = await import('../../../game/sim/world/world-noise.ts');
  const { caseSite } = await import('../../../game/sim/run/field-cases.ts');
  const cabin = POI_PLACEMENTS.find(p => p.id === 'cabin');
  const board = POI_PLACEMENTS.find(p => p.id === 'trailhead-board');
  const kit = caseSite(board);
  const foot = roadFoot(board.x, board.z, {});
  assert.ok(foot.across < -6 && roadFoot(cabin.x, cabin.z, {}).across > 0);
  const facing = p => (p.x - board.x) * Math.sin(board.yaw) + (p.z - board.z) * Math.cos(board.yaw);
  assert.ok(facing(cabin) > 0 && facing(kit) > 0);
  assert.ok(facing(foot) > 6, 'the board faces across the carriageway');
});
