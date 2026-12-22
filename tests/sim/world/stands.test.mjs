import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.location ??= { search: '?world-v2&seed=7741' };
const { siteAt, siteCacheStats } = await import('../../../game/sim/world/site.ts');
const { standAt, floorAt, standWeightsAt, gapsIn, STAND_KINDS } = await import('../../../game/sim/world/stands.ts');
const { coastDistance, lakeOutline } = await import('../../../game/sim/world/coastal-geography.ts');
const { biomeAt, riverX } = await import('../../../game/sim/world/world.ts');

// Dry ground of the wooded island, on a grid that never falls on the site's 8 m lattice.
const spots = [];
for (let x = -430; x <= 430; x += 13.3) for (let z = -250; z <= 330; z += 13.7)
  if (coastDistance(x, z) > 40 && lakeOutline(x, z) > 4 && Math.abs(x - riverX(z)) > 6 && Math.hypot(x, z) < 520) spots.push([x, z]);

test('stands are weights that sum to one, led by their kind, and everything else stays in range', () => {
  for (const [x, z] of spots) {
    const s = standAt(x, z), site = siteAt(x, z), f = floorAt(x, z);
    let sum = 0;
    for (const k of STAND_KINDS) { assert.ok(s[k] >= 0 && s[k] <= 1); sum += s[k]; assert.ok(s[s.kind] >= s[k], 'the leading kind'); }
    assert.ok(Math.abs(sum - 1) < 1e-9);
    assert.ok(s.age >= 0 && s.age <= 1 && s.gap >= 0 && s.gap <= 1 && Number.isFinite(s.storm));
    assert.ok(site.slope >= 0 && Math.abs(site.south) <= 1 && Math.abs(site.height) <= 1);
    for (const v of [site.wet, site.soil, site.exposed, ...Object.values(f)]) assert.ok(v >= 0 && v <= 1, `${v}`);
  }
});

test('the site decides the stand: wet woods lie low and damp, pine stands high on thin soil', () => {
  const mean = { wet: [], pine: [], spruce: [], oak: [] };
  for (const [x, z] of spots) { const s = standAt(x, z); if (mean[s.kind]) mean[s.kind].push(siteAt(x, z)); }
  const avg = (kind, key) => mean[kind].reduce((a, v) => a + v[key], 0) / mean[kind].length;
  for (const kind of Object.keys(mean)) assert.ok(mean[kind].length > 60, `${kind} stands exist (${mean[kind].length})`);
  assert.ok(avg('wet', 'height') < avg('pine', 'height') - .4, `${avg('wet', 'height')} ${avg('pine', 'height')}`);
  assert.ok(avg('wet', 'wet') > avg('pine', 'wet') + .25);
  assert.ok(avg('pine', 'soil') < avg('spruce', 'soil') - .15);
  assert.ok(avg('oak', 'exposed') < avg('pine', 'exposed'));
});

test('a walk crosses stands tens of metres long, through ragged seams where the species mix', () => {
  let runs = 0, length = 0, mixed = 0, total = 0, sharpest = 0;
  for (let z = -200; z <= 300; z += 50) {
    let kind, start = -380;
    let before;
    for (let x = -380; x <= 380; x += 2) {
      if (coastDistance(x, z) < 30 || lakeOutline(x, z) < 8) { kind = undefined; before = undefined; continue; }
      const w = standWeightsAt(x, z);
      total++; if (w[w.kind] < .75) mixed++;
      if (before) for (const k of STAND_KINDS) sharpest = Math.max(sharpest, Math.abs(w[k] - before[k]));
      before = w;
      if (w.kind !== kind) { if (kind !== undefined) { runs++; length += x - start; } kind = w.kind; start = x; }
    }
  }
  const mean = length / runs;
  assert.ok(mean > 25 && mean < 130, `mean run ${mean.toFixed(0)} m over ${runs}`);
  assert.ok(mixed / total > .08 && mixed / total < .5, `mixed ground ${(mixed / total).toFixed(2)}`);
  assert.ok(sharpest < .75, `no hard line: ${sharpest.toFixed(2)} in 2 m`);
});

