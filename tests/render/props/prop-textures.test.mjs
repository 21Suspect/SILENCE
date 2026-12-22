import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { setImmediate as tick } from 'node:timers/promises';
import { readFile } from 'node:fs/promises';
import { atlasFixture } from '../../helpers/atlas-fixture.mjs';
import { integrity, manifest, readAtlas } from '../../../tools/assets/prop-previews.mjs';
import { previewBytes } from '../../../tools/assets/prop-delivery.mjs';
const { atlasDistance, createAtlasStream, canStreamAtlas, loadDistantProp } = await import('../../../game/render/props/prop-textures.ts');
const { skinImageSize } = await import('../../../game/render/creature/spider-rig.ts');
// No shipped prop carries its own large bake now, so a made one stands for the next that does.
const fixture = await atlasFixture();
const SAMPLE = fixture.name, PROPS = new Set([SAMPLE]);
const shipped = JSON.parse(await readFile(new URL('../../../' + manifest, import.meta.url), 'utf8'));

test('close-up face retains source detail while motion and roughness atlases decode smaller', () => {
  for (const name of ['skin-face-normal','skin-face-color','bristles','']) assert.equal(skinImageSize(name),undefined);
  assert.equal(skinImageSize('skin-normal'),2048);
  assert.equal(skinImageSize('skin-rough'),1024);
});

test('only known large distant atlases stream, with a quiet band between entering and leaving', () => {
  for (const name of ['cabin','bicycle','fuse','backpack','noticeboard']) assert.equal(canStreamAtlas(name),false);
  // The game's own set answers unless a test hands in another, and a shipped record outside it would never be fetched.
  assert.equal(canStreamAtlas(SAMPLE),false);
  assert.equal(canStreamAtlas(SAMPLE,PROPS),true);
  for (const name of Object.keys(shipped)) assert.equal(canStreamAtlas(name),true,name);
  assert.equal(atlasDistance(120,false),false);
  assert.equal(atlasDistance(120,true),true);
  assert.equal(atlasDistance(165,true),false);
  assert.equal(atlasDistance(95,false),true);
});

function setup(decode) {
  const preview=new THREE.Texture({width:1024,height:1024});
  preview.name='atlas_'+SAMPLE+'_orm';
  const geometry=new THREE.MeshStandardMaterial({roughnessMap:preview,metalnessMap:preview});
  const callbacks=[],levels=[];
  const bindings=['roughnessMap','metalnessMap'].map(slot=>({slot,preview,material:geometry}));
  const stream=createAtlasStream(SAMPLE,{
    gpuWarmup:{add:item=>callbacks.push(item)},
    limitLod:(_t,level)=>levels.push(level),
  },bindings,decode);
  return {stream,callbacks,levels,geometry,preview};
}

test('no half-drawn maps, no duplicate image for two channels, and a reversible fade with disposal',async()=>{
  let closed=0,reads=0;
  const {stream,callbacks,levels,geometry,preview}=setup(async name=>{
    assert.equal(name,'atlas_'+SAMPLE+'_orm');reads++;
    return {width:4096,height:4096,close(){closed++;}};
  });
  stream.update(100,0);stream.update(98,1);
  assert.ok(stream.busy);
  await tick();
  assert.equal(callbacks.length,1);assert.equal(reads,1);
  const task=callbacks.shift();
  assert.equal(task.textures.length,1);
  assert.equal(task.urgent(),false);
  assert.equal(geometry.roughnessMap,preview);
  stream.update(28,2);assert.equal(task.urgent(),true);
  task.onDone();
  assert.equal(geometry.roughnessMap,geometry.metalnessMap);
  assert.equal(geometry.roughnessMap.image.width,4096);assert.deepEqual(levels,[2]);
  const start=performance.now();
  for(let i=1;i<=12;i++)stream.update(25,start+i*50);
  assert.equal(levels.at(-1),0);assert.ok(!stream.busy);
  stream.update(170,start+800);assert.ok(stream.busy);
  assert.ok(levels.at(-1)>0&&levels.at(-1)<.25);
  for(let i=1;i<=12;i++)stream.update(170,start+800+i*50);
  assert.equal(geometry.roughnessMap,preview);assert.equal(closed,1);
  stream.dispose();assert.equal(closed,1);
});

