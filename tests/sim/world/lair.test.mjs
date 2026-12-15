import test from 'node:test';
import assert from 'node:assert/strict';
import '../../helpers/register-ts-hooks.mjs';

globalThis.location = { search: `?seed=${process.env.WORLD_SEED ?? 7741}` };
const { MOUNTAIN_LAIR: { x, z, level }, lairRock } = await import('../../../game/sim/world/lair.ts');
const { mountainFoot } = await import('../../../game/sim/world/coastal-geography.ts');
const { CACHE_ID, POI_PLACEMENTS: pois, placeLocal, roadLine } = await import('../../../game/sim/world/world-layout.ts');
const { channelOffset, WORLD_SEED } = await import('../../../game/sim/world/world-noise.ts');
const { placeParts, PARTS } = await import('../../../game/sim/run/parts.ts');
const { default: assets } = await import('../../../game/data/world-assets.json');
const { createCollisionWorld, moveCharacter } = await import('../../../game/sim/world/collision.ts');
const { naturalLayout, footprintDistance } = await import('../../../game/sim/world/placement.ts');
const world = await import('../../../game/sim/world/world.ts');
const { heightAt, riverSurfaceAt, vegetationExclusion } = world;

// Relative to the lip, positive depth runs back into the mountain.
const height = (u, d) => heightAt(x + u, z + d);
const gap = (px, pz) => Math.hypot(px - x, Math.max(0, pz - z - 26, z - 48 - pz));

test('the cave and descent stay clear of the road, mine, river and supply sites', () => {
  assert.ok(x < 0 && z > mountainFoot(x) + 100 && level > 40);
  for (const [px, pz] of roadLine(1)) assert.ok(gap(px, pz) > 60, 'road beside the chute');
  for (let d = -48; d <= 26; d++) assert.ok(channelOffset(x, z + d) > 45, 'river beside the chute');
  const mine = pois.find(p => p.id === 'mine');
  assert.ok(gap(mine.x, mine.z) > 40, 'mine yard beside the chute');
  for (const p of pois) assert.ok(gap(p.x, p.z) > 20, p.id);

  const { parts } = placeParts(pois, { seed: WORLD_SEED, cacheId: CACHE_ID });
  assert.equal(parts.length, PARTS.length);
  assert.ok(parts.some(p => p.poiId === CACHE_ID && p.kind === 'fuse'));
  for (const p of parts) {
    const site = pois.find(q => q.id === p.poiId);
    const hook = p.hook && assets[p.asset].hooks[p.hook];
    const point = hook ? placeLocal(site, hook[0], hook[2]) : [p.ground.x, p.ground.z];
    assert.ok(gap(...point) > 20, p.part);
  }
});

test('the mountain contains a recessed floor high above the slope', () => {
  for (let d = 0; d <= 4; d++) for (let u = -6; u <= 6; u++) {
    assert.ok(Math.abs(height(u, d) - level - .045 * d) < .2, `floor at ${u}, ${d}`);
    assert.equal(vegetationExclusion(x + u, z + d), 1);
  }
  assert.ok(height(0, 15) + 7 < level, 'the back of the chamber is hidden behind the lip');
  assert.ok(height(0, 26) > level + 25, 'ridge behind the chamber');
  assert.ok(height(0, -23) < level - 15, 'steep drop below the lip');
  assert.ok(height(0, -45) < level - 25, 'descent to the foothills');
});

const terrain = createCollisionWorld(), solid = createCollisionWorld();
solid.replace('lair', [lairRock()]);

// Walk at 1.8 m/s and 60 Hz. Check every frame in case a fall crosses the room before the last step.
function walk(u, d, toU, toD, collisions = solid) {
  let p = { x: x + u, z: z + d, y: height(u, d) }, entered = false;
  const steps = Math.ceil(Math.hypot(toU - u, toD - d) / .03);
  for (let i = 0; i < steps; i++) {
    p = moveCharacter(p, (toU - u) / steps, (toD - d) / steps, 1.8, heightAt, collisions);
    if (Math.abs(p.x - x) < 6.8 && p.z >= z - .5 && p.z <= z + 16) entered = true;
  }
  return { entered, error: Math.hypot(p.x - x - toU, p.z - z - toD), depth: p.z - z };
}

test('the slope stops an uphill walk and the overhang stops falls from the ridge and flanks', () => {
  assert.ok(walk(0, -48, 0, 5, terrain).depth < -7, 'walked up the bare cliff');
  // A height field alone allows hikers to drop into the cut from these directions.
  for (const route of [[0, 28, 0, 3], [-14, 8, 0, 8], [14, 8, 0, 8]]) {
    assert.ok(walk(...route, terrain).entered, `control missed the chamber from ${route}`);
  }
  for (let u = -6; u <= 6; u += 3) for (const d of [28, -48, -7]) {
    assert.ok(!walk(u, d, u, 5).entered, `entered from ${u}, ${d}`);
  }
  for (let d = -1; d <= 17; d += 3) for (const u of [-14, 14]) {
    assert.ok(!walk(u, d, 0, d).entered, `entered from ${u}, ${d}`);
  }
});

test('the foot of the descent is dry, clear and walkable in both directions', () => {
  const landing = { ax: x, az: z - 48, bx: x, bz: z - 43 };
  const forest = naturalLayout({ ...world, exclusion: vegetationExclusion, radius: world.WORLD_RADIUS });
  for (let i = Math.floor((x - 10) / 32); i <= Math.floor((x + 10) / 32); i++) {
    for (let j = Math.floor((z - 58) / 32); j <= Math.floor((z - 33) / 32); j++) {
      for (const f of forest.cell(i, j).footprints) {
        assert.ok(footprintDistance(landing, f) > f.radius + .5, `${f.kind} on the landing`);
      }
    }
  }
  for (let d = -48; d <= -43; d += .5) for (let u = -3; u <= 3; u++) {
    assert.equal(riverSurfaceAt(x + u, z + d), undefined);
    assert.equal(vegetationExclusion(x + u, z + d), 1);
  }
  for (const route of [[0, -48, 0, -43], [0, -43, 0, -48], [-3, -45, 3, -45], [3, -45, -3, -45]]) {
    assert.ok(walk(...route).error < .05, `blocked at the foot of the cliff on ${route}`);
  }
});
