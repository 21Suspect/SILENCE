// Draw route comparisons and site plans from the offscreen survey files. No running game.
// node --experimental-strip-types --no-warnings tools/playtest/chart.mjs 7741 after [before]
import os from 'node:os';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTrailGuide } from '../../game/sim/world/trail-guide.ts';

os.setPriority(0, 19);
process.env.RAYON_NUM_THREADS = '1';
const [seed = '7741', tag = 'overview', early] = process.argv.slice(2);
if (!/^\d+$/.test(seed) || ![tag, early ?? 'none'].every(x => /^[a-z0-9_-]+$/i.test(x))) throw new Error('Expected seed and tag(s)');
const folder = fileURLToPath(new URL('../../work/map/', import.meta.url));
const { createCanvas, loadImage } = createRequire(path.join(folder, 'renderer', 'adapter.cjs'))('@napi-rs/canvas');
const file = (id, name) => path.join(folder, seed + '-' + id + name);
const distance = (x, y) => Math.hypot(x.x - y.x, x.z - y.z);
const point = (x, z) => ({ x, z });
const ink = '#122623', paper = '#f6eed9', sage = '#acd9be', warm = '#f5ae78', gray = '#a9bcb0', faded = '#38534c';
const colors = { boat: '#00675e', mine: '#954514', rescue: '#40395e', first: '#8b452c' };
const names = { cabin: 'Cabin', cord: 'Starter cord', patch: 'Hull patch', boat: 'Boat', belt: 'Pump belt', pump: 'Pump', wheel: 'Valve wheel',
  gate: 'Floodgate', pad: 'Landing pad', relay: 'Radio call', 'call-fuel': 'Fuel', 'pad-fuel': 'Fuel', 'pad-bulbs': 'Bulbs', 'pad-cable': 'Cable',
  'call-fuse-1': 'Fuse', 'call-fuse-2': 'Fuse', 'call-fuse-3': 'Fuse', wake: 'Wake', pack: 'Pack', torch: 'Torch', chest: 'Chest',
  board: 'Board', switch: 'Lights', power: 'Power', crate: 'Crate' };
const sites = { 'trailhead-board': 'Trailhead', watertower: 'Water tower', 'hunter-camp': 'Camp', 'logging-camp': 'Logging camp',
  'relay-hut': 'Radio mast', busstop: 'Bus stop', hide: 'Deer stand' };
const siteTitle = k => sites[k] ?? (k ? k[0].toUpperCase() + k.slice(1) : '');
const fmt = m => Math.round(m).toLocaleString('en-US') + ' m';
const font = (size, family, weight) => (weight ?? 400) + ' ' + size + 'px "' + (family ?? 'Segoe UI') + '"';
let c, g;
function canvas(w, h) {
  c = createCanvas(w, h); g = c.getContext('2d');
  g.lineJoin = 'round'; g.lineCap = 'round'; rect(0, 0, w, h, ink);
}
function rect(x, y, w, h, color) { g.fillStyle = color; g.fillRect(x, y, w, h); }
function label(str, x, y, size, color = paper, weight, family, align = 'left', max = 2500) {
  g.font = font(size, family, weight);
  g.textAlign = align; g.textBaseline = 'alphabetic'; g.fillStyle = color;
  g.fillText(str, x, y, max);
}
function line(pts, col, width, dash = []) {
  g.beginPath(); g.setLineDash(dash); g.lineWidth = width; g.strokeStyle = col;
  pts.forEach(([x, y], i) => { if (!i) g.moveTo(x, y); else g.lineTo(x, y); });
  g.stroke(); g.setLineDash([]);
}
function circle(x, y, r, color, edge, stroke = 2) {
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = color; g.fill();
  if (edge) { g.lineWidth = stroke; g.strokeStyle = edge; g.stroke(); }
}
function number(x, y, i, color, size = 14) {
  circle(x, y, size, color, paper, 2.5);
  label(String(i), x, y + size * .39, size * 1.16, paper, 700, 'Segoe UI', 'center');
}
function crop(x, y, w, h) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
}
function head(data, title, caption) {
  rect(38, 27, 21, 5, warm);
  label('S I L E N C E     /     I S L A N D   S U R V E Y', 72, 35, 14, sage, 600);
  label(data.island.toUpperCase() + '     ·     SEED  ' + seed, c.width - 39, 36, 16, sage, 600, 'Consolas', 'right');
  label(title, 36, 92, 48, paper, 400, 'Georgia');
  label(caption, c.width - 39, 90, 19, gray, 400, undefined, 'right', 720);
  rect(38, 115, c.width - 76, 1, faded);
}
function save(suffix) {
  const name = file(tag, '-' + suffix + '.png');
  writeFileSync(name, c.toBuffer('image/png')); console.log(name);
}

