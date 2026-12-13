import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { compactModel } from '../../../tools/assets/compact-models.mjs';
import models from '../../../game/data/compact-models.json' with {type:'json'};

function split(bytes){
  const end=20+bytes.readUInt32LE(12);
  assert.equal(bytes.length,bytes.readUInt32LE(8));
  assert.equal(bytes.readUInt32LE(end),bytes.length-end-8);
  return {json:JSON.parse(bytes.toString('utf8',20,end)),bin:bytes.subarray(end+8)};
}

for(const url of models)test('the shipped geometry, skin and WebPs round-trip exactly for '+url,async()=>{
  const glb=await readFile(new URL('../../../public'+url,import.meta.url));
  const packed=await compactModel(glb);
  assert.ok(packed.length<glb.length*.9);
  const a=split(glb),b=split(packed);
  assert.deepEqual(a.json.accessors,b.json.accessors);
  assert.deepEqual(a.json.meshes,b.json.meshes);
  assert.deepEqual(a.json.images,b.json.images);
  assert.deepEqual(a.json.skins,b.json.skins);
  assert.ok(b.json.extensionsRequired.includes('EXT_meshopt_compression'));
  await MeshoptDecoder.ready;
  for(const [index,v] of b.json.bufferViews.entries()){
    const src=a.json.bufferViews[index],offset=src.byteOffset??0;
    const expected=a.bin.subarray(offset,offset+src.byteLength);
    const compressed=v.extensions?.EXT_meshopt_compression;
    let decoded;
    if(compressed){
      const {byteOffset,byteLength,count,byteStride,mode,filter}=compressed;
      assert.equal(byteOffset%4,0);
      assert.equal(v.buffer,1);
      assert.ok(v.byteOffset+v.byteLength<=b.json.buffers[1].byteLength);
      const data=b.bin.subarray(byteOffset,byteOffset+byteLength);
      decoded=Buffer.alloc(v.byteLength);
      MeshoptDecoder.decodeGltfBuffer(decoded,count,byteStride,data,mode,filter);
    }else{
      assert.equal(v.buffer,0);
      assert.equal(v.byteOffset%4,0);
      decoded=b.bin.subarray(v.byteOffset,v.byteOffset+v.byteLength);
    }
    assert.ok(expected.equals(decoded),'unexpected change in buffer view '+index);
  }
  assert.equal(await compactModel(packed),packed,'already encoded');
});
