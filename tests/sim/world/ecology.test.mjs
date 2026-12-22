import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.location ??= { search: '' };   // the rebuilt world, as the game opens
const W = await import('../../../game/sim/world/world.ts');
const P = await import('../../../game/sim/world/placement.ts');
const E = await import('../../../game/sim/world/ecology.ts');

const geography = { heightAt: W.heightAt, exclusion: W.vegetationExclusion, biomeAt: W.biomeAt, riverX: W.riverX, riverPresence: W.riverPresence, roadZ: W.roadZ, radius: W.WORLD_RADIUS };
const layout = P.naturalLayout(geography);
const world = (extra = {}) => ({ heightAt: W.heightAt, exclusion: W.vegetationExclusion, layoutCell: (x, z) => layout.cell(x, z), radius: W.WORLD_RADIUS, ...extra });
const ecology = extra => E.createEcology(world(extra));
// A stretch of the forest west of the main trail.
const CELLS = []; for (let cz = 2; cz < 10; cz++) for (let cx = -12; cx < -4; cx++) CELLS.push([cx, cz]);

/** The drifts' plants, without the low layer under them. */
const lowFlora = p => p.flora === 'herb' || p.flora === 'wisp';
const drifting = plants => plants.filter(p => !lowFlora(p));
const lows = plants => plants.filter(lowFlora).map(p => (p.flora === 'herb' ? E.HERBS : E.WISPS)[p.variant]);
/** The share of a square's points with something growing (a low mat or a drift's plant) within 0.45 m. */
function carpeted(plants, x0, z0, side) {
  let covered = 0, all = 0;
  for (let x = x0 + .3; x < x0 + side; x += .7) for (let z = z0 + .3; z < z0 + side; z += .7) { all++; if (plants.some(p => Math.hypot(p.x - x, p.z - z) < .45)) covered++; }
  return covered / all;
}
/** An open floor of one stand everywhere, flat and dry unless said otherwise: no trees, no paths, no gaps. */
function uniform(kind, { wet = .2, soil = .8, shade = .1, floor = {} } = {}) {
  const stand = { pine: 0, spruce: 0, wet: 0, oak: 0, young: 0, heath: 0, kind, age: .5, gap: 0, storm: 0, [kind]: 1 };
  return E.createEcology({ heightAt: () => 2, exclusion: () => 0, layoutCell: () => ({ trees: [], rubble: [], deadfall: [], stumps: [] }), radius: 900,
    standAt: () => ({ ...stand }), siteAt: () => ({ slope: 0, south: 0, height: 0, wet, soil, exposed: .1 }),
    floorAt: () => ({ needles: .5, leaves: 0, moss: .5, heather: 0, shade, ...floor }), gapsIn: () => [], gladeAt: () => 0 });
}
const block = (eco, n = 12, at = 20) => {
  const plants = [];
  for (let cx = at; cx < at + n; cx++) for (let cz = at; cz < at + n; cz++) plants.push(...eco.grow(cx, cz));
  return plants;
};
const counts = plants => plants.reduce((c, p) => ({ ...c, [p.flora]: (c[p.flora] ?? 0) + 1 }), {});

test('the same cell grows the same plants, whatever was grown before it', () => {
  const a = ecology(), b = ecology();
  for (const [cx, cz] of CELLS.slice(0, 12)) a.grow(cx, cz);
  for (const [cx, cz] of CELLS.slice(0, 6)) assert.deepEqual(b.grow(cx, cz), a.grow(cx, cz));
});

test('no plant stands inside a trunk, rock, stump or fallen log', () => {
  const eco = ecology(), plants = CELLS.flatMap(([cx, cz]) => eco.grow(cx, cz));
  const near = new Set(); for (let x = -3; x <= -1; x++) for (let z = 0; z <= 2; z++) near.add(layout.cell(x, z));
  const trees = [], rocks = [], logs = [];
  for (const c of near) { trees.push(...c.trees); rocks.push(...c.rubble); logs.push(...c.deadfall); }
  assert.ok(plants.length > 100 && trees.length > 20, `${plants.length} plants, ${trees.length} trees`);
  for (const p of plants) {
    for (const t of trees) assert.ok(Math.hypot(p.x - t.x, p.z - t.z) >= .55 * t.width + .12 - 1e-9, `${p.flora} inside a trunk`);
    for (const r of rocks) assert.ok(Math.hypot(p.x - r.x, p.z - r.z) >= r.size * 1.1 - 1e-9, `${p.flora} inside a rock`);
    for (const d of logs) {
      const dx = Math.sin(d.yaw) * d.size * .5, dz = Math.cos(d.yaw) * d.size * .5, ax = d.x - dx, az = d.z - dz, l = d.size * d.size;
      const t = Math.max(0, Math.min(1, ((p.x - ax) * 2 * dx + (p.z - az) * 2 * dz) / l));
      assert.ok(Math.hypot(p.x - ax - 2 * dx * t, p.z - az - 2 * dz * t) >= d.variant + .08 - 1e-9, `${p.flora} inside a log`);
    }
  }
});