test('gaps are openings 6 to 14 m across, more of them in old woods', () => {
  const gaps = gapsIn(-420, -240, 420, 320);
  assert.ok(gaps.length > 80 && gaps.length < 700, `${gaps.length}`);
  for (const g of gaps) {
    assert.ok(g.r >= 3 && g.r <= 7.01);
    assert.ok(standAt(g.x, g.z).gap > .95, 'the middle of an opening');
  }
  const old = gaps.filter(g => g.age > .6).length, young = gaps.filter(g => g.age < .4).length;
  assert.ok(old > young * 1.4, `${old} old, ${young} young`);
});

test('the floor agrees with the stand and the water', () => {
  const by = { needles: {}, leaves: {}, moss: {} };
  const add = (map, k, v) => { (map[k] ??= []).push(v); };
  for (const [x, z] of spots) {
    const s = standAt(x, z), f = floorAt(x, z), wet = siteAt(x, z).wet;
    add(by.needles, s.kind, f.needles); add(by.leaves, s.kind, f.leaves); add(by.moss, wet > .6 ? 'wet' : wet < .1 ? 'dry' : 'middle', f.moss);
  }
  const avg = a => a.reduce((s, v) => s + v, 0) / a.length;
  assert.ok(avg(by.needles.spruce) > avg(by.needles.oak) + .35);
  assert.ok(avg(by.leaves.oak) > avg(by.leaves.spruce) + .45);
  assert.ok(avg(by.moss.wet) > avg(by.moss.dry) + .35);
});

test('the same ground answers the same after the caches have turned over, and they stay bounded', () => {
  const first = spots.slice(0, 40).map(([x, z]) => standAt(x, z));
  for (let x = -5000; x <= 5000; x += 61) for (let z = -2000; z <= 2000; z += 67) siteAt(x, z);
  for (let x = -3000; x <= 3000; x += 23) for (let z = -900; z <= 900; z += 29) standAt(x, z);
  assert.ok(siteCacheStats().tiles <= 520 && siteCacheStats().bytes < 2_500_000, JSON.stringify(siteCacheStats()));
  spots.slice(0, 40).reverse().forEach(([x, z], i) => assert.deepEqual(standAt(x, z), first[39 - i]));
});

test('biomes are read from the stands: groves of oak and birch, heath on the heaths', () => {
  // Biomes are read on a 16 m lattice, so they agree on average and in the middle of a stand, not to the metre at a seam.
  const by = { grove: [], heath: [], spruce: [] };
  for (const [x, z] of spots) {
    const b = biomeAt(x, z), s = standAt(x, z);
    if (s.oak + s.wet > .9) by.grove.push(b.grove);
    if (s.heath > .9) by.heath.push(b.heath);
    if (s.spruce > .9) by.spruce.push(b.forest + b.alpine);
  }
  for (const [name, list] of Object.entries(by)) {
    assert.ok(list.length > 25, `${name} ${list.length}`);
    assert.ok(list.reduce((a, v) => a + v, 0) / list.length > .75, `${name} ${list.reduce((a, v) => a + v, 0) / list.length}`);
  }
});

test('no opening lies over the water, the beach or the road, where no tree can have fallen', async () => {
  const { lakeDistance, beachWidth } = await import('../../../game/sim/world/coastal-geography.ts');
  const { roadGap } = await import('../../../game/sim/world/road-geometry.ts');
  const { ROAD } = await import('../../../game/sim/world/road-profile.ts');
  const gaps = gapsIn(-520, -300, 520, 380);
  assert.ok(gaps.length > 80);
  for (const g of gaps) {
    assert.ok(lakeDistance(g.x, g.z) >= g.r && coastDistance(g.x, g.z) >= beachWidth(g.x, g.z), `water at ${g.x.toFixed(0)},${g.z.toFixed(0)}`);
    assert.ok(roadGap(g.x, g.z) >= ROAD.clearTo, `road at ${g.x.toFixed(0)},${g.z.toFixed(0)}`);
  }
});
