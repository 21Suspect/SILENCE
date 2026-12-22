import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { growRoots, HABITS } = await import('../../../game/render/world/root-system.ts');
const S = await import('../../../game/render/world/ground-seat.ts');
const { addRoots, createRootWood } = await import('../../../game/render/world/root-mesh.ts');

const starts = stem => [0, 1.3, 2.4, 3.9, 5.1].map(angle => ({ angle, half: stem * .3 }));
const tree = (species, seed, extra = {}) => { const stem = [.42, .45, .26, .62][species]; return { x: 3, z: -5, seed, species, stem, starts: starts(stem), ...extra }; };
const slope = (gx, gz) => ({ ground: (x, z) => x * gx + z * gz });
const each = run => { for (let species = 0; species < HABITS.length; species++) for (const seed of [3, 17, 201, 4242]) run(tree(species, seed), species, seed); };

test('the same tree grows the same roots, another seed other ones', () => {
  const nodes = seed => growRoots(tree(1, seed), slope(0, .1)).roots.map(r => r.nodes.map(n => [n.x, n.z, n.top]));
  assert.deepEqual(nodes(5), nodes(5));
  assert.notDeepEqual(nodes(5), nodes(6));
});

test('a root thins on its way, and its wood never hangs over the soil', () => each((t, species, seed) => {
  for (const { nodes } of growRoots(t, slope(.12, 0)).roots) {
    assert.ok(nodes.at(-1).r <= Math.max(.0091, nodes[0].r * .75), `${species}/${seed}: ${nodes[0].r} to ${nodes.at(-1).r}`);
    // The widest point of the wood lies at top - h: the soil reaches it or stands higher. At the stem the flanks go on down to
    // 1.4 h under the back (root-mesh.ts UNDER).
    for (const n of nodes) assert.ok(n.bank >= n.top - n.h * (n.near > .02 ? 1.33 : 1.06), `${species}/${seed}: air under a root at ${n.s.toFixed(2)} m`);
  }
}));

test('most of a root is under the soil it lifts, and it shows again beyond the foot on some trees', () => {
  let bare = 0, all = 0, again = 0;
  each(t => {
    const system = growRoots(t, slope(0, 0));
    for (const { nodes } of system.roots) {
      let hidden = false;
      for (const n of nodes) {
        const out = n.top > system.lift(n.x, n.z) + .004; all++; if (out) bare++;
        if (!out && n.s > .3) hidden = true; else if (out && hidden) { again++; hidden = false; }
      }
    }
  });
  assert.ok(bare / all > .06 && bare / all < .4, `${(bare / all * 100).toFixed(0)} % bare`);
  assert.ok(again >= 12, `${again} times out again on sixteen trees`);
});

test('the lifted soil is a bank, not a wall: no steeper than about 50 degrees', () => each((t, species, seed) => {
  const system = growRoots(t, slope(0, 0)), d = .02;
  for (let i = 0; i < 1500; i++) {
    const a = i * 2.39996, r = t.stem + (system.radius - t.stem) * Math.sqrt(i / 1500), x = t.x + Math.cos(a) * r, z = t.z + Math.sin(a) * r;
    const steep = Math.hypot(system.lift(x + d, z) - system.lift(x - d, z), system.lift(x, z + d) - system.lift(x, z - d)) / (2 * d);
    assert.ok(steep < 1.2, `${species}/${seed}: ${steep.toFixed(2)} at ${r.toFixed(2)} m`);
  }
}));

test('no root runs onto a road or into the next stem', () => {
  each((t, species, seed) => {
    const other = { x: t.x + 1.7, z: t.z + .2, r: .4 }, road = x => x < t.x - 1.6;
    for (const { nodes } of growRoots(t, { ...slope(0, 0), blocked: x => road(x), others: [other] }).roots) for (const n of nodes) {
      assert.ok(!road(n.x) || n.s === 0, `${species}/${seed}: on the road`);
      if (n.top > 0) assert.ok(Math.hypot(n.x - other.x, n.z - other.z) > other.r * .7, `${species}/${seed}: in the other stem`);
    }
  });
});

test('the wood and the raised soil: whole numbers, the soil facing up, every end of the wood under the ground', () => each((t, species, seed) => {
  const ground = (x, z, out) => { out.y = x * .1; const n = 1 / Math.hypot(.1, 1); out.nx = -.1 * n; out.ny = n; out.nz = 0; out.horizonY = out.y; out.treeGround = 1; out.biome = [0, 0, 0, 0]; out.floor = [1, 0, 0, 0]; return true; };
  const system = growRoots(t, slope(.1, 0)), soil = S.createCollarMesh(), wood = createRootWood();
  assert.ok(addRoots(system, { lift: () => 0, cover: () => [0, 0] }, ground, soil, wood, [1, 1, 1]));
  const g = soil.geometry(), p = g.getAttribute('position'), n = g.getAttribute('normal');
  assert.ok(p.count > 100 && p.count < 9000, `${p.count} soil points`);
  for (let i = 0; i < p.count; i++) assert.ok(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i)) && n.getY(i) > .3, `${species}/${seed}: soil point ${i}`);
  assert.ok(wood.vertices > 30 && wood.vertices < 6000 && wood.normal.every(Number.isFinite), `${wood.vertices} wood points`);
  // The two lowest points of every ring lie in the soil.
  for (const [i, sides] of wood.rings) assert.ok(wood.above[i] < .02 && wood.above[i + sides] < .02, `${species}/${seed}: ${wood.above[i].toFixed(3)} / ${wood.above[i + sides].toFixed(3)} over the soil`);
}));
