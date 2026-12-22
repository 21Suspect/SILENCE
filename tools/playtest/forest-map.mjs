// Top-down PNGs of the forest the world generates, to judge it without the GPU (docs/forest.md).
//   node --experimental-strip-types --no-warnings tools/playtest/forest-map.mjs [--seed 7741] [--at x,z]... [--size 200]
//        [--no-island] [--out work/map]
// forest-island-<seed>.png: left, the stands in their colours over a hillshade, with water, road, trails and the gaps (white
// rings); right, the site: wet ground blue, ridges and knolls orange, hollows purple, wind-exposed ground pale.
// forest-square-<seed>-<x>_<z>.png: every tree as its crown disc (spruce dark green, pine blue-green, birch yellow-green,
// oak olive; giants ringed black, suppressed smaller and paler), young growth as small discs, logs as brown lines, stumps,
// snags as white crosses, boulders grey, over the floor's colours (floorAt), paths and water. Prints counts.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const args = process.argv.slice(2), values = name => args.flatMap((a, i) => a === `--${name}` ? [args[i + 1]] : []);
const seed = +(values('seed')[0] ?? process.env.WORLD_SEED ?? 7741), size = +(values('size')[0] ?? 200);
const outDir = path.resolve(values('out')[0] ?? 'work/map');
globalThis.location = { search: `?world-v2&seed=${seed}` };
await import('../../tests/helpers/register-ts-hooks.mjs');
const W = await import('../../game/sim/world/world.ts');
const L = await import('../../game/sim/world/world-layout.ts');
const P = await import('../../game/sim/world/placement.ts');
const S = await import('../../game/sim/world/stands.ts');
const { siteAt } = await import('../../game/sim/world/site.ts');
const C = await import('../../game/sim/world/coastal-geography.ts');

// ---- a plain PNG (RGB, 8 bit) ----
const crcTable = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = buf => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); out.write(type, 4); data.copy(out, 8); out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length); return out; };
function writePng(file, w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]));
  console.log('wrote', file);
}
/** A canvas over a square of the world, north (+z) up. */
function canvas(w, h) {
  const img = new Uint8Array(w * h * 3);
  const put = (px, py, c, a = 1) => {
    if (px < 0 || py < 0 || px >= w || py >= h) return;
    const i = (py * w + px) * 3;
    for (let k = 0; k < 3; k++) img[i + k] = Math.round(img[i + k] * (1 - a) + c[k] * a);
  };
  const disc = (cx, cy, r, c, a = 1) => {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= r) put(x, y, c, a);
    }
  };
  const ring = (cx, cy, r, c, t = 1, a = 1) => {
    for (let y = Math.floor(cy - r - t); y <= Math.ceil(cy + r + t); y++) for (let x = Math.floor(cx - r - t); x <= Math.ceil(cx + r + t); x++)
      if (Math.abs(Math.hypot(x - cx, y - cy) - r) <= t / 2) put(x, y, c, a);
  };
  const line = (ax, ay, bx, by, r, c, a = 1) => {
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) / Math.max(.6, r * .6)) + 1;
    for (let i = 0; i <= n; i++) disc(ax + (bx - ax) * i / n, ay + (by - ay) * i / n, r, c, a);
  };
  return { img, w, h, put, disc, ring, line };
}
const STAND_COLOUR = { pine: [196, 140, 70], spruce: [38, 84, 58], wet: [66, 130, 156], oak: [156, 164, 52], young: [150, 204, 110], heath: [156, 108, 146] };
const mixColour = weights => S.STAND_KINDS.reduce((c, k) => c.map((v, i) => v + STAND_COLOUR[k][i] * weights[k]), [0, 0, 0]);

