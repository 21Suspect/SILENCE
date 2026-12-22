// The hiker's levels of detail: for each of his seven regions, coarser index lists over the same vertices (meshoptimizer, absolute error in
// metres, normals and UVs weighed in), so that skin, maps and outfit colours are the same at every distance. hiker-skin.ts draws the
// coarsest level whose error is under half a pixel. Run by maps.py after it has packed hiker.bin; running it again replaces the levels.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptSimplifier } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'), BIN = path.join(ROOT, 'public/world/hiker/hiker.bin'), META = path.join(ROOT, 'game/data/hiker.json');
/** Half a pixel at 1080 lines and 69 degrees at about 6, 16 and 47 m. */
const ERRORS = [.004, .01, .03];
/** What other pieces lie on, two or three millimetres off (the zip, the straps, the glasses): held this much closer, or it comes through them. */
const UNDER = new Set(['jacket', 'flap', 'face', 'hat', 'tube', 'pack', 'lid']), CLOSER = .3;
const meta = JSON.parse(fs.readFileSync(META, 'utf8')), n = meta.vertices;
if (n >= 65536) throw new Error('the levels are written as 16-bit indices');
const file = fs.readFileSync(BIN), own = meta.layout.index[0] + meta.layout.index[1] * 2, whole = file.buffer.slice(file.byteOffset, file.byteOffset + own);
const position = new Float32Array(whole, ...meta.layout.position), uv = new Float32Array(whole, ...meta.layout.uv), normal = new Int8Array(whole, ...meta.layout.normal), index = new Uint16Array(whole, ...meta.layout.index), kind = new Uint8Array(whole, ...meta.layout.kind);
await MeshoptSimplifier.ready;
MeshoptSimplifier.useExperimentalFeatures = true;
const extra = new Float32Array(n * 5);
for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) extra[i * 5 + k] = normal[i * 4 + k] / 127; extra[i * 5 + 3] = uv[i * 2]; extra[i * 5 + 4] = uv[i * 2 + 1]; }
const lists = [], levels = {}; let at = 0;
for (const [region, [start, count]] of Object.entries(meta.regions)) {
  const under = [], over = []; levels[region] = [];
  for (let i = start; i < start + count; i += 3) (UNDER.has(meta.kinds[kind[index[i]]]) ? under : over).push(index[i], index[i + 1], index[i + 2]);
  // A turn of the normal by 11 degrees counts as one error (as for the props), and so does a slip of the maps by a two-hundredth of the atlas.
  const thin = (from, error) => from.length ? MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(from), position, 3, extra, 5, [5 * error, 5 * error, 5 * error, 200 * error, 200 * error], null, 0, error, ['ErrorAbsolute', 'Prune'])[0] : [];
  for (const error of ERRORS) {
    const to = [...thin(under, error * CLOSER), ...thin(over, error)];
    lists.push(Uint16Array.from(to)); levels[region].push([at, to.length]); at += to.length;
  }
}
const coarse = new Uint16Array(at); let put = 0; for (const l of lists) { coarse.set(l, put); put += l.length; }
const pad = Buffer.alloc((4 - own % 4) % 4);
fs.writeFileSync(BIN, Buffer.concat([Buffer.from(whole), pad, Buffer.from(coarse.buffer)]));
meta.layout.coarse = [own + pad.length, at]; meta.levels = { errors: ERRORS, regions: levels };
fs.writeFileSync(META, JSON.stringify(meta));
const sum = k => Object.values(levels).reduce((a, l) => a + l[k][1] / 3, 0);
console.log('hiker levels', index.length / 3, '->', ERRORS.map((e, k) => `${sum(k)} (${e * 1000} mm)`).join(', '), 'triangles;', Math.round((own + pad.length + at * 2) / 1024), 'KB');
