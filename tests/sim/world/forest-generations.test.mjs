import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.location ??= { search: '?world-v2&seed=7741' };
const { createNaturalLayout } = await import('../../../game/sim/world/placement.ts');
const { standAt, floorAt } = await import('../../../game/sim/world/stands.ts');
const { heightAt, vegetationExclusion, biomeAt, riverX, riverPresence, roadZ, WORLD_RADIUS } = await import('../../../game/sim/world/world.ts');
const geography = { heightAt, exclusion: vegetationExclusion, biomeAt, riverX, riverPresence, roadZ, radius: WORLD_RADIUS };

// Three blocks of 6 x 6 cells (192 m) of different wood: spruce by the road, the windthrow and wet ground west of it, pine knolls.
const BLOCKS = [[-4, -2], [-9, 1], [5, -7]];
const coords = BLOCKS.flatMap(([cx, cz]) => Array.from({ length: 36 }, (_, i) => [cx + i % 6, cz + Math.floor(i / 6)]));
const layout = createNaturalLayout(geography);
const cells = coords.map(([x, z]) => layout.cell(x, z));
const all = list => cells.flatMap(c => c[list]);
const trees = all('trees'), young = all('young');

/** Items bucketed on an 8 m grid, for asking what stands round a spot. */
function grid(items) {
  const buckets = new Map();
  for (const t of items) { const k = `${Math.floor(t.x / 8)},${Math.floor(t.z / 8)}`; (buckets.get(k) ?? buckets.set(k, []).get(k)).push(t); }
  return (x, z, r) => {
    const out = [];
    for (let i = Math.floor((x - r) / 8); i <= Math.floor((x + r) / 8); i++)
      for (let j = Math.floor((z - r) / 8); j <= Math.floor((z + r) / 8); j++)
        for (const t of buckets.get(`${i},${j}`) ?? []) if (Math.hypot(t.x - x, t.z - z) < r) out.push(t);
    return out;
  };
}
const treesNear = grid(trees), youngNear = grid(young);
/** Well inside a block, where every neighbour that could matter has been laid out. */
const interior = (x, z, margin) => BLOCKS.some(([cx, cz]) => x > cx * 32 + margin && x < (cx + 6) * 32 - margin && z > cz * 32 + margin && z < (cz + 6) * 32 - margin);

test('the far forest gets exactly the trees of the near one, and nothing that only the near one draws', () => {
  const far = createNaturalLayout(geography, true);
  for (const [i, [x, z]] of coords.entries()) {
    const cell = far.cell(x, z);
    assert.deepEqual(cell.trees, cells[i].trees, `${x},${z}`);
    assert.equal(cell.young.length + cell.snags.length + cell.deadfall.length, 0);
  }
});

test('trees, young growth and snags are the same whatever was asked before', () => {
  const other = createNaturalLayout(geography);
  for (const i of [40, 7, 39, 0, 75, 41, 6]) {
    const [x, z] = coords[i], cell = other.cell(x, z);
    assert.deepEqual([cell.trees, cell.young, cell.snags, cell.deadfall], [cells[i].trees, cells[i].young, cells[i].snags, cells[i].deadfall], `${x},${z}`);
  }
});

test('the generations are there, many small and few large', () => {
  const tall = t => t.tall ?? t.height * 31;
  const sizes = [...young, ...trees].map(tall);
  const band = (a, b) => sizes.filter(v => v >= a && v < b).length;
  const giants = trees.filter(t => t.old);
  assert.ok(young.length > trees.length * 1.5, `young ${young.length} against ${trees.length} trees`);
  assert.ok(band(0, 8) > band(8, 18) && band(8, 18) > band(27, 40) && band(27, 40) > band(31, 40) * 2, [band(0, 8), band(8, 18), band(18, 27), band(27, 40), band(31, 40)].join(' '));
  assert.ok(young.filter(t => t.tall < 3).length > young.filter(t => t.tall >= 5).length * 3, 'seedlings outnumber saplings');
  assert.ok(giants.length > 10 && giants.length < trees.length * .05, `${giants.length} giants`);
  assert.ok(giants.every(t => t.height > .68), 'a giant is a tall tree');
  assert.ok(all('snags').length > 5 && all('snags').length < trees.length * .06, `${all('snags').length} snags`);
  for (const t of young) assert.ok(t.tall >= .6 && t.tall <= 8 && t.kind >= 0 && t.kind < 8 && Number.isInteger(t.kind) && t.dense >= 0 && t.dense <= 1);
});

test('trees stand in groups with lanes between, and never crowd within two metres', () => {
  const inside = trees.filter(t => interior(t.x, t.z, 16));
  let crowded = 0, near = 0, far = 0;
  for (const t of inside) {
    for (const o of treesNear(t.x, t.z, 15)) {
      if (o === t) continue;
      const d = Math.hypot(o.x - t.x, o.z - t.z);
      // Stems of one birch clump share a foot.
      if (d < 1.2 && t.kind >> 1 === 2 && o.kind >> 1 === 2) continue;
      if (d < 2) crowded++;
      if (d >= 2 && d < 6) near++;
      else if (d >= 10) far++;
    }
  }
  assert.ok(crowded < inside.length * .01, `${crowded} of ${inside.length} crowded`);
  // Neighbours per square metre of the two rings: more close by than further off.
  const clumping = near / (6 * 6 - 2 * 2) / (far / (15 * 15 - 10 * 10));
  // The even grid this replaced had .85: a hole round every trunk. A closed wood that fills its openings cannot clump far.
  assert.ok(clumping > 1.1, `clumping ${clumping.toFixed(2)}`);
});

test('dead trunks lie the way the wind threw them', () => {
  const logs = all('deadfall');
  const off = logs.map(l => { const d = l.yaw - standAt(l.x, l.z).storm; return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180 / Math.PI; });
  assert.ok(logs.length > 60, `${logs.length} logs`);
  assert.ok(off.filter(v => v <= 25).length >= logs.length * .93, `${off.filter(v => v > 25).length} of ${logs.length} more than 25 degrees off`);
  assert.ok(off.every(v => v < 45), `${Math.max(...off)}`);
});

test('young trees come up in company', () => {
  const inside = young.filter(t => interior(t.x, t.z, 8));
  const lone = inside.filter(t => youngNear(t.x, t.z, 4).length < 2).length;
  assert.ok(lone < inside.length * .03, `${lone} of ${inside.length} stand alone`);
});

test('where the floor lies in shade something stands over it', () => {
  // The ground and the floor's plants read floorAt.shade, so closed wood there must be closed wood here: no opening some 9 m
  // across without a crown or young growth.
  let shaded = 0, open = 0;
  for (const [cx, cz] of BLOCKS) for (let x = cx * 32 + 12; x < (cx + 6) * 32 - 12; x += 5) for (let z = cz * 32 + 12; z < (cz + 6) * 32 - 12; z += 5) {
    if (floorAt(x, z).shade < .6 || vegetationExclusion(x, z) > .2 || Math.hypot(heightAt(x + .6, z) - heightAt(x - .6, z), heightAt(x, z + .6) - heightAt(x, z - .6)) / 1.2 > .55) continue;
    shaded++;
    // A grown crown reaches some 2.5 m out from its trunk, so a trunk within 7 m closes an opening of 9 m.
    if (!treesNear(x, z, 7).length && youngNear(x, z, 4.5).length < 3) open++;
  }
  assert.ok(shaded > 800, `${shaded}`);
  assert.ok(open < shaded * .025, `${open} of ${shaded} shaded spots are open`);
});