async function parse(id) {
  const data = JSON.parse(readFileSync(file(id, '.json')));
  const p = data.locations, graph = buildTrailGuide([data.road, data.main, ...data.trails], { over: () => false }).next().value;
  const image = await loadImage(file(id, '-paper.png'));
  const proj = data.projection ?? { origin: [480.889, 325.111], scale: 806 / 1170 };
  const makeWalk = ids => {
    const legs = ids.slice(1).map((b, j) => {
      const a = ids[j], route = graph.route(p[a], p[b]);
      return { a, b, points: route?.points ?? [], metres: Math.round(route?.metres ?? distance(p[a], p[b])) };
    });
    return { ids, legs, metres: legs.reduce((s, l) => s + l.metres, 0) };
  };
  const best = (i, j) => [i, j].map(k => makeWalk(data.walks[k].ids)).sort((a, b) => a.metres - b.metres)[0];
  const nearest = (from, list) => {
    const out = [];
    while (list.length) {
      list.sort((a, b) => distance(p[from], p[a]) - distance(p[from], p[b]));
      from = list.shift(); out.push(from);
    }
    return out;
  };
  const fuses = nearest('cabin', ['call-fuse-1', 'call-fuse-2', 'call-fuse-3']);
  const fuel = nearest('relay', ['call-fuel', 'pad-fuel']);
  const lights = nearest('relay', ['pad-cable', 'pad-bulbs']);
  const rescue = makeWalk(['cabin', ...fuses, 'relay', fuel[0], 'relay', ...lights, fuel[1], 'pad']);
  return { data, image, p, proj, walks: { boat: best(0, 1), mine: best(2, 3), rescue } };
}

function bounds(views, kind, aspect) {
  const pts = views.flatMap(v => v.walks[kind].legs.flatMap(l => [v.p[l.a], ...l.points, v.p[l.b]]));
  const span = key => [Math.min(...pts.map(p => p[key])), Math.max(...pts.map(p => p[key]))];
  const [x0, x1] = span('x'), [z0, z1] = span('z');
  const h = Math.max(z1 - z0 + 96, (x1 - x0 + 100) / aspect);
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, h };
}