function island() {
  const R = 600, M = 1, N = 2 * R / M, c = canvas(N * 2 + 8, N);
  const counts = Object.fromEntries(S.STAND_KINDS.map(k => [k, 0]));
  let land = 0;
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const x = -R + (px + .5) * M, z = R - (py + .5) * M;
    const sea = C.coastDistance(x, z) < 0, lake = C.lakeOutline(x, z) < 0, river = Math.abs(x - W.riverX(z)) < 3.3 && W.riverPresence(z) > .5;
    if (sea || lake || river || Math.hypot(x, z) > W.WORLD_RADIUS) {
      const water = sea ? [28, 48, 78] : lake || river ? [48, 90, 140] : [20, 20, 20];
      c.put(px, py, water); c.put(px + N + 8, py, water); continue;
    }
    const s = S.standAt(x, z), site = siteAt(x, z);
    const lit = Math.max(.6, Math.min(1.35, 1 + (landLit(x, z)) * .5));
    let colour = mixColour(s).map(v => Math.min(255, v * lit));
    const coast = C.coastDistance(x, z);
    if (coast < C.beachWidth(x, z)) colour = [200, 186, 146];
    else { land++; counts[s.kind]++; }
    c.put(px, py, colour);
    // The site: wet blue, ridges orange, hollows purple, wind pale.
    let base = [112, 112, 104].map(v => v * lit);
    const tint = (to, a) => { base = base.map((v, i) => v * (1 - a) + to[i] * a); };
    tint([238, 232, 214], site.exposed * .55);
    tint([224, 130, 40], Math.max(0, site.height) * .75);
    tint([120, 60, 140], Math.max(0, -site.height) * .5);
    tint([30, 110, 210], site.wet);
    tint([70, 40, 20], (1 - site.soil) * .35);
    c.put(px + N + 8, py, base.map(v => Math.min(255, v)));
  }
  const X = x => (x + R) / M, Y = z => (R - z) / M;
  const draw = (pts, colour, r, off) => { for (let i = 1; i < pts.length; i++) c.line(X(pts[i - 1][0]) + off, Y(pts[i - 1][1]), X(pts[i][0]) + off, Y(pts[i][1]), r, colour); };
  for (const off of [0, N + 8]) {
    draw(L.roadLine(3), [20, 20, 20], 2.4, off);
    for (const t of L.TRAIL_LINES) draw(t, [240, 222, 170], .9, off);
    const main = []; for (let z = L.MAIN_TRAIL_BOUNDS.south; z <= L.MAIN_TRAIL_BOUNDS.north; z += 3) main.push([W.pathX(z), z]);
    draw(main, [255, 190, 90], 1.2, off);
    for (const p of L.POI_PLACEMENTS) if (p.pad || p.footprint) c.ring(X(p.x) + off, Y(p.z), 5, [255, 255, 255], 2);
  }
  for (const g of S.gapsIn(-R, -R, R, R)) if (Math.hypot(g.x, g.z) < R - 40 && C.coastDistance(g.x, g.z) > 25 && C.lakeOutline(g.x, g.z) > 3) c.ring(X(g.x), Y(g.z), g.r / M, [240, 240, 240], 1, .8);
  writePng(path.join(outDir, `forest-island-${seed}.png`), c.w, c.h, c.img);
  console.log('stand share of land', Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, +(v / land).toFixed(3)])));
}
const litCache = new Map();
function landLit(x, z) {
  const i = Math.round(x / 6), j = Math.round(z / 6), k = i * 10000 + j;
  let v = litCache.get(k);
  if (v === undefined) {
    const h = (a, b) => W.rawHeight(a * 6, b * 6);
    const dx = (h(i + 1, j) - h(i - 1, j)) / 12, dz = (h(i, j + 1) - h(i, j - 1)) / 12;
    litCache.set(k, v = Math.max(-1, Math.min(1, (dx + dz) * 1.4 / (1 + Math.hypot(dx, dz)))));
  }
  return v;
}

