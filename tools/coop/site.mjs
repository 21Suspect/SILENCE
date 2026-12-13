import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.hdr': 'application/octet-stream', '.bin': 'application/octet-stream',
};

const textAsset = /\.(?:html|css|js|json|gltf|svg)$/;
export const compressible = file => file.size > 2048 && (textAsset.test(file.ext) || /\.(?:glb|bin)$/.test(file.ext));
const acceptsGzip = header => (header ?? '').split(',').some(coding => {
  const [name,quality] = coding.trim().toLowerCase().split(/\s*;\s*q\s*=\s*/);
  return name === 'gzip' && (quality === undefined || Number(quality)>0);
});

// Enumerate the build once. A request can select an existing entry but never supply a disk path.
export async function inspectBuild(directory) {
  const files = new Map();
  async function index(dir, prefix) {
    const entries = await readdir(dir, { withFileTypes: true });
    const sidecars = new Set(entries.filter(e=>e.isFile() && e.name.endsWith('.gz')).map(e=>e.name));
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
      const path = join(dir, entry.name), url = prefix + '/' + entry.name;
      if (entry.isDirectory()) { await index(path, url); continue; }
      const ext = extname(path).toLowerCase();
      if (!entry.isFile() || !mime[ext]) continue;
      const { size, mtimeMs } = await stat(path);
      const file = { path, ext, size, etag: 'W/"' + size + '-' + Math.floor(mtimeMs) + '"' };
      if (sidecars.has(entry.name+'.gz') && compressible(file)) {
        const compressed = await stat(path+'.gz');
        if (compressed.mtimeMs>=mtimeMs && compressed.size<size) file.gzip = {path:path+'.gz',size:compressed.size};
      }
      files.set(url,file);
    }
  }
  await index(directory, '').catch(error=>{
    if (error.code==='ENOENT') throw new Error('Build the site first with npm run build.');
    throw error;
  });
  if (!files.has('/index.html')) throw new Error('Build the site first with npm run build.');
  return files;
}

// The relay-only command omits the directory entirely. Restart the site after replacing dist.
export async function makeHandler(directory) {
  const files = directory ? await inspectBuild(directory) : new Map();
  if (directory) files.set('/', files.get('/index.html'));
  return async function handle(request, response) {
    const reply = (code, text) => { response.writeHead(code, { 'Content-Type': 'text/plain' }); response.end(text); };
    if (request.method !== 'GET' && request.method !== 'HEAD') return reply(405, 'Method not allowed');
    let url;
    try { url = decodeURIComponent(request.url.split('?', 1)[0]); } catch { return reply(400, 'Bad URL'); }
    if (url === '/health') return reply(200, 'ok');
    const file = files.get(url);
    if (!file) return reply(404, 'Not found');
    const immutable = /^\/assets\/[^/]+-[\w-]{8,}\.js$/.test(url);
    response.setHeader('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
    response.setHeader('ETag', file.etag);
    response.setHeader('Vary', 'Accept-Encoding');
    if (request.headers['if-none-match'] === file.etag) { response.writeHead(304); return response.end(); }
    // Large meshes are only compressed offline, so connecting hikers never pay
    // for several concurrent deflate passes while the host is simulating the game.
    const gzip = compressible(file) && acceptsGzip(request.headers['accept-encoding']);
    const sidecar = gzip && file.gzip;
    const streamGzip = gzip && !sidecar && textAsset.test(file.ext);
    response.setHeader('Content-Type', mime[file.ext]);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (sidecar || streamGzip) response.setHeader('Content-Encoding', 'gzip');
    if (!streamGzip) response.setHeader('Content-Length', sidecar ? sidecar.size : file.size);
    if (request.method === 'HEAD') return response.end();
    try {
      const fileStream = createReadStream(sidecar ? sidecar.path : file.path);
      if (streamGzip) await pipeline(fileStream, createGzip({ level: 4 }), response);
      else await pipeline(fileStream, response);
    } catch { response.destroy(); }
  };
}