function map(v, kind, x, y, w, h, view, color, small = false) {
  const { proj, p, image } = v, { ids, legs } = v.walks[kind], s = h / view.h;
  const to = q => [x + w / 2 + (q.x - view.x) * s, y + h / 2 + (q.z - view.z) * s];
  crop(x, y, w, h); rect(x, y, w, h, '#aebaba');
  const u = s / proj.scale;
  const [ox, oy] = to(point(0, 0));
  g.drawImage(image, 0, 0, 948, 850, ox - proj.origin[0] * u, oy - proj.origin[1] * u, 948 * u, 850 * u);
  rect(x, y, w, h, '#f3e5b533');
  for (const halo of [true, false]) for (const leg of legs) {
    const trace = leg.points.map(to);
    const start = to(p[leg.a]), end = to(p[leg.b]);
    const stroke = (path, off) => line(path, halo ? '#fff5dbed' : color, halo ? 8.6 : 4.7, off ? [3, 7] : []);
    if (!trace.length) { stroke([start, end], true); continue; }
    stroke([start, trace[0]], true); stroke(trace, false); stroke([trace.at(-1), end], true);
  }
  const ends = [];
  ids.forEach((id, i) => {
    const [sx, sy] = to(p[id]);
    let dx = sx, dy = sy;
    const r = small ? 13 : 16;
    for (let k = 0; k < 18 && ends.some(([a, b]) => Math.hypot(a - dx, b - dy) < 2 * r + 1); k++) {
      const d = (2 * r + 6) * (1 + Math.floor(k / 8));
      dx = sx + Math.cos(k * Math.PI / 4) * d; dy = sy + Math.sin(k * Math.PI / 4) * d;
    }
    if (sx !== dx || sy !== dy) line([[sx, sy], [dx, dy]], color, 3);
    ends.push([dx, dy]); number(dx, dy, i + 1, id === 'cabin' ? ink : color, r);
  });
  const scale = s > 1.3 ? 50 : 100;
  rect(x + 13, y + h - 46, scale * s + 26, 34, '#fbf3d9db');
  const ax = x + 26, ay = y + h - 21;
  line([[ax, ay - 4], [ax, ay], [ax + scale * s, ay], [ax + scale * s, ay - 4]], ink, 2);
  label(scale + ' m', ax + scale * s / 2, ay - 7, 13, ink, 600, 'Segoe UI', 'center');
  const nx = x + w - 35, ny = y + 42;
  circle(nx, ny, 22, '#fbf3d9dc');
  line([[nx, ny], [nx, ny - 14], [nx - 5, ny - 6], [nx, ny - 14], [nx + 5, ny - 6]], ink, 1.8);
  label('N', nx, ny + 15, 14, ink, 700, 'Georgia', 'center');
  g.restore();
}

function comparison(before, after, key) {
  const paired = [before, after], w = 668, h = 620;
  canvas(1432, 950);
  const a = before.walks[key], b = after.walks[key];
  const view = bounds(paired, key, w / h);
  head(after.data, key === 'boat' ? 'The walk to the boat' : 'The way through the mine',
    fmt(a.metres - b.metres) + ' shorter   /   ' + Math.round(100 * (1 - b.metres / a.metres)) + '% less walking on this plan');
  paired.forEach((v, i) => {
    const x = 38 + i * (w + 20), color = i ? colors[key] : colors.first, walk = v.walks[key];
    label(i ? 'REVISED ROUTE' : 'FIRST DRAFT', x, 158, 17, i ? sage : warm, 700);
    label(fmt(walk.metres), x + w, 159, 29, paper, 600, 'Consolas', 'right');
    map(v, key, x, 180, w, h, view, color);
    walk.ids.forEach((id, j) => {
      const l = x + 14 + (w / walk.ids.length) * j;
      number(l, 840, j + 1, id === 'cabin' ? faded : color, 12);
      label(names[id], l + 21, 846, 17, paper, 600);
      const site = siteTitle(v.data.items[id]?.poiId);
      label(site || (id === 'cabin' ? 'Porch' : id === 'boat' ? 'North strand' : id === 'pump' ? 'Pump house' : 'Mine'), l + 21, 869, 15, gray);
    });
  });
  rect(38, 891, c.width - 76, 1, faded);
  label('Both maps use the same scale. Solid lines follow trails. Dots show unmarked approaches.', 38, 925, 17, gray);
  label('Route estimate   /   from the cabin porch', c.width - 38, 925, 16, sage, 600, undefined, 'right');
  save(key + '-comparison');
}

