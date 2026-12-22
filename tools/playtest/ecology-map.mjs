// A top-down map of the forest-floor plants game/sim/world/ecology.ts grows over a square of the world, to judge their
// distribution without the GPU. Ground: what it is made of (stands.ts floorAt: needles brown, moss green, leaves tan, heather
// mauve), brighter where the light reaches it; paths pale; trunks black, rocks grey, stumps and logs brown; each plant a disc
// of its footprint: bilberry mid green, heather mauve-olive, bracken yellow-green (rust where turned), sedge blue-green,
// bramble dark red-brown, lichen near white, fern bright green, grass straw-green; under them the low layer by kind. Prints counts per plant, the covered share
// and the time per cell.
//   node --experimental-strip-types --no-warnings tools/playtest/ecology-map.mjs [--seed 7741] [--at x,z]... [--size 80] [--out work/map]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const args = process.argv.slice(2), values = name => args.flatMap((a, i) => a === `--${name}` ? [args[i + 1]] : []);
const seed = +(values('seed')[0] ?? 7741), size = +(values('size')[0] ?? 80), outDir = path.resolve(values('out')[0] ?? 'work/map');
globalThis.location = { search: `?world-v2&seed=${seed}` };
await import('../../tests/helpers/register-ts-hooks.mjs');
const W = await import('../../game/sim/world/world.ts');
const P = await import('../../game/sim/world/placement.ts');
const S = await import('../../game/sim/world/stands.ts');
const E = await import('../../game/sim/world/ecology.ts');
const geography = { heightAt: W.heightAt, exclusion: W.vegetationExclusion, biomeAt: W.biomeAt, riverX: W.riverX, riverPresence: W.riverPresence, roadZ: W.roadZ, radius: W.WORLD_RADIUS };
const layout = P.naturalLayout(geography);
const eco = E.createEcology({ heightAt: W.heightAt, exclusion: W.vegetationExclusion, layoutCell: (x, z) => layout.cell(x, z), radius: W.WORLD_RADIUS });

const crcTable = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = buf => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); out.write(type, 4); data.copy(out, 8); out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length); return out; };
function writePng(file, w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]));
}

