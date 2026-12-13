import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import * as THREE from 'three';

const root = new URL('../../../',import.meta.url);
const folder = new URL('assets/world-v2/previews/',root);
const hashes = JSON.parse(await readFile(new URL('slab.json',folder),'utf8'));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const original = name => readFile(new URL('public/world/materials/slab/'+name+'.jpg',root));
const source = await readFile(new URL('public/world/helipad.glb',root));
const doc = JSON.parse(source.toString('utf8',20,20+source.readUInt32LE(12)));

test('slab previews match the shipped sources and are 256 px lossless WebPs',async()=>{
  for (const [name,hash] of Object.entries(hashes)) {
    const bytes = await readFile(new URL('slab_'+name+'.webp',folder));
    assert.equal(digest(await original(name)),hash.source,'rebuild with node tools/assets/slab-previews.mjs');
    assert.equal(digest(bytes),hash.preview);
    assert.equal(bytes.toString('ascii',8,16),'WEBPVP8L');
    const dims=bytes.readUInt32LE(21);
    assert.equal(1+(dims&16383),256);
    assert.equal(1+((dims>>>14)&16383),256);
  }
});

function mockImages(t,miss='') {
  const reads=[], requests=[];
  t.mock.method(THREE.TextureLoader.prototype,'loadAsync',async url=>{
    reads.push(url);
    if (miss && url.endsWith(miss)) throw Error('missing preview');
    const side=url.endsWith('.webp') ? 256 : url.endsWith('/orm.jpg') ? 1024 : 2048;
    return new THREE.Texture({width:side,height:side});
  });
  t.mock.method(globalThis,'fetch',async(url,{signal})=>{
    assert.ok(!signal.aborted);
    requests.push(url);
    const name=url.match(/^\/world\/materials\/slab\/(color|normal|orm)\.jpg$/)?.[1];
    return new Response(await original(name));
  });
  const old=Object.getOwnPropertyDescriptor(globalThis,'createImageBitmap');
  Object.defineProperty(globalThis,'createImageBitmap',{configurable:true,value:async(blob,options)=>{
    assert.deepEqual(options,{colorSpaceConversion:'none',premultiplyAlpha:'none'});
    const hash=digest(Buffer.from(await blob.arrayBuffer()));
    const name=Object.keys(hashes).find(key=>hashes[key].source===hash);
    assert.ok(name);
    const side=name==='orm'?1024:2048;
    return {width:side,height:side,close(){}};
  }});
  t.after(()=>{if(old)Object.defineProperty(globalThis,'createImageBitmap',old);else delete globalThis.createImageBitmap;});
  return {reads,requests};
}

function pad() {
  const root=new THREE.Group(), macro=new THREE.Texture();
  const materials=doc.materials.filter(m=>m.extras?.lib==='slab').map(def=>{
    const m=new THREE.MeshStandardMaterial({aoMap:macro});
    m.userData=def.extras;
    root.add(new THREE.Mesh(new THREE.BufferGeometry(),m));
    return m;
  });
  assert.equal(materials.length,2);
  return {root,macro,paint:materials[0],deck:materials[1]};
}

test('pad and markings share one deferred set, keeping the baked mask, patches and original bitmaps',{timeout:5000}, async t=>{
  const {dressProp}=await import('../../../game/render/props/prop-materials.ts');
  const {reads,requests}=mockImages(t);
  const {root,paint,deck,macro}=pad();
  const levels=[];
  let warm=Promise.withResolvers();
  const app={gpuWarmup:{add:item=>warm.resolve(item)},limitLod:(_t,level)=>levels.push(level)};
  const stream=await dressProp(root,app);
  const low=deck.map, patch=deck.onBeforeCompile;
  assert.equal(reads.length,3);
  assert.ok(reads.every(url=>url.endsWith('.webp')));
  assert.equal(low.image.width,256);
  assert.equal(paint.map,low);
  stream.update(110,1);
  assert.deepEqual(requests,[]);
  for(let visit=0;visit<2;visit++) {
    levels.length=0;
    stream.update(103,performance.now());
    const task=await warm.promise;
    warm=Promise.withResolvers();
    assert.equal(task.textures.length,3);
    assert.equal(deck.map,low);
    task.onDone();
    assert.deepEqual(levels,[3,3,2]);
    assert.equal(deck.map.image.width,2048);
    assert.equal(deck.normalMap.image.width,2048);
    assert.equal(deck.metalnessMap.image.width,1024);
    assert.equal(deck.metalnessMap,paint.roughnessMap);
    assert.equal(deck.map,paint.map);
    assert.equal(deck.map.colorSpace,THREE.SRGBColorSpace);
    assert.equal(deck.normalMap.colorSpace,THREE.NoColorSpace);
    assert.equal(deck.map.flipY,false);
    assert.equal(deck.aoMap,macro);
    assert.equal(deck.onBeforeCompile,patch);
    stream.update(175,performance.now());
    assert.equal(deck.map,low);
  }
  assert.equal(requests.length,3);
  stream.dispose();
  const near=pad();
  assert.equal(await dressProp(near.root),undefined);
  assert.equal(near.deck.map.image.width,2048);
  assert.ok(reads.slice(3).every(url=>url.endsWith('.jpg')));
});

test('missing preview falls back per map, and other library entries always use their originals',async t=>{
  const {dressProp}=await import('../../../game/render/props/prop-materials.ts?missing-slab');
  const {reads}=mockImages(t,'slab_normal.webp');
  const {root,deck}=pad();
  const timber=new THREE.MeshStandardMaterial();
  timber.userData.lib='timber';
  root.add(new THREE.Mesh(new THREE.BufferGeometry(),timber));
  const stream=await dressProp(root,{});
  assert.equal(deck.map.image.width,256);
  assert.equal(deck.normalMap.image.width,2048);
  assert.ok(reads.includes('/world/materials/slab/normal.jpg'));
  assert.equal(timber.map.image.width,2048);
  assert.equal(reads.filter(r=>r.startsWith('/world/materials/timber/')).length,3);
  stream.dispose();
});
