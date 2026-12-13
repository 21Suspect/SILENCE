import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
globalThis.location = { search: '?seed=7741' };
const { separateRoad } = await import('../../../game/render/world/road-bands.ts');
const { GROUND_ROAD, groundTileFeatures } = await import('../../../game/sim/world/ground-features.ts');
const { TERRAIN_CHUNK: size, TERRAIN_SEGMENTS: n, TERRAIN_STEP: step, worldGeographyGLSL } = await import('../../../game/sim/world/world.ts');
const { roadGap, ROAD } = await import('../../../game/sim/world/road-geometry.ts');
const { ROAD_PLAN, roadZ, roadSlope } = await import('../../../game/sim/world/world-noise.ts');
const { roadSurface } = await import('../../../game/render/world/road-surface.ts');
const { roadArcTable } = await import('../../../game/sim/world/road-profile.ts');

test('partitioning preserves every face and gives the road shader the whole verge, including the mountain bends', () => {
  const geo = new THREE.PlaneGeometry(size, size, n, n);
  const original = geo.index.array;
  const seen = new Uint8Array((n + 1) * (n + 1));
  let tiles = 0, plain = 0;
  for (let tx = -16; tx <= 15; tx++) for (let tz = -12; tz <= 13; tz++) {
    if (groundTileFeatures(tx, tz) !== GROUND_ROAD) continue;
    const ids = original.slice(), cut = separateRoad(ids, tx, tz);
    assert.equal(cut % 6, 0);
    tiles++; plain += cut / 6;
    seen.fill(0);
    for (let i = 0; i < ids.length; i += 6) {
      const first = ids[i], x = first % (n + 1), z = Math.floor(first / (n + 1));
      assert.ok(x < n && z < n);
      assert.equal(seen[first]++, 0);
      const start = (z * n + x) * 6;
      for (let k = 0; k < 6; k++) assert.equal(ids[i + k], original[start + k]);
      if (i >= cut) continue;
      const px = tx * size + x * step, pz = tz * size + z * step;
      for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1], [.5, .5]]) {
        if (roadGap(px + dx * step, pz + dz * step, 10) <= ROAD.reach) {
          assert.fail(`missing verge at ${px}, ${pz}`);
        }
      }
    }
  }
  assert.ok(tiles > 50);
  assert.ok(plain > .45 * tiles * n * n);
  geo.dispose();
});

test('the compact road table passes the original millimetre positions and arc lengths to the shader', () => {
  const compact = roadSurface(worldGeographyGLSL, 1024);
  const small = roadSurface(worldGeographyGLSL, 224);
  assert.equal(small.geography, worldGeographyGLSL);
  assert.ok(!small.table);
  assert.match(small.functions, /const float ROAD_ARC/);
  assert.doesNotMatch(compact.geography, /ROAD_PLAN\[/);
  assert.doesNotMatch(compact.functions, /ROAD_ARC\[/);
  assert.match(compact.geography, /uniform vec4 uTerrainRoad/);
  const arc = roadArcTable(roadZ, roadSlope);
  assert.equal(compact.table.length, ROAD.arcCount * 4);
  for (let i = 0; i < ROAD.arcCount; i++) {
    assert.equal(compact.table[i * 4], Math.fround(Number(ROAD_PLAN.z[i].toFixed(3))));
    assert.equal(compact.table[i * 4 + 1], Math.fround(Number(arc[i].toFixed(3))));
    assert.equal(compact.table[i * 4 + 2], Math.fround(Math.hypot(1, roadSlope(ROAD.arcFrom + i * ROAD.arcStep))));
  }
});