export const LOOK = { bilberry: [78, 128, 52], heather: [132, 106, 88], bracken: [150, 176, 60], sedge: [70, 140, 110], bramble: [112, 70, 58], lichen: [206, 210, 190], fern: [58, 172, 70], grass: [178, 168, 92], tuft: [160, 150, 100], marram: [200, 184, 120] };
// The low layer's kinds (ecology.ts HERBS and WISPS), drawn under the rest.
const LOW = { sprig: [96, 132, 58], sprigb: [106, 140, 62], lingon: [60, 96, 52], heath: [134, 106, 88], crowberry: [58, 86, 50], sorrel: [146, 190, 84], seedling: [112, 174, 62], daisy: [238, 238, 228], hawkweed: [232, 196, 52], blades: [172, 172, 92], bladesb: [160, 160, 88], frond: [70, 160, 60] };
const FOOT = { bilberry: .3, heather: .36, bracken: .42, sedge: .4, bramble: .8, lichen: .13, fern: .42, grass: .2, tuft: .14, marram: .35, herb: .34, wisp: .3 };
const at = values('at').length ? values('at').map(v => v.split(',').map(Number)) : [[0, -50]];
for (const [cx, cz] of at) {
  const PX = Math.min(16, Math.round(960 / size)), N = Math.round(size * PX), x0 = cx - size / 2, z1 = cz + size / 2;
  const img = new Uint8Array(N * N * 3);
  const put = (px, py, c) => { if (px >= 0 && py >= 0 && px < N && py < N) img.set(c, (py * N + px) * 3); };
  const dot = (x, z, rad, rgb) => { const px = (x - x0) * PX, py = (z1 - z) * PX, rp = Math.max(1, rad * PX); for (let j = -Math.ceil(rp); j <= rp; j++) for (let i = -Math.ceil(rp); i <= rp; i++) if (i * i + j * j <= rp * rp) put(Math.round(px + i), Math.round(py + j), rgb); };
  // Ground every 0.4 m.
  const STEP = .4;
  for (let z = z1 - size; z < z1; z += STEP) for (let x = x0; x < x0 + size; x += STEP) {
    const f = S.floorAt(x, z), e = W.vegetationExclusion(x, z), light = eco.light(x, z);
    const bare = Math.max(0, 1 - f.needles - f.leaves - f.moss - f.heather), sum = f.needles + f.leaves + f.moss + f.heather + bare;
    const mix = [0, 1, 2].map(k => ([120, 88, 50][k] * f.needles + [150, 112, 60][k] * f.leaves + [70, 92, 40][k] * f.moss + [116, 92, 80][k] * f.heather + [110, 90, 60][k] * bare) / sum);
    const c = mix.map((v, k) => Math.min(255, v * (.55 + .55 * light) * (1 - e) + [206, 190, 160][k] * e));
    for (let j = 0; j < Math.ceil(STEP * PX); j++) for (let i = 0; i < Math.ceil(STEP * PX); i++) put(Math.round((x - x0) * PX) + i, Math.round((z1 - z - STEP) * PX) + j, c);
  }
  const counts = {};
  const covered = new Set();
  const t0 = performance.now(); let cells = 0;
  for (let gz = Math.floor((z1 - size) / 6.4); gz <= Math.floor(z1 / 6.4); gz++) for (let gx = Math.floor(x0 / 6.4); gx <= Math.floor((x0 + size) / 6.4); gx++) {
    cells++;
    const grown = eco.grow(gx, gz);
    const low = p => p.flora === 'herb' || p.flora === 'wisp';
    for (const p of [...grown.filter(low), ...grown.filter(p => !low(p))]) {
      const name = p.flora === 'herb' ? E.HERBS[p.variant] : p.flora === 'wisp' ? E.WISPS[p.variant] : p.flora;
      counts[name] = (counts[name] ?? 0) + 1;
      const r = FOOT[p.flora] * p.size;
      dot(p.x, p.z, r * .8, p.flora === 'bracken' && p.turn ? [176, 122, 62] : (low(p) ? LOW[name] : LOOK[p.flora]).map(v => v * p.tint));
      for (let a = -r; a <= r; a += .2) for (let b = -r; b <= r; b += .2) if (a * a + b * b <= r * r) { const x = p.x + a, z = p.z + b; if (x >= x0 && x < x0 + size && z >= z1 - size && z < z1) covered.add(`${Math.floor(x * 5)},${Math.floor(z * 5)}`); }
    }
  }
  const ms = (performance.now() - t0) / cells;
  for (let lx = Math.floor((x0 - 32) / 32); lx <= Math.floor((x0 + size) / 32); lx++) for (let lz = Math.floor((z1 - size - 32) / 32); lz <= Math.floor(z1 / 32); lz++) {
    const c = layout.cell(lx, lz);
    for (const t of c.trees) dot(t.x, t.z, .45 * t.width + .05, [18, 14, 10]);
    for (const r of c.rubble) dot(r.x, r.z, r.size, [150, 150, 150]);
    for (const s of c.stumps) dot(s.x, s.z, s.size, [112, 74, 44]);
    for (const d of c.deadfall) for (let s = -.5; s <= .5; s += .05) dot(d.x + Math.sin(d.yaw) * d.size * s, d.z + Math.cos(d.yaw) * d.size * s, d.variant, [110, 70, 40]);
  }
  const file = path.join(outDir, `floor-${seed}-${cx}_${cz}.png`);
  writePng(file, N, N, img);
  const s = S.standAt(cx, cz);
  console.log(JSON.stringify({ file, stand: s.kind, weights: Object.fromEntries(S.STAND_KINDS.map(k => [k, +s[k].toFixed(2)])), covered: +(covered.size / (size * size * 25)).toFixed(2), perHectare: Object.fromEntries(Object.entries(counts).filter(([, n]) => n).map(([k, n]) => [k, Math.round(n / (size * size) * 1e4)])), msPerCell: +ms.toFixed(2) }));
}
