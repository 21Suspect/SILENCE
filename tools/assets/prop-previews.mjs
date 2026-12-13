// Optional offline step after rebuilding a prop: node tools/assets/prop-previews.mjs [chapel ...]
// Only compact pictures and their source fingerprints go in git. Vite pairs
// them with the current GLB's meshes, materials and animation tracks.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = fileURLToPath(import.meta.url);
export const previewDir = 'assets/world-v2/previews';
export const manifest = 'game/data/prop-previews.json';
const align = n => (n + 3) & ~3;
const JSON_CHUNK = 0x4e4f534a, BIN_CHUNK = 0x004e4942;

export function readAtlas(name, source) {
  const size = source.readUInt32LE(12), start = 28 + size;
  if (source.toString('ascii', 0, 4) !== 'glTF' || source.readUInt32LE(4) !== 2 ||
      source.readUInt32LE(8) !== source.length || source.readUInt32LE(16) !== JSON_CHUNK ||
      source.readUInt32LE(start - 4) !== BIN_CHUNK || source.readUInt32LE(start - 8) + start !== source.length) {
    throw Error('Expected a binary glTF 2.0 model');
  }
  const doc = JSON.parse(source.toString('utf8', 20, start - 8));
  if (doc.buffers.length !== 1 || doc.buffers[0].uri || doc.images?.length !== 3) return;
  const wanted = new Set(['normal','albedo','orm'].map(slot => 'atlas_' + name + '_' + slot));
  if (!doc.images.every(i => i.mimeType === 'image/webp' && wanted.delete(i.name))) return;
  const views = doc.bufferViews.map(view => {
    const offset = start + (view.byteOffset ?? 0);
    if (view.buffer !== 0 || offset < start || offset + view.byteLength > source.length) throw Error('Invalid buffer view');
    return source.subarray(offset, offset + view.byteLength);
  });
  const images = doc.images.map(i => {
    const bytes = views[i.bufferView];
    const offset = bytes.byteOffset - source.byteOffset;
    return { name:i.name, view:i.bufferView, bytes, offset };
  });
  if (new Set(images.map(i => i.view)).size !== 3) return;
  return { doc, views, images };
}

// The authored sets are opaque VP8 WebP. Leave other formats and smaller
// sets on the ordinary loader, including the 1K maps bundled with 2K props.
function square(bytes, side) {
  return bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,16)==='WEBPVP8 ' &&
    bytes.readUInt32LE(4)+8===bytes.length && bytes.readUInt16LE(26)===side && bytes.readUInt16LE(28)===side;
}

export const largeAtlas = atlas => atlas?.images.every(({name,bytes}) => square(bytes,name.endsWith('_albedo') ? 4096 : 2048));
export const integrity = source => 'sha256-' + createHash('sha256').update(source).digest('base64');

export function previewUrl(name, sourceHash, pictures) {
  const hash = createHash('sha256').update(sourceHash);
  for (const bytes of pictures) {
    if (!square(bytes,1024)) throw Error('Expected a 1024 px WebP preview');
    hash.update(bytes);
  }
  return '/world/previews/' + name + '-' + hash.digest('hex').slice(0,16) + '.glb';
}

/** Change only the image views. A GLB can have more mesh views after the
 * images, so recalculate every offset and keep every view four-byte aligned. */
export function assemblePreview({doc, views, images}, pictures) {
  const originals = {};
  images.forEach(({name,view,offset,bytes},i) => {
    originals[name] = [offset,bytes.length];
    views[view] = pictures[i];
  });
  doc.asset.extras = { ...doc.asset.extras, silenceAtlas: originals };
  let size = 0;
  views.forEach((v,i) => {
    doc.bufferViews[i].byteOffset = size;
    doc.bufferViews[i].byteLength = v.length;
    size += align(v.length);
  });
  doc.buffers[0].byteLength = size;
  const json = Buffer.from(JSON.stringify(doc)), length = align(json.length), start = 28 + length;
  const out = Buffer.alloc(start + size);
  out.write('glTF'); out.writeUInt32LE(2,4); out.writeUInt32LE(out.length,8);
  out.writeUInt32LE(length,12); out.writeUInt32LE(JSON_CHUNK,16);
  json.copy(out,20); out.fill(32,20+json.length,20+length);
  out.writeUInt32LE(size,start-8); out.writeUInt32LE(BIN_CHUNK,start-4);
  views.forEach((v,i) => v.copy(out,start+doc.bufferViews[i].byteOffset));
  return out;
}

function encode({ name, bytes }) {
  // Match a mip reduction. Average albedo in linear light and leave the
  // normal and packed mask channels in their original numeric space.
  const color = name.endsWith('_albedo');
  const args = ['webp:-', ...(color ? ['-colorspace','RGB'] : []), '-filter','Box','-resize','1024x1024!',
    ...(color ? ['-colorspace','sRGB'] : []), '-strip','-quality', name.endsWith('_orm') ? '85' : '88',
    '-define','webp:method=5','webp:-'];
  const command = spawnSync('magick', args, {
    input:bytes, maxBuffer:4 * 1024 * 1024, windowsHide:true,
    env:{ ...process.env, MAGICK_THREAD_LIMIT:'1', MAGICK_OCL_DEVICE:'OFF', MAGICK_TEMPORARY_PATH:process.env.TMPDIR ?? process.env.TEMP },
  });
  if (command.error) throw command.error;
  if (command.status !== 0) throw Error(command.stderr.toString());
  return command.stdout;
}

async function generate(only) {
  const root = resolve(dirname(here),'../..'), assets = JSON.parse(await readFile(join(root,'game/data/world-assets.json'),'utf8'));
  const directory = join(root,previewDir), output = join(root,manifest);
  const old = await readFile(output,'utf8').then(JSON.parse,error => { if (error.code === 'ENOENT') return {}; throw error; });
  const records = only.length ? old : {};
  await mkdir(directory,{ recursive:true });
  let before = 0, after = 0;
  for (const name of only.length ? only : Object.keys(assets).sort()) {
    if (!/^[a-z0-9_]+$/.test(name) || assets[name]?.url !== '/world/'+name+'.glb') {
      if (only.length) throw Error('Unknown world prop: ' + name);
      continue;
    }
    const source = await readFile(join(root,'public',assets[name].url));
    const atlas = readAtlas(name,source);
    if (!largeAtlas(atlas)) { delete records[name]; continue; }
    const pictures = atlas.images.map(encode), hash = integrity(source);
    records[name] = { source:hash, url:previewUrl(name,hash,pictures) };
    for (const [i,image] of atlas.images.entries()) await writeFile(join(directory,image.name+'.webp'),pictures[i]);
    const preview = assemblePreview(atlas,pictures);
    before += source.length; after += preview.length;
    console.log(name, source.length, '->', preview.length);
  }
  await writeFile(output,JSON.stringify(records,null,2)+'\n');
  console.log('Selected GLB bytes', before, '->', after, '(' + (before-after) + ' saved)');
}

if (process.argv[1] && resolve(process.argv[1])===here) await generate(process.argv.slice(2));
