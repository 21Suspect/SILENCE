import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { compactCoastalNormals, terrainTextures } from '../../../tools/assets/coastal/delivery.mjs';

const file = 'textures/coastal-normal-rough.png';
const root = new URL('../../../public/', import.meta.url);

function rows(png) {
  const chunks = [];
  for (let i=8; i+12<=png.length; ) {
    const n = png.readUInt32BE(i);
    if (png.toString('ascii',i+4,i+8) === 'IDAT') chunks.push(png.subarray(i+8,i+8+n));
    i += n+12;
  }
  return inflateSync(Buffer.concat(chunks));
}

test('terrain delivery retains every active filtered row, including gutters, and leaves public untouched', async () => {
  const plugin = terrainTextures();
  plugin.configResolved({ publicDir:fileURLToPath(root) });
  const original = await readFile(new URL(file, root));
  let emitted;
  await plugin.generateBundle.call({ emitFile(asset) { emitted=asset; } });
  assert.equal(emitted.fileName,file);
  const packed = emitted.source;
  assert.equal(packed.readUInt32BE(16),1056);
  assert.equal(packed.readUInt32BE(20),3168);
  assert.ok(original.length-packed.length>2_500_000);
  const active = rows(original).subarray((1+4*1056)*1056);
  assert.ok(active[0] <= 1, 'the first retained row can be decoded independently');
  assert.ok(rows(packed).subarray((1+4*1056)*1056).equals(active));
  assert.ok((await readFile(new URL(file,root))).equals(original));
  assert.ok((await compactCoastalNormals(packed)).equals(packed),'packing twice is harmless');
  let middleware;
  plugin.configureServer({ middlewares: { use(handler) { middleware=handler; } } });
  const dev = await new Promise((resolve,reject) => middleware({ url:'/'+file+'?terrain-packed' }, { setHeader() {}, end:resolve }, reject));
  assert.ok(dev.equals(packed));
  let next=false;
  middleware({ url:'/'+file }, {}, () => { next=true; });
  assert.equal(next,true,'the full atlas stays available in development');
});

test('the unused panel preserves both edges and its mip 5 contribution', async () => {
  const stride=1056*4+1, raw=Buffer.alloc(3168*stride);
  const start=(x,y) => y*stride+1+x*4;
  for (const y of [0,31,1024,1055]) raw.writeUInt32BE(0x1234abcd,start(47,y));
  // Four solid 16 px quadrants of a single 32 px block. Each quadrant
  // survives through mip 4 before their four channels are averaged.
  for (let y=32;y<64;y++) {
    raw.fill(Buffer.from(y<48 ? [4,8,12,16] : [12,16,20,24]),start(32,y),start(48,y));
    raw.fill(Buffer.from(y<48 ? [20,24,28,32] : [28,32,36,40]),start(48,y),start(64,y));
  }
  const original=await readFile(new URL(file,root)), data=deflateSync(raw);
  const chunk=Buffer.alloc(data.length+12);
  chunk.writeUInt32BE(data.length); chunk.write('IDAT',4); data.copy(chunk,8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4,-4)),chunk.length-4);
  const fixture=Buffer.concat([original.subarray(0,33),chunk,original.subarray(-12)]);
  const result=rows(await compactCoastalNormals(fixture));
  for (const y of [0,31,1024,1055]) assert.equal(result.readUInt32BE(start(47,y)),0x1234abcd);
  for (let y=32;y<64;y++) {
    assert.equal(result.readUInt32BE(start(31,y)),0);
    for (let x=32;x<64;x++) assert.equal(result.readUInt32BE(start(x,y)),0x1014181c);
    assert.equal(result.readUInt32BE(start(64,y)),0);
  }
});