test('each stand grows its own two or three plants, and a closed spruce wood half as many, without grass', () => {
  const own = { pine: ['heather', 'bilberry', 'lichen', 'grass', 'tuft'], wet: ['fern', 'sedge'], oak: ['bramble', 'fern', 'bracken'], young: ['grass', 'tuft', 'bilberry', 'bracken'], heath: ['heather', 'grass', 'tuft', 'bilberry'] };
  for (const [kind, flora] of Object.entries(own)) {
    const plants = drifting(block(uniform(kind, { wet: kind === 'wet' ? .75 : .2, soil: kind === 'pine' ? .45 : .8 })));
    assert.ok(plants.length > 1500, `${kind}: ${plants.length} plants in ${Math.round((12 * 6.4) ** 2)} m2`);
    for (const p of plants) assert.ok(flora.includes(p.flora), `${kind} grows ${p.flora}`);
    const n = counts(plants);
    for (const f of flora.slice(0, 2)) assert.ok(n[f] > plants.length * .08, `${kind}: little ${f} (${n[f] ?? 0} of ${plants.length})`);
  }
  // Closed spruce: bilberry and fern in the moss, open floor between, and no grass where there is no light.
  const dark = drifting(block(uniform('spruce', { shade: .95 }))), open = drifting(block(uniform('heath')));
  assert.ok(dark.length > open.length * .3 && dark.length < open.length * .7, `closed spruce ${dark.length} against heath ${open.length}`);
  const inIt = counts(dark);
  assert.ok(inIt.bilberry > dark.length * .4 && inIt.fern > dark.length * .03, `closed spruce: ${JSON.stringify(inIt)}`);
  assert.ok(!dark.some(p => p.flora === 'grass' || p.flora === 'tuft'));
});

test('plants grow in drifts, closed inside, not as an even sprinkle', () => {
  const eco = uniform('pine', { soil: .5 }), plants = block(eco, 14);
  // Each plant's count in 3 m squares varies far more than a sprinkle would (variance over mean: 1 for random, below 1 even).
  const side = 3, x0 = 20 * 6.4, squares = Math.floor(14 * 6.4 / side) ** 2;
  for (const flora of ['heather', 'bilberry']) {
    const own = plants.filter(p => p.flora === flora), grid = new Map();
    for (const p of own) {
      const i = Math.floor((p.x - x0) / side), j = Math.floor((p.z - x0) / side);
      if (i < Math.floor(14 * 6.4 / side) && j < Math.floor(14 * 6.4 / side)) grid.set(`${i},${j}`, (grid.get(`${i},${j}`) ?? 0) + 1);
    }
    const values = [...grid.values()], mean = values.reduce((a, b) => a + b, 0) / squares;
    const variance = (values.reduce((s, v) => s + (v - mean) ** 2, 0) + (squares - values.length) * mean * mean) / squares;
    assert.ok(variance / mean > 4, `${flora}: dispersion ${(variance / mean).toFixed(2)}, spread evenly`);
  }
  // Closed: deep inside a drift of bilberry every half-metre square has a plant within a third of a metre.
  let inside = 0, covered = 0;
  const bilberry = plants.filter(p => p.flora === 'bilberry' || p.flora === 'heather');
  for (let x = x0 + 8; x < x0 + 70; x += .9) for (let z = x0 + 8; z < x0 + 70; z += .9) {
    const d = eco.driftAt(x, z);
    if (d.depth < .45 || (d.flora !== 'bilberry' && d.flora !== 'heather')) continue;
    inside++;
    if (bilberry.some(p => Math.hypot(p.x - x, p.z - z) < .42)) covered++;
  }
  assert.ok(inside > 100 && covered / inside > .9, `${covered} of ${inside} points inside drifts have a plant beside them`);
});