test('leaving during decode or disposal during warm-up frees the photo and retains the original map',async()=>{
  for(const phase of ['decode','warm']){
    let closed=0;
    const {stream,callbacks,geometry,preview}=setup(async()=>({width:2048,close(){closed++;}}));
    stream.update(5,1);
    if(phase==='decode')stream.update(200,2);
    await tick();stream.dispose();
    for(const task of callbacks){assert.ok(task.cancelled());task.onDone();}
    assert.equal(callbacks.length,phase==='decode'?0:1);
    assert.equal(closed,1);assert.equal(geometry.roughnessMap,preview);assert.ok(!stream.busy);
  }
});

test('moving out of range cancels an outstanding atlas fetch and allows the next approach', async () => {
  const signals=[];
  const {stream,callbacks}=setup((_name,signal)=>{
    signals.push(signal);
    return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason)));
  });
  stream.update(100,0);
  stream.update(161,1);
  await tick();
  assert.ok(signals[0].aborted);
  assert.ok(!stream.busy);
  stream.update(100,2);
  assert.equal(signals.length,2);
  stream.dispose();
  await tick();
  assert.ok(signals[1].aborted);
  assert.ok(!stream.busy);
  assert.equal(callbacks.length,0);
});

// Use the actual Three parser and the fixture's GLB. Only bitmap decoding
// and the request transport are stubbed, so no browser or GPU is needed.
for (const mode of ['deferred','stale','missing']) test('a prop with its own bake restores every original WebP with '+mode+' preview delivery',{timeout:5000}, async t=>{
  const {entry,url,source}=fixture;
  const preview=mode==='deferred' ? await previewBytes(fixture.config,SAMPLE,entry,assert.fail) : source;
  const warning=t.mock.method(console,'warn',()=>{});
  const nativeFetch=globalThis.fetch, NativeRequest=globalThis.Request, requests=[];
  const fakes={
    self:globalThis, ProgressEvent:class {},
    Request:class extends NativeRequest {
      constructor(path,init) { super(new URL(path,'https://game.test'),init); }
    },
    fetch:async (input,init)=>{
      const path=typeof input==='string'?input:new URL(input.url).pathname;
      if (path.startsWith('blob:')) return nativeFetch(path,init);
      requests.push({path,integrity:init?.integrity});
      if (path===entry.url) return mode==='missing' ? new Response(null,{status:404}) : new Response(preview);
      if (path===url) return new Response(source);
      throw Error('Unexpected request '+path);
    },
    createImageBitmap:async (blob,options)=>{
      const bytes=Buffer.from(await blob.arrayBuffer());
      assert.equal(options.colorSpaceConversion,'none');
      return { width:options.resizeWidth??bytes.readUInt16LE(26),height:options.resizeHeight??bytes.readUInt16LE(28),digest:integrity(bytes),close(){} };
    },
  };
  for (const [name,value] of Object.entries(fakes)) {
    const descriptor=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{value,configurable:true});
    t.after(()=>{if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];});
  }
  const levels=[];
  let warm=Promise.withResolvers();
  let stream;
  const loaded=await loadDistantProp(url,SAMPLE,{
    gpuWarmup:{ add:task=>warm.resolve(task) }, limitLod:(_map,n)=>levels.push(n),
  },s=>{stream=s;},{props:PROPS,previews:fixture.records});
  assert.ok(stream);
  let material;
  loaded.scene.traverse(o=>{if(o.material?.map)material=o.material;});
  const low=material.map, patch=material.onBeforeCompile=()=>{};
  assert.equal(low.image.width,1024);
  stream.update(110,1);
  const initial=[{path:entry.url,integrity:undefined}];
  if(mode==='missing')initial.push({path:url,integrity:undefined});
  assert.deepEqual(requests,initial);
  assert.equal(warning.mock.callCount(),mode==='missing'?1:0);
  for (let visit=0;visit<2;visit++) {
    stream.update(103,performance.now());
    const task=await warm.promise;
    warm=Promise.withResolvers();
    assert.equal(material.map,low,'the preview remains visible during GPU warm-up');
    task.onDone();
    assert.equal(material.map.image.width,4096);
    assert.equal(material.normalMap.image.width,2048);
    assert.equal(material.metalnessMap,material.roughnessMap);
    assert.equal(material.onBeforeCompile,patch);
    const pictures=readAtlas(SAMPLE,source).images;
    for (const texture of [material.map,material.normalMap,material.roughnessMap]) {
      assert.equal(texture.image.digest,integrity(pictures.find(i=>i.name===texture.name).bytes));
    }
    stream.update(170,performance.now());
    assert.equal(material.map,low);
  }
  assert.ok(levels.includes(2));
  assert.deepEqual(requests.slice(initial.length),mode==='deferred' ? [{path:url,integrity:entry.source}] : []);
  stream.dispose();
});
