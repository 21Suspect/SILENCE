// CPU-only review of the survey map and objective routes. No game, WebGL, browser or model loader.
// npm install --prefix work/map/renderer --no-save --ignore-scripts @napi-rs/canvas@0.1.80
// node --experimental-strip-types --no-warnings tools/playtest/survey.mjs 7741 overview
import os from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '../../tests/helpers/register-ts-hooks.mjs';

os.setPriority(0, 19);
process.env.RAYON_NUM_THREADS = '1';
const seed = Number(process.argv[2] ?? 7741), tag = process.argv[3] ?? 'overview';
if (!Number.isSafeInteger(seed) || !seed || !/^[a-z0-9_-]+$/i.test(tag)) throw new Error('Expected nonzero seed and file tag');
const folder = fileURLToPath(new URL('../../work/map/', import.meta.url));
mkdirSync(folder, { recursive: true });
const out = suffix => path.join(folder, seed + '-' + tag + suffix);
const { createCanvas } = createRequire(path.join(folder, 'renderer', 'adapter.cjs'))('@napi-rs/canvas');
globalThis.location = { search: '?seed=' + seed };
globalThis.document = { createElement(name) {
  if (name !== 'canvas') throw new Error('Only the survey canvas is available');
  return createCanvas(1, 1);
} };
const L = await import('../../game/sim/world/world-layout.ts');
const { placeParts, partsToItems } = await import('../../game/sim/run/parts.ts');
const { salvage } = await import('../../game/sim/run/salvage.ts');
const { caseSite } = await import('../../game/sim/run/field-cases.ts');
const { STAMINA } = await import('../../game/sim/player/stamina.ts');
const { BICYCLE } = await import('../../game/sim/player/bicycle.ts');
const { FITTINGS: fittings, MOORINGS: posts, MAIN_PATH: main } = await import('../../game/sim/world/field-sites.ts');
const { buildTrailGuide } = await import('../../game/sim/world/trail-guide.ts');
const { loadMapData, renderMap, runSliced, islandName } = await import('../../game/ui/map-art.ts');
const { default: assets } = await import('../../game/data/world-assets.json');
const pois = L.POI_PLACEMENTS;
const site = id => pois.find(p => p.id === id);
const here = (p, x = 0, z = 0) => {
  const [a, b] = L.placeLocal(p, x, z);
  return { x: a, z: b };
};
const layout = placeParts(pois, { seed, cacheId: L.CACHE_ID });
const gear = partsToItems(layout);
const items = { ...gear, ...salvage(pois, seed, gear) };
const locations = {
  cabin: here(site('cabin'), ...site('cabin').entrance),
  boat: fittings.boat.target, pump: fittings.pump.target, gate: fittings.gate.target,
  pad: here(L.LANDING_PAD), relay: here(site('relay-hut')), cache: here(site(L.CACHE_ID)),
};
for (const p of pois) {
  const c = caseSite(p);
  if (c) locations['case:' + c.id] = c;
}
for (const [id, i] of Object.entries(items)) {
  if (i.kind === 'backpack') continue;
  const p = site(i.poiId), h = assets[i.poi]?.hooks?.[i.hook];
  locations[id] = i.at ?? (h ? here(p, h[0], h[2]) : here(p));
}
const data = await loadMapData();
const sheet = await runSliced(b => renderMap(data, { w: 1184, h: 850, dpr: 1, style: 'sheet' }, b), 3);
writeFileSync(out('-paper.png'), sheet.canvas.toBuffer('image/png'));
const trails = await runSliced(b => buildTrailGuide([data.road, main, ...L.TRAIL_LINES], b), 2);
const pairs = (list, task) => list.slice(1).map((b, n) => task(list[n], b));
const routes = [['cabin', 'patch', 'cord', 'boat'], ['cabin', 'cord', 'patch', 'boat'], ['cabin', 'belt', 'pump', 'wheel', 'gate'], ['cabin', 'wheel', 'belt', 'pump', 'gate']];
const walk = ids => {
  const legs = pairs(ids, (a, b) => {
    const from = locations[a], to = locations[b], cross = Math.hypot(to.x - from.x, to.z - from.z);
    const trace = trails.route(from, to);
    return { a, b, direct: Math.round(cross), walk: trace ? Math.round(trace.metres) : null, points: trace?.points ?? [] };
  });
  const sum = key => legs.reduce((v, q) => v + (q[key] ?? q.direct), 0);
  return { ids, legs, direct: sum('direct'), walk: sum('walk') };
};
const walks = routes.map(walk);
const sweep = walk(['cabin', 'case:trailhead-board', 'case:watertower', 'case:ruin', 'case:pumphouse', 'boat']);
const seconds = {
  walk: Math.round(sweep.walk / STAMINA.walkSpeed), bikeTrail: Math.round(sweep.walk / BICYCLE.pathSpeed),
  bikeRoad: Math.round(sweep.walk / BICYCLE.roadSpeed),
};
const { coastZ } = await import('../../game/sim/world/coastal-geography.ts');
const shore = Array.from({ length: 241 }, (_, i) => { const x = fittings.boat.x - 20 + i * .5; return [x, coastZ(x)]; });
const review = { seed, island: islandName(), cache: L.CACHE_ID, locations, items, pois, trails: L.TRAIL_LINES, main, road: data.road, river: data.river,
  projection: { scale: sheet.proj.scale, origin: sheet.proj.toCanvas(0, 0) }, fittings, posts, shore, sweep, seconds,
  fords: L.FORDS, junctions: L.JUNCTIONS, bridge: L.ROAD_CROSSING, scatter: L.SCATTER_PLACEMENTS, walks };
const { inspectSites } = await import('./survey-sites.mjs');
review.zones = inspectSites(review, assets, here);
writeFileSync(out('.json'), JSON.stringify(review, (_, n) => typeof n === 'number' ? Math.round(n * 1000) / 1000 : n));
console.log(seed, islandName(), 'cache', L.CACHE_ID, 'trails', L.TRAIL_LINES.length, 'places', pois.length, 'labels', sheet.labels.spots.size);
for (const [id, p] of Object.entries(locations)) console.log(id, items[id]?.poiId ?? '-', Math.round(p.x), Math.round(p.z));
for (const { ids, legs, direct, walk } of walks) console.log(ids.join(' > '), direct, 'straight,', walk, 'by paths', legs.map(l => l.walk ?? 'direct'));
console.log('Early sweep', sweep.walk, 'm at constant speed in seconds', seconds);
for (const [id, zone] of Object.entries(review.zones)) if (zone.valid) {
  const support = zone.support?.map(v => Math.round(v * 1000));
  console.log(id, zone.valid.length, 'clear samples / 39', ...(support ? ['ground mm', Math.min(...support), Math.max(...support), 'overlap', ...zone.overlap] : []));
}
console.log(out('-paper.png'));