test('plants are biggest in the middle of their drift', () => {
  const eco = uniform('pine', { soil: .5 }), plants = block(eco, 10).filter(p => p.flora === 'heather' || p.flora === 'bilberry');
  const size = { deep: [], rim: [] };
  for (const p of plants) {
    const d = eco.driftAt(p.x, p.z);
    if (d.depth > .5) size.deep.push(p.size); else if (d.depth > 0 && d.depth < .15) size.rim.push(p.size);
  }
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
  assert.ok(size.deep.length > 100 && size.rim.length > 50);
  assert.ok(mean(size.deep) > mean(size.rim) * 1.15, `middle ${mean(size.deep).toFixed(2)}, rim ${mean(size.rim).toFixed(2)}`);
});

test('paths stay bare, their margins take grass, and what grows beside them leans away', () => {
  // A path along x = 160, 1.2 m half wide, through a young stand.
  const exclusion = x => Math.max(0, Math.min(1, 1 - (Math.abs(x - 160) - .5) / 1.4));
  const eco = E.createEcology({ heightAt: () => 2, exclusion, layoutCell: () => ({ trees: [], rubble: [], deadfall: [], stumps: [] }), radius: 900,
    standAt: () => ({ pine: 0, spruce: 0, wet: 0, oak: 0, young: 1, heath: 0, kind: 'young', age: .1, gap: 0, storm: 0 }),
    siteAt: () => ({ slope: 0, south: 0, height: 0, wet: .2, soil: .8, exposed: .1 }),
    floorAt: () => ({ needles: .5, leaves: 0, moss: .3, heather: 0, shade: .2 }), gapsIn: () => [], gladeAt: () => 0 });
  const plants = block(eco, 10);
  assert.ok(!plants.some(p => Math.abs(p.x - 160) < .9), 'a plant on the path');
  const margin = plants.filter(p => Math.abs(p.x - 160) < 2.2);
  assert.ok(margin.filter(p => p.flora === 'grass' || p.flora === 'tuft').length > margin.length * .4, 'the margin is not grass');
  const leaning = margin.filter(p => Math.abs(p.x - 160) < 1.8);
  assert.ok(leaning.length > 20);
  for (const p of leaning) assert.ok(p.leanX * (p.x - 160) >= 0, 'leans over the path');
});

test('a gap in the spruce takes a bilberry carpet round it', () => {
  const gap = { x: 160, z: 160, r: 5, age: .9, id: 7 };
  const eco = E.createEcology({ heightAt: () => 2, exclusion: () => 0, layoutCell: () => ({ trees: [], rubble: [], deadfall: [], stumps: [] }), radius: 900,
    standAt: (x, z) => ({ pine: 0, spruce: 1, wet: 0, oak: 0, young: 0, heath: 0, kind: 'spruce', age: .9, gap: Math.hypot(x - 160, z - 160) < 5 ? 1 : 0, storm: 0 }),
    siteAt: () => ({ slope: 0, south: 0, height: 0, wet: .2, soil: .8, exposed: .1 }),
    floorAt: (x, z) => ({ needles: .9, leaves: 0, moss: .3, heather: 0, shade: Math.hypot(x - 160, z - 160) < 6 ? .2 : .9 }),
    gapsIn: (x0, z0, x1, z1) => gap.x >= x0 && gap.x < x1 && gap.z >= z0 && gap.z < z1 ? [gap] : [], gladeAt: () => 0 });
  const plants = [];
  for (let cx = 23; cx < 28; cx++) for (let cz = 23; cz < 28; cz++) plants.push(...eco.grow(cx, cz));
  const round = plants.filter(p => p.flora === 'bilberry' && Math.hypot(p.x - 160, p.z - 160) < 5);
  assert.ok(round.length > 150, `${round.length} bilberry round the gap`);
});

