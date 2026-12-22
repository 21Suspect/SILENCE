import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { buildTerrainTile, packTerrainTile, unpackTerrainTile } = await import('../../../game/render/world/terrain-geometry.ts');
const { tileSampler, blankSample } = await import('../../../game/render/world/ground-seat.ts');
const { createNaturalLayout } = await import('../../../game/sim/world/placement.ts');
const { floorAt } = await import('../../../game/sim/world/stands.ts');
const { heightAt, vegetationExclusion, biomeAt, riverX, riverPresence, roadZ, WORLD_RADIUS, TERRAIN_CHUNK } = await import('../../../game/sim/world/world.ts');

const layout = createNaturalLayout({ heightAt, exclusion: vegetationExclusion, biomeAt, riverX, riverPresence, roadZ, radius: WORLD_RADIUS });
const tile = { x: -1, z: -3 }, geometry = buildTerrainTile(tile, layout);

test('each terrain vertex carries the floor its spot is made of, and it crosses to the page', () => {
  const position = geometry.attributes.position, floor = geometry.attributes.floorCover, biome = geometry.attributes.biome;
  assert.equal(floor.count, position.count);
  for (let i = 0; i < position.count; i += 97) {
    const f = floorAt(position.getX(i), position.getZ(i));
    for (const [c, value] of [f.needles, f.leaves, f.moss, f.heather].entries()) assert.ok(Math.abs(floor.array[i * 4 + c] - value) < 1e-6);
    assert.ok(Math.abs(biome.array[i * 4 + 1] - f.shade) < 1e-6, 'the canopy\'s shade rides in biome.y');
  }
  const unpacked = unpackTerrainTile(packTerrainTile(tile, geometry));
  assert.equal(unpacked.attributes.floorCover.itemSize, 4);
  assert.deepEqual([...unpacked.attributes.floorCover.array], [...floor.array]);
});

test('a seat reads the ground exactly where the terrain mesh draws it', () => {
  const sample = tileSampler((tx, tz) => tx === tile.x && tz === tile.z ? geometry : undefined), out = blankSample();
  for (let k = 0; k < 400; k++) {
    const x = (tile.x + (k * .6180339 % 1)) * TERRAIN_CHUNK, z = (tile.z + (k * .4142135 % 1)) * TERRAIN_CHUNK;
    assert.ok(sample(x, z, out));
    assert.ok(Math.abs(out.y - heightAt(x, z)) < 2e-4, `${out.y} and ${heightAt(x, z)}`);
    assert.ok(Math.abs(Math.hypot(out.nx, out.ny, out.nz) - 1) < 1e-6 && out.ny > .3);
    assert.ok(out.floor.every(v => v >= -1e-6 && v <= 1 + 1e-6));
  }
  assert.equal(sample((tile.x + 2.5) * TERRAIN_CHUNK, tile.z * TERRAIN_CHUNK + 1, out), false);
});