function site(v, id, x, y, w, h) {
  const { data: a } = v, zone = a.zones[id], r = zone.radius, s = h / (r * 2);
  const pos = (px, pz) => [x + w / 2 + (px - zone.cx) * s, y + h / 2 + (pz - zone.cz) * s];
  const xy = p => pos(p.x, p.z);
  crop(x, y, w, h); rect(x, y, w, h, '#dfd7ba');
  const strip = pts => pts.map(([px, pz]) => pos(px, pz));
  if (id === 'boat') {
    const coast = strip(a.shore);
    g.beginPath(); g.moveTo(x, y);
    for (const [px, py] of coast) g.lineTo(px, py);
    g.lineTo(x + w, y); g.closePath(); g.fillStyle = '#98b9bb'; g.fill();
    line(coast, '#466c6a', 1.5);
    for (const d of [1, 2, 3]) line(coast.map(([u, j]) => [u, j - d * .8 * s]), '#60888c', 1);
  }
  for (let d = -r * 2; d < r * 2; d += 2) {
    const [u, j] = pos(zone.cx + d, zone.cz + d);
    rect(x, j, w, 1, '#62593918'); rect(u, y, 1, h, '#62593918');
  }
  for (const trail of [a.road, a.main, ...a.trails]) {
    if (!trail.some(([u, j]) => Math.abs(u - zone.cx) < r * 2 && Math.abs(j - zone.cz) < r * 2)) continue;
    const pts = strip(trail);
    line(pts, '#fff0c8b3', (trail === a.road ? 5 : 1.43) * s);
    line(pts, '#a48155', 1.35, [4, 5]);
  }
  const floor = q => /floor|apron|landing pad|step/.test(q.tag);
  for (const q of zone.colliders.slice().sort((u, j) => Number(floor(j)) - Number(floor(u)))) {
    if (q.minY > zone.base + 2.15) continue;
    const col = q.owner === 'station' ? '#245451' : floor(q) ? '#c39d70' : /wall|timber|post|rail/.test(q.tag) ? '#303e35' : '#806047';
    if (q.kind === 'box') {
      g.save(); g.translate(...xy(q)); g.rotate(-q.yaw);
      const rx = q.halfX * s, rz = q.halfZ * s;
      rect(-rx, -rz, 2 * rx, 2 * rz, col);
      g.lineWidth = 1; g.strokeStyle = '#46392e'; g.strokeRect(-rx, -rz, 2 * rx, 2 * rz);
      if (q.tag === 'landing pad') {
        circle(0, 0, rx * .8, '#b49269', paper, 2.5);
        label('H', 0, .34 * rx, .98 * rx, paper, 700, 'Segoe UI', 'center');
      }
      if (q.tag === 'bed') rect(rx * .43, -.86 * rz, .48 * rx, 1.72 * rz, paper);
      if (q.tag === 'launch') {
        rect(-.84 * rx, -.78 * rz, rx * 1.68, 1.53 * rz, '#8a8c77');
        for (const z of [-.57, -.17, .56]) rect(-rx * .94, z * rz, rx * 1.88, s * .23, '#77543a');
      }
      g.restore();
    } else {
      const a = pos(q.ax, q.az), b = pos(q.bx, q.bz), t = Math.max(1.7, q.radius * s);
      line([a, b], col, t * 2); circle(...a, t, col); circle(...b, t, col);
    }
  }
  for (const p of zone.valid ?? []) circle(...xy(p), 2.85, '#0f6a58', paper, .8);
  for (const [k, p] of Object.entries(zone.marks)) {
    const [u, j] = xy(p);
    const brief = !zone.valid;
    circle(u, j, brief ? 5.3 : 7, '#c24a1f', paper, 1.8);
    if (!brief) continue;
    if (k === 'wake') {
      line([[u, j], [u, y + 37]], ink, 1.25);
      rect(u - 32, y + 15, 64, 23, paper);
      label('Start', u, y + 31, 15, ink, 600, undefined, 'center'); continue;
    }
    const right = ['torch', 'board', 'crate'].includes(k);
    const tx = right ? x + w - 24 : x + 24, ty = j + (k === 'pack' ? -10 : 0);
    const pad = (right ? -1 : 1) * (names[k].length * 9 + 12);
    line([[u, j], [u + (right ? 13 : -13), ty], [tx + pad, ty]], ink, 1.35);
    rect((right ? tx + pad : tx) - 5, ty - 12, Math.abs(pad) + 10, 23, paper);
    label(names[k], tx, ty + 5, 15, ink, 600, undefined, right ? 'right' : 'left');
  }
  const m = s < 10 ? 5 : 2;
  const ax = x + 15, ay = y + h - 17;
  rect(ax - 6, ay - 15, s * m + 47, 24, '#fbf3d9db');
  line([[ax, ay - 5], [ax, ay], [ax + s * m, ay], [ax + s * m, ay - 5]], ink, 2);
  label(m + ' m', ax + s * m + 8, ay + 2, 13, ink, 700);
  g.restore();
}