test('bilberry rings the stumps and ferns arch over fallen logs', () => {
  const stump = { x: 160.2, z: 160.3, size: .4 }, log = { x: 163, z: 166, size: 4, yaw: Math.PI / 2, variant: .2 };
  const eco = E.createEcology({ heightAt: () => 2, exclusion: () => 0, layoutCell: (cx, cz) => cx === 5 && cz === 5 ? { trees: [], rubble: [], stumps: [stump], deadfall: [log] } : { trees: [], rubble: [], stumps: [], deadfall: [] }, radius: 900,
    standAt: () => ({ pine: 0, spruce: 1, wet: 0, oak: 0, young: 0, heath: 0, kind: 'spruce', age: .7, gap: 0, storm: 0 }),
    siteAt: () => ({ slope: 0, south: 0, height: -.3, wet: .5, soil: .8, exposed: .1 }),
    floorAt: () => ({ needles: .7, leaves: 0, moss: .5, heather: 0, shade: .5 }), gapsIn: () => [], gladeAt: () => 0 });
  const plants = [];
  for (let cx = 23; cx < 28; cx++) for (let cz = 23; cz < 28; cz++) plants.push(...eco.grow(cx, cz));
  assert.ok(plants.filter(p => p.flora === 'bilberry' && Math.hypot(p.x - stump.x, p.z - stump.z) < .8).length >= 3, 'no bilberry round the stump');
  const beside = plants.filter(p => p.flora === 'fern' && Math.abs(p.z - log.z) < .8 && Math.abs(p.x - log.x) < 2.2);
  assert.ok(beside.length >= 3, 'no ferns along the log');
  // Lean towards the log: its axis runs along x at z = 166.
  for (const p of beside.filter(p => p.leanZ !== 0)) assert.ok(p.leanZ * (log.z - p.z) > 0, 'a fern leaning away from its log');
});

test('a pine knoll holds heather on its top, bilberry on its shady side and pale lichen between', () => {
  const site = (x, z) => ({ slope: 0, south: z < 160 ? .6 : -.2, height: z < 160 ? .9 : -.1, wet: .1, soil: .4, exposed: .2 });
  const eco = E.createEcology({ heightAt: () => 2, exclusion: () => 0, layoutCell: () => ({ trees: [], rubble: [], deadfall: [], stumps: [] }), radius: 900,
    standAt: () => ({ pine: 1, spruce: 0, wet: 0, oak: 0, young: 0, heath: 0, kind: 'pine', age: .5, gap: 0, storm: 0 }),
    siteAt: site, floorAt: () => ({ needles: .5, leaves: 0, moss: .1, heather: .7, shade: .15 }), gapsIn: () => [], gladeAt: () => 0 });
  const plants = block(eco, 14, 18);
  const knoll = counts(plants.filter(p => p.z < 152)), side = counts(plants.filter(p => p.z > 170));
  assert.ok(knoll.heather > (knoll.bilberry ?? 0) * 3, `knoll ${JSON.stringify(knoll)}`);
  assert.ok(knoll.lichen > knoll.heather * .08, `knoll without its lichen ${JSON.stringify(knoll)}`);
  assert.ok(side.bilberry > (side.heather ?? 0), `shady side ${JSON.stringify(side)}`);
});

test('a few plants of a neighbouring drift stand inside the other one', () => {
  const eco = uniform('young'), plants = block(eco, 14);
  let inside = 0, strangers = 0;
  for (const p of drifting(plants)) {
    const d = eco.driftAt(p.x, p.z);
    if (d.depth < .25 || !d.flora) continue;
    inside++;
    if (d.flora !== (p.flora === 'tuft' ? 'grass' : p.flora)) strangers++;
  }
  assert.ok(inside > 300 && strangers > inside * .015 && strangers < inside * .25, `${strangers} strangers among ${inside}`);
});

test('a glade in the spruce carries grass, the closed wood round it none', () => {
  const in_ = (x, z) => Math.hypot(x - 180, z - 180) < 12;
  const eco = E.createEcology({ heightAt: () => 2, exclusion: () => 0, layoutCell: () => ({ trees: [], rubble: [], deadfall: [], stumps: [] }), radius: 900,
    standAt: () => ({ pine: 0, spruce: 1, wet: 0, oak: 0, young: 0, heath: 0, kind: 'spruce', age: .9, gap: 0, storm: 0 }),
    siteAt: () => ({ slope: 0, south: 0, height: 0, wet: .2, soil: .8, exposed: .1 }),
    floorAt: (x, z) => ({ needles: .9, leaves: 0, moss: .3, heather: 0, shade: in_(x, z) ? .15 : .92 }), gapsIn: () => [], gladeAt: (x, z) => +in_(x, z) });
  const plants = [];
  for (let cx = 24; cx < 33; cx++) for (let cz = 24; cz < 33; cz++) plants.push(...eco.grow(cx, cz));
  const grass = plants.filter(p => p.flora === 'grass' || p.flora === 'tuft');
  assert.ok(grass.filter(p => Math.hypot(p.x - 180, p.z - 180) < 11).length > 150, `${grass.length} grass`);
  assert.ok(grass.filter(p => Math.hypot(p.x - 180, p.z - 180) > 20).length < 10, 'grass under closed spruce');
  const inside = lows(plants.filter(p => Math.hypot(p.x - 180, p.z - 180) < 10));
  assert.ok(inside.filter(k => k === 'blades' || k === 'bladesb').length > inside.length * .5, 'a glade without its blades');
});

