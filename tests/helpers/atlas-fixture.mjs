// A stand-in for a prop with its own large bake. No shipped prop has one since the buildings moved to tiled materials, but the preview
// path stays for the next one, so its tests make theirs: a GLB, three preview files and a record, laid out like the repo in a temporary
// directory. That path only reads headers and copies bytes, so the pictures are real WebP headers in front of dummy payloads.
import { after } from 'node:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { integrity, manifest, previewDir, previewUrl } from '../../tools/assets/prop-previews.mjs';

const align = n => (n + 3) & ~3;

/** An opaque VP8 WebP saying side x side. `fill` tells one picture's bytes from another's, so a mixed-up span cannot pass. */
function webp(side, length, fill) {
  const bytes = Buffer.alloc(length, fill);
  bytes.write('RIFF'); bytes.writeUInt32LE(length-8,4); bytes.write('WEBPVP8 ',8); bytes.writeUInt32LE(length-20,16);
  bytes.set([0,0,0,0x9d,0x01,0x2a],20);
  bytes.writeUInt16LE(side,26); bytes.writeUInt16LE(side,28);
  return bytes;
}

/** Laid out as the Blender exporter laid out the baked buildings: the body's geometry, the three pictures, then the glass, so some
 * geometry lies after the images and has to move when they shrink. Written here, not with the code under test. */
function glb(name, pictures) {
  const views = [], accessors = [];
  const view = bytes => views.push(bytes) - 1;
  const accessor = (array, type, extra) => accessors.push({ bufferView:view(Buffer.from(array.buffer)), type,
    componentType:array instanceof Float32Array ? 5126 : 5123, count:array.length / { SCALAR:1, VEC2:2, VEC3:3 }[type], ...extra }) - 1;
  const position = () => accessor(new Float32Array([0,0,0, 1,0,0, 0,1,0]),'VEC3',{ min:[0,0,0], max:[1,1,0] });
  const normal = () => accessor(new Float32Array([0,0,1, 0,0,1, 0,0,1]),'VEC3');
  // Three 16-bit indices are six bytes, so the view that follows needs padding.
  const indices = () => accessor(new Uint16Array([0,1,2]),'SCALAR');
  const body = { attributes:{ POSITION:position(), NORMAL:normal(), TEXCOORD_0:accessor(new Float32Array([0,0, 1,0, 0,1]),'VEC2') },
    indices:indices(), material:0 };
  const images = ['normal','albedo','orm'].map((slot,i) =>
    ({ bufferView:view(pictures[i]), mimeType:'image/webp', name:'atlas_'+name+'_'+slot }));
  const glass = { attributes:{ POSITION:position(), NORMAL:normal() }, indices:indices(), material:1 };
  let size = 0;
  const bufferViews = views.map(v => {
    const entry = { buffer:0, byteOffset:size, byteLength:v.length };
    size += align(v.length);
    return entry;
  });
  const json = Buffer.from(JSON.stringify({
    asset:{ version:'2.0' }, extensionsUsed:['EXT_texture_webp'], extensionsRequired:['EXT_texture_webp'],
    scene:0, scenes:[{ nodes:[0,1,2] }],
    nodes:[{ name, mesh:0 }, { name:name+'_glass', mesh:1 }, { name:name+'_lamp', translation:[0,2,0] }],
    meshes:[{ name, primitives:[body] }, { name:name+'_glass', primitives:[glass] }],
    materials:[
      { name:name+' baked', normalTexture:{ index:0 }, pbrMetallicRoughness:{ baseColorTexture:{ index:1 }, metallicRoughnessTexture:{ index:2 } } },
      { name:name+' glass', alphaMode:'BLEND', pbrMetallicRoughness:{ baseColorFactor:[.36,.42,.39,.3], metallicFactor:0, roughnessFactor:.12 } },
    ],
    textures:images.map((_,source) => ({ sampler:0, extensions:{ EXT_texture_webp:{ source } } })),
    samplers:[{ magFilter:9729, minFilter:9987 }],
    images, accessors, bufferViews, buffers:[{ byteLength:size }],
  }));
  const length = align(json.length), start = 28 + length, out = Buffer.alloc(start + size);
  out.write('glTF'); out.writeUInt32LE(2,4); out.writeUInt32LE(out.length,8);
  out.writeUInt32LE(length,12); out.write('JSON',16); json.copy(out,20); out.fill(32,20+json.length,start-8);
  out.writeUInt32LE(size,start-8); out.write('BIN\0',start-4);
  views.forEach((v,i) => v.copy(out,start+bufferViews[i].byteOffset));
  return out;
}

/** Writes the temporary repo and removes it when the calling file's tests are done. */
export async function atlasFixture() {
  const name = 'fixture';
  const root = await mkdtemp(join(tmpdir(),'silence-atlas-'));
  after(() => rm(root,{ recursive:true, force:true }));
  const publicDir = join(root,'public');
  // Sizes as the delivery expects them: a 4096 px albedo with 2048 px normal and mask maps, previews all 1024 px. No length is a
  // multiple of four, so every view after a swapped picture has to be realigned.
  const full = [webp(2048,1026,1), webp(4096,2050,2), webp(2048,3074,3)];
  const previews = [webp(1024,102,4), webp(1024,106,5), webp(1024,110,6)];
  const source = glb(name, full), hash = integrity(source);
  const entry = { source:hash, url:previewUrl(name,hash,previews) }, records = { [name]:entry };
  const put = async (path, bytes) => { await mkdir(dirname(path),{ recursive:true }); await writeFile(path,bytes); };
  await put(join(publicDir,'world',name+'.glb'), source);
  for (const [i,slot] of ['normal','albedo','orm'].entries()) await put(join(root,previewDir,'atlas_'+name+'_'+slot+'.webp'), previews[i]);
  await put(join(root,manifest), JSON.stringify(records));
  return { name, config:{ root, publicDir }, records, entry, url:'/world/'+name+'.glb', source };
}