const SPECIES = [[58, 118, 104], [24, 82, 44], [146, 178, 62], [122, 128, 40]];
function square(cx, cz) {
  const P_M = 1000 / size, n = 1000, c = canvas(n, n), x0 = cx - size / 2, z1 = cz + size / 2;
  const X = x => (x - x0) * P_M, Y = z => (z1 - z) * P_M;
  for (let py = 0; py < n; py += 2) for (let px = 0; px < n; px += 2) {
    const x = x0 + (px + 1) / P_M, z = z1 - (py + 1) / P_M, f = S.floorAt(x, z), e = W.vegetationExclusion(x, z);
    let col = [150, 160, 112];                                   // grass and bare soil
    const tint = (to, a) => { col = col.map((v, i) => v * (1 - a) + to[i] * a); };
    tint([124, 164, 92], f.moss * .8); tint([168, 118, 76], f.needles * .75); tint([190, 160, 80], f.leaves * .7); tint([150, 106, 140], f.heather * .8);
    tint([40, 40, 40], f.shade * .22);
    if (e > .42) tint([205, 196, 170], Math.min(1, (e - .42) * 3));
    if (W.riverSurfaceAt(x, z) !== undefined) col = [52, 100, 150];
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) c.put(px + a, py + b, col);
  }
  const layout = P.createNaturalLayout({ heightAt: W.heightAt, exclusion: W.vegetationExclusion, biomeAt: W.biomeAt, riverX: W.riverX, riverPresence: W.riverPresence, roadZ: W.roadZ, radius: W.WORLD_RADIUS });
  const cells = [];
  for (let i = Math.floor((x0 - 8) / 32); i <= Math.floor((x0 + size + 8) / 32); i++) for (let j = Math.floor((cz - size / 2 - 8) / 32); j <= Math.floor((z1 + 8) / 32); j++) cells.push(layout.cell(i, j));
  const inside = o => o.x >= x0 && o.x < x0 + size && o.z >= z1 - size && o.z < z1;
  const counts = { giants: 0, trees: 0, suppressed: 0, young: 0, snags: 0, logs: 0, stumps: 0, boulders: 0, kinds: [0, 0, 0, 0] };
  for (const cell of cells) {
    for (const d of cell.deadfall) {
      const dx = Math.sin(d.yaw) * d.size / 2, dz = Math.cos(d.yaw) * d.size / 2;
      c.line(X(d.x - dx), Y(d.z - dz), X(d.x + dx), Y(d.z + dz), Math.max(1.2, d.variant * P_M), [96, 58, 30]);
      if (inside(d)) counts.logs++;
    }
    for (const b of cell.sticks) { const dx = Math.sin(b.yaw) * b.size / 2, dz = Math.cos(b.yaw) * b.size / 2; c.line(X(b.x - dx), Y(b.z - dz), X(b.x + dx), Y(b.z + dz), .6, [90, 66, 46]); }
    for (const r of cell.rubble) { c.disc(X(r.x), Y(r.z), r.size * 1.1 * P_M, [132, 134, 132]); c.ring(X(r.x), Y(r.z), r.size * 1.1 * P_M, [60, 62, 62], 1); if (inside(r)) counts.boulders++; }
    for (const s of cell.stumps) { c.disc(X(s.x), Y(s.z), s.size * P_M, [150, 100, 56]); c.ring(X(s.x), Y(s.z), s.size * P_M, [60, 36, 18], 1.2); if (inside(s)) counts.stumps++; }
  }
  for (const cell of cells) for (const y of cell.young ?? []) {
    c.disc(X(y.x), Y(y.z), Math.max(1.4, (.25 + y.tall * .11) * P_M), SPECIES[y.kind >> 1].map(v => Math.min(255, v * 1.35)), .92);
    if (inside(y)) counts.young++;
  }
  // Crowns low to high: suppressed first, giants last.
  const trees = cells.flatMap(cell => cell.trees).sort((a, b) => a.height - b.height);
  for (const t of trees) {
    const sp = t.kind >> 1, crown = (sp === 0 ? 2.6 * t.width : sp === 1 ? 2.4 * t.width : sp === 2 ? 1.4 + 2.2 * t.width : 3.1 * t.width) * (t.height < .7 && sp < 2 ? .8 : 1);
    const low = !t.old && t.height < (sp < 2 ? .66 : .48);
    c.disc(X(t.x), Y(t.z), crown * P_M, SPECIES[sp].map(v => low ? Math.min(255, v * 1.25 + 24) : v), low ? .5 : .66);
    c.ring(X(t.x), Y(t.z), crown * P_M, t.old ? [0, 0, 0] : [16, 30, 16], t.old ? 3 : .9, t.old ? 1 : .55);
    c.disc(X(t.x), Y(t.z), Math.max(1.3, (.44 * t.width + .08) * P_M), [30, 18, 10]);
    if (inside(t)) { if (t.old) counts.giants++; else if (low) counts.suppressed++; else counts.trees++; counts.kinds[sp]++; }
  }
  for (const cell of cells) for (const s of cell.snags ?? []) {
    const r = Math.max(3, s.variant * 2.2 * P_M);
    c.line(X(s.x) - r, Y(s.z) - r, X(s.x) + r, Y(s.z) + r, 1, [245, 245, 240]); c.line(X(s.x) - r, Y(s.z) + r, X(s.x) + r, Y(s.z) - r, 1, [245, 245, 240]);
    if (inside(s)) counts.snags++;
  }
  for (const g of S.gapsIn(x0, z1 - size, x0 + size, z1)) c.ring(X(g.x), Y(g.z), g.r * P_M, [255, 255, 255], 1.6, .75);
  for (let m = 0; m < 20 * P_M; m++) for (let t = 0; t < 4; t++) c.put(12 + m, n - 16 + t, [0, 0, 0]);
  writePng(path.join(outDir, `forest-square-${seed}-${Math.round(cx)}_${Math.round(cz)}.png`), n, n, c.img);
  const mid = S.standAt(cx, cz);
  console.log(`square ${size} m at ${cx},${cz} (${mid.kind}, age ${mid.age.toFixed(2)})`, JSON.stringify(counts));
}

if (!args.includes('--no-island')) island();
for (const at of values('at')) square(...at.split(',').map(Number));