test('small plants stand under the drifts, each stand with its own, and fewer under the densest spruce', () => {
  for (const kind of ['pine', 'wet', 'oak', 'young', 'heath']) {
    const plants = block(uniform(kind, { wet: kind === 'wet' ? .6 : .2 }), 6);
    const share = carpeted(plants, 20 * 6.4 + 2, 20 * 6.4 + 2, 32);
    // In drifts with open ground between them, not a lawn and not specimens.
    assert.ok(share > .45 && lows(plants).length > 600, `${kind}: ${(share * 100).toFixed(0)} % grown, ${lows(plants).length} low plants`);
  }
  const dark = lows(block(uniform('spruce', { shade: .95 }), 6)), light = lows(block(uniform('spruce', { shade: .4 }), 6));
  assert.ok(dark.length > light.length * .15 && dark.length < light.length * .45, `spruce ${dark.length} in the dark, ${light.length} in the light`);
  const own = { pine: ['heath', 'crowberry', 'lingon', 'sprig', 'sprigb'], wet: ['sorrel', 'blades', 'frond', 'bladesb'], young: ['sprig', 'sprigb', 'blades', 'seedling', 'sorrel'] };
  for (const [kind, expected] of Object.entries(own)) {
    const grown = lows(block(uniform(kind, { wet: kind === 'wet' ? .6 : .2 }), 8));
    for (const k of expected) assert.ok(grown.filter(g => g === k).length > grown.length * .04, `${kind}: little ${k}`);
    // Between its drifts every stand has a thin scatter of blades and shoots.
    for (const k of grown) assert.ok(expected.includes(k) || ['blades', 'bladesb', 'sprig', 'sprigb', 'lingon'].includes(k), `${kind} grows ${k}`);
  }
});

test('the low layer is drifts that thin out, not an even cover', () => {
  const plants = block(uniform('pine'), 14).filter(lowFlora), side = 1.5, x0 = 20 * 6.4, n = Math.floor(14 * 6.4 / side);
  const grid = new Array(n * n).fill(0);
  for (const p of plants) { const i = Math.floor((p.x - x0) / side), j = Math.floor((p.z - x0) / side); if (i >= 0 && j >= 0 && i < n && j < n) grid[j * n + i]++; }
  // Against a thickly grown square (the ninth of ten).
  const full = [...grid].sort((a, b) => a - b)[Math.floor(grid.length * .9)];
  const bare = grid.filter(v => v <= full * .2).length / grid.length, dense = grid.filter(v => v >= full * .7).length / grid.length;
  const between = 1 - bare - dense;
  assert.ok(bare > .15 && dense > .15 && between > .15, `bare ${bare.toFixed(2)}, dense ${dense.toFixed(2)}, between ${between.toFixed(2)}`);
});

test('no low plant stands on the trodden middle of a path', () => {
  const exclusion = x => Math.max(0, Math.min(1, 1 - (Math.abs(x - 160) - .5) / 1.4));
  const eco = E.createEcology({ heightAt: () => 2, exclusion, layoutCell: () => ({ trees: [], rubble: [], deadfall: [], stumps: [] }), radius: 900,
    standAt: () => ({ pine: 0, spruce: 0, wet: 0, oak: 0, young: 1, heath: 0, kind: 'young', age: .1, gap: 0, storm: 0 }),
    siteAt: () => ({ slope: 0, south: 0, height: 0, wet: .2, soil: .8, exposed: .1 }),
    floorAt: () => ({ needles: .5, leaves: 0, moss: .3, heather: 0, shade: .2 }), gapsIn: () => [], gladeAt: () => 0 });
  const low = block(eco, 10).filter(lowFlora);
  assert.ok(low.length > 1000 && !low.some(p => Math.abs(p.x - 160) < .85), 'a low plant on the path');
});