function plans(v) {
  canvas(1494, 1330);
  head(v.data, 'On the ground', 'North up    /    Overhead plans from terrain and collision data');
  const caps = { cabin: 'First steps', cord: 'Starter cord', patch: 'Hull patch', boat: 'Stern', belt: 'Pump belt', pump: 'Pump drive',
    wheel: 'Valve wheel', gate: 'Floodgate', pad: 'Landing pad' };
  const desc = { cabin: 'Cabin', boat: 'North strand', pump: 'Pump house', gate: 'Mine', pad: 'Service paths' };
  ['cabin', 'cord', 'patch', 'boat', 'belt', 'pump', 'wheel', 'gate', 'pad'].forEach((id, i) => {
    const x = 38 + (i % 3) * 480, y = 172 + Math.floor(i / 3) * 366;
    const area = desc[id] ?? siteTitle(v.data.items[id]?.poiId);
    label(caps[id], x, y - 16, 23, paper, 600);
    label(area, x + 459, y - 16, 18, sage, 400, undefined, 'right');
    site(v, id, x, y, 458, 305);
  });
  rect(38, 1241, c.width - 76, 1, faded);
  circle(45, 1272, 6, '#c24a1f', paper, 1.8);
  label('Interaction point', 60, 1278, 17);
  circle(255, 1272, 4.5, '#0f6a58', paper, 1);
  label('Clear sample with the prompt in reach', 270, 1278, 17);
  label('Static check   /   Trees, moving doors and the Listener are excluded.', c.width - 38, 1278, 17, sage, 400, undefined, 'right');
  label('The plans show collision shapes and sampled ground heights. Route walks and visibility in the 3D scene still need a live check.', 38, 1308, 16, gray);
  save('sites');
}

const latest = await parse(tag);
if (latest.data.zones) plans(latest);
const digest = v => {
  const { proj: { scale, origin } } = v;
  const pt = q => [origin[0] + q.x * scale, origin[1] + q.z * scale].map(x => Math.round(x * 10) / 10);
  const about = { cabin: 'Porch', pump: 'Pump house', gate: 'Mine', boat: 'North strand', pad: 'Junction box', relay: 'Relay hut' };
  const routes = {};
  for (const [k, t] of Object.entries(v.walks)) {
    const stops = t.ids.map((id, i) => ({
      id, label: id === 'relay' && i === 4 ? 'Fuse box' : names[id], at: pt(v.p[id]),
      area: siteTitle(v.data.items[id]?.poiId) || about[id], metres: t.legs[i - 1]?.metres ?? 0,
    }));
    routes[k] = { metres: t.metres, stops, lines: t.legs.map(l => l.points.map(pt)) };
  }
  return routes;
};
const survey = { seed, name: latest.data.island, tag, early, current: digest(latest) };
if (early) {
  const first = await parse(early);
  survey.before = digest(first);
  comparison(first, latest, 'boat');
  comparison(first, latest, 'mine');
}
writeFileSync(file(tag, '-chart.json'), JSON.stringify(survey));
for (const [k, walk] of Object.entries(latest.walks)) console.log(k, walk.metres, walk.ids.join(' > '));
