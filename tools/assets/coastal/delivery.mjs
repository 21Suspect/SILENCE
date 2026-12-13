import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { crc32, inflate, deflate } from 'node:zlib';

const fileName = 'textures/coastal-normal-rough.png';
const unpack = promisify(inflate), pack = promisify(deflate);
const tile = 1056, stride = tile * 4 + 1;
const signature = Buffer.from([137,80,78,71,13,10,26,10]);

function chunk(type, bytes) {
  const block = Buffer.alloc(12 + bytes.length);
  block.writeUInt32BE(bytes.length);
  block.write(type, 4, 'ascii');
  bytes.copy(block, 8);
  block.writeUInt32BE(crc32(block.subarray(4, -4)), block.length - 4);
  return block;
}

// Decode only the retired leaf panel, using PNG's five row predictors for RGBA8.
function decodeLeaves(rows) {
  const pitch = tile * 4, out = Buffer.alloc(pitch * tile);
  for (let y = 0; y < tile; y++) {
    const filter = rows[y * stride];
    if (filter > 4) return;
    for (let x = 0; x < pitch; x++) {
      const i = y * pitch + x, left = x >= 4 ? out[i-4] : 0, up = y ? out[i-pitch] : 0;
      const diagonal = y && x >= 4 ? out[i-pitch-4] : 0;
      const p = left + up - diagonal, a = Math.abs(p-left), b = Math.abs(p-up), c = Math.abs(p-diagonal);
      const paeth = a <= b && a <= c ? left : b <= c ? up : diagonal;
      const predictor = filter === 0 ? 0 : filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left+up)>>1 : paeth;
      out[i] = rows[y*stride+1+x] + predictor;
    }
  }
  return out;
}

// Keeping the original height matters. Removing one panel changes where the
// GPU samples the coarse mips (the 99-row mip would become 66, then 33 vs 49).
// Preserve the boundary texels and the contribution to mip 5 and below.
function reduceLeaves(rows, leaves) {
  const block = 32;
  let low = leaves;
  for (let side = tile; side > tile / block; side /= 2) {
    const next = Buffer.alloc(side * side), pitch = 4 * side;
    for (let y = 0; y < side; y += 2) for (let x = 0; x < side; x += 2) {
      for (let k = 0; k < 4; k++) {
        const i = y*pitch + 4*x + k;
        next[y*side+2*x+k] = (low[i] + low[i+4] + low[i+pitch] + low[i+pitch+4] + 2) >> 2;
      }
    }
    low = next;
  }
  for (let y = 0; y < tile; y++) {
    const start = y * stride;
    rows[start] = 0;
    if (y < block || y >= tile-block) leaves.copy(rows, start+1, y*tile*4, (y+1)*tile*4);
    else for (let x = 0; x < tile; x += block) {
      const i = 4 * (Math.floor(y / block) * (tile / block) + x / block);
      rows.fill(low.subarray(i,i+4),start+1+x*4,start+1+(x+block)*4);
    }
  }
}

/** The authored PNG is ordered leaves, snow, sand. The forest floor now uses
 * ground-layers.ts, so only snow and sand are sampled from this texture.
 * Keep their complete filtered rows, including the original 16 px gutters. */
export async function compactCoastalNormals(source) {
  if (!signature.equals(source.subarray(0, 8))) return source;
  const data = [];
  let header;
  for (let i = 8; i + 12 <= source.length;) {
    const n = source.readUInt32BE(i), type = source.toString('ascii', i + 4, i + 8);
    if (i + 12 + n > source.length || crc32(source.subarray(i+4,i+8+n)) !== source.readUInt32BE(i+8+n)) return source;
    const bytes = source.subarray(i+8,i+8+n);
    if (type === 'IHDR' && n === 13) header = Buffer.from(bytes);
    else if (type === 'IDAT') data.push(bytes);
    else if (type === 'IEND') break;
    else return source;
    i += n + 12;
  }
  if (!header || !data.length || header.readUInt32BE(0) !== tile || header.readUInt32BE(4) !== tile * 3 ||
      !header.subarray(8).equals(Buffer.from([8,6,0,0,0]))) return source;
  const height = tile * 3, rows = await unpack(Buffer.concat(data), { maxOutputLength: height * stride });
  // PNG filters None and Sub are independent of all earlier rows.
  if (rows.length !== height * stride || rows[tile * stride] > 1) return source;
  const leaves = decodeLeaves(rows);
  if (!leaves) return source;
  reduceLeaves(rows, leaves);
  const kept = await pack(rows, { level: 9 });
  return Buffer.concat([signature, chunk('IHDR', header), chunk('IDAT', kept), chunk('IEND', Buffer.alloc(0))]);
}

/** Vite copies public/ before writing the bundle. Override only its output
 * copy. Dev requests the same bytes explicitly so the source remains available
 * for comparisons. */
export function terrainTextures() {
  let path, cached, modified;
  const output = async () => {
    const { mtimeMs } = await stat(path);
    if (!cached || modified !== mtimeMs) {
      modified = mtimeMs;
      cached = readFile(path).then(compactCoastalNormals);
    }
    return cached;
  };
  return {
    name: 'silence-terrain-textures',
    configResolved(config) {
      if (config.publicDir) path = join(config.publicDir, fileName);
    },
    configureServer(server) {
      server.middlewares.use((request,response,next) => {
        if (!path || request.url !== '/' + fileName + '?terrain-packed') return next();
        void output().then(bytes => {
          response.setHeader('Content-Type', 'image/png');
          response.setHeader('Content-Length', bytes.length);
          response.end(bytes);
        }, next);
      });
    },
    async generateBundle() {
      if (path) this.emitFile({ type:'asset', fileName, source:await output() });
    },
  };
}