test('sedge runs in an unbroken belt round a wet hollow', () => {
  // A hollow at (180, 180): waterlogged in the middle, dry 14 m out.
  const eco = E.createEcology({ heightAt: () => 2, exclusion: () => 0, layoutCell: () => ({ trees: [], rubble: [], deadfall: [], stumps: [] }), radius: 900,
    standAt: () => ({ pine: 0, spruce: 1, wet: 0, oak: 0, young: 0, heath: 0, kind: 'spruce', age: .9, gap: 0, storm: 0 }),
    siteAt: (x, z) => ({ slope: 0, south: 0, height: -.5, wet: Math.max(.1, 1 - Math.hypot(x - 180, z - 180) / 24), soil: .8, exposed: .1 }),
    floorAt: () => ({ needles: .6, leaves: 0, moss: .5, heather: 0, shade: .3 }), gapsIn: () => [], gladeAt: () => 0 });
  const plants = [];
  for (let cx = 24; cx < 33; cx++) for (let cz = 24; cz < 33; cz++) plants.push(...eco.grow(cx, cz));
  const sedge = plants.filter(p => p.flora === 'sedge');
  // Wet .65 is 8.4 m out: every tenth of the way round has sedge within 0.8 m of that circle.
  let met = 0;
  for (let i = 0; i < 40; i++) {
    const a = i / 40 * Math.PI * 2;
    if (sedge.some(p => Math.hypot(p.x - 180 - Math.cos(a) * 8.6, p.z - 180 - Math.sin(a) * 8.6) < .9)) met++;
  }
  assert.ok(met >= 37, `sedge at ${met} of 40 points round the hollow`);
});

test('flowers stand in small groups, one at most to 15 m', () => {
  const eco = E.createEcology({ heightAt: () => 2, exclusion: () => 0, layoutCell: () => ({ trees: [], rubble: [], deadfall: [], stumps: [] }), radius: 900,
    standAt: () => ({ pine: 0, spruce: 0, wet: 0, oak: 0, young: 0, heath: 1, kind: 'heath', age: .5, gap: 0, storm: 0 }),
    siteAt: () => ({ slope: 0, south: 0, height: 0, wet: .2, soil: .8, exposed: .1 }),
    floorAt: () => ({ needles: 0, leaves: 0, moss: .2, heather: .2, shade: .1 }), gapsIn: () => [], gladeAt: () => 1 });
  const flowers = block(eco, 14).filter(p => p.flora === 'wisp' && /daisy|hawkweed/.test(E.WISPS[p.variant]));
  // By 15 m square: a group's flowers are within 2 m of each other, and no square has more than one group.
  const squares = new Map();
  for (const p of flowers) { const k = `${Math.floor(p.x / 15)},${Math.floor(p.z / 15)}`; squares.set(k, [...squares.get(k) ?? [], p]); }
  const sizes = [...squares.values()].map(g => g.length);
  assert.ok(sizes.length > 10, `${sizes.length} groups`);
  for (const g of squares.values()) for (const a of g) assert.ok(Math.hypot(a.x - g[0].x, a.z - g[0].z) < 2.4, 'two groups in one square');
  assert.ok(new Set(sizes).size >= 4 && Math.max(...sizes) <= 8, `group sizes ${sizes.join(' ')}`);
});

test('the small plants gather round stumps, logs and stones', () => {
  const stumps = [[132, 132], [141, 139], [150, 133], [136, 148], [148, 147]].map(([x, z]) => ({ x, z, size: .35 }));
  const at = (x, z) => ({ trees: [], rubble: [], deadfall: [], stumps: x === 4 && z === 4 ? stumps : [] });
  const eco = E.createEcology({ heightAt: () => 2, exclusion: () => 0, layoutCell: at, radius: 900,
    standAt: () => ({ pine: 0, spruce: 0, wet: 0, oak: 1, young: 0, heath: 0, kind: 'oak', age: .5, gap: 0, storm: 0 }),
    siteAt: () => ({ slope: 0, south: 0, height: 0, wet: .2, soil: .8, exposed: .1 }),
    floorAt: () => ({ needles: .1, leaves: .7, moss: .2, heather: 0, shade: .4 }), gapsIn: () => [], gladeAt: () => 0 });
  const low = block(eco, 5, 19).filter(lowFlora);
  const near = stumps.reduce((n, s) => n + low.filter(p => Math.hypot(p.x - s.x, p.z - s.z) < .9).length, 0) / (stumps.length * Math.PI * (.81 - .13));
  const all = low.length / (32 * 32);
  assert.ok(near > all * 1.25, `${near.toFixed(2)} a square metre round the stumps, ${all.toFixed(2)} in the open`);
});
