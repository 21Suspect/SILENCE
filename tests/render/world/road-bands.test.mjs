import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
globalThis.location = { search: '?seed=7741' };
const { separateRoad } = await import('../../../game/render/world/road-bands.ts');
const { GROUND_ROAD, groundTileFeatures } = await import('../../../game/sim/world/ground-features.ts');
const { TERRAIN_CHUNK: size, TERRAIN_SEGMENTS: n, TERRAIN_STEP: step, worldGeographyGLSL } = await import('../../../game/sim/world/world.ts');
const { roadGap, roadFrameAt, roadArc, roadUAtArc, ROAD } = await import('../../../game/sim/world/road-geometry.ts');
const { ROAD_PLAN, roadRate } = await import('../../../game/sim/world/world-noise.ts');
const { roadSurface } = await import('../../../game/render/world/road-surface.ts');
const { ROAD_ENDS } = await import('../../../game/sim/world/world-layout.ts');
const { bendOffset, curveAt } = await import('../../../game/sim/world/road-plan.ts');
const { roadArcTable } = await import('../../../game/sim/world/road-profile.ts');

test('partitioning preserves every face and gives the road shader the whole verge, including the mountain bends', () => {
  const geo = new THREE.PlaneGeometry(size, size, n, n);
  const original = geo.index.array;
  const seen = new Uint8Array((n + 1) * (n + 1));
  // Check that the actual verge enters the road pass, including the
  // northbound turns where a test working in x alone could miss a tile.
  const west = ROAD_ENDS.find(e => e.side < 0), east = ROAD_ENDS.find(e => e.side > 0);
  const required = new Set();
  for (let s = roadArc(west.u); s <= roadArc(east.u); s += .5) {
    const { x, z, nx, nz } = roadFrameAt(roadUAtArc(s));
    for (const offset of [-ROAD.reach, 0, ROAD.reach]) {
      const tx = Math.floor((x + offset * nx) / size), tz = Math.floor((z + offset * nz) / size);
      required.add(`${tx},${tz}`);
    }
  }
  let tiles = 0, plain = 0;
  for (let tx = -16; tx <= 15; tx++) for (let tz = -12; tz <= Math.max(13, Math.ceil(Math.max(west.z, east.z) / size)); tz++) {
    if (!(groundTileFeatures(tx, tz) & GROUND_ROAD)) continue;
    required.delete(`${tx},${tz}`);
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
  assert.deepEqual([...required], [], 'tiles on the road must include its shader');
  assert.ok(tiles > 50);
  assert.ok(plain > .45 * tiles * n * n);
  geo.dispose();
});

test('the compact road table passes the original millimetre positions and arc lengths to the shader', () => {
  const compact = roadSurface(worldGeographyGLSL, 1024);
  const small = roadSurface(worldGeographyGLSL, 224);
  assert.equal(small.geography, worldGeographyGLSL);
  assert.ok(!small.table);
  const literalTable = new RegExp(`const\\s+float\\s+\\w+\\[${ROAD.arcCount}\\]\\s*=\\s*float\\[${ROAD.arcCount}\\]\\(([^)]*)\\)`);
  const heights = literalTable.exec(small.geography)[1].split(',').map(Number);
  const distances = literalTable.exec(small.functions)[1].split(',').map(Number);
  assert.equal(heights.length, ROAD.arcCount);
  assert.equal(distances.length, ROAD.arcCount);
  assert.doesNotMatch(compact.geography, literalTable);
  assert.doesNotMatch(compact.functions, literalTable);
  assert.match(compact.geography, new RegExp(`uniform\\s+vec4\\s+\\w+\\[${ROAD.arcCount}\\]`));
  const arc = roadArcTable(roadRate);
  assert.equal(compact.table.length, ROAD.arcCount * 4);
  for (let i = 0; i < ROAD.arcCount; i++) {
    assert.equal(heights[i], Number(ROAD_PLAN.z[i].toFixed(3)));
    assert.equal(distances[i], Number(arc[i].toFixed(3)));
    assert.equal(compact.table[i * 4], Math.fround(heights[i]));
    assert.equal(compact.table[i * 4 + 1], Math.fround(distances[i]));
    assert.equal(compact.table[i * 4 + 2], Math.fround(roadRate(ROAD.arcFrom + i * ROAD.arcStep)));
  }

  // Decode the actual constants supplied to both shader variants. The
  // inward offset can exceed the width of a whole tile at a tunnel.
  for (const shader of [small, compact]) {
    const bend = /vec2\s+roadBendGen\s*\([^)]*\)\s*\{([^}]*)\}/.exec(shader.geography)[1];
    const bends = [...bend.matchAll(/vec3\(([-.\d]+),\s*([-.\d]+),\s*([-.\d]+)\)/g)].map(([, start, length, rate]) =>
      ({ start: Math.fround(+start), length: Math.fround(+length), rate: Math.fround(+rate) }));
    assert.equal(bends.length, 2);
    const plan = { z: shader.table ? shader.table.filter((_, i) => i % 4 === 0) : heights.map(Math.fround), bends };
    for (const end of ROAD_ENDS) {
      for (let inset = 0; inset <= 280; inset += 2) {
        const u = roadUAtArc(roadArc(end.u) - end.side * inset);
        const { x, z, nx, nz } = roadFrameAt(u);
        const centre = curveAt(plan, u, {});
        assert.ok(Math.hypot(centre.x - x, centre.z - z) < .001, `shifted road at u=${u}`);
        for (const d of [-ROAD.reach, -3, 3, ROAD.reach]) {
          const px = x + d * nx, pz = z + d * nz;
          let v = px + end.side * bendOffset(bends[end.side > 0 ? 0 : 1], pz);
          for (let step = 0; step < 4; step++) {
            const q = curveAt(plan, v, {});
            v -= ((q.x - px) * q.dx + (q.z - pz) * q.dz) / (q.dx ** 2 + q.dz ** 2);
          }
          const q = curveAt(plan, v, {});
          const gap = ((pz - q.z) * q.dx - (px - q.x) * q.dz) / Math.hypot(q.dx, q.dz);
          assert.ok(Math.abs(gap - d) < (Math.abs(d) <= 3 ? .07 : .22), `verge projected to ${gap} at u=${u}`);
        }
      }
    }
  }
});
