import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
const { closeWaterLoop, createClipQueue, createSoundPlan, createSoundBank } = await import('../../game/audio/sound-bank.ts');

test('staged audio covers all shipped clips, prioritizes a first take and waits to load unheard water', () => {
  const paths = [], update = createSoundPlan(clip=>paths.push(clip.path),true,true);
  assert.equal(paths.length,13);
  assert.equal(paths[0],'/audio/footsteps/wood0.wav');
  for(const name of ['clicks','hiss','screech','knock_trunk','call','branch'])assert.ok(paths.includes('/audio/creature/'+name+'_1.mp3'));
  const day = {age:0,darkness:0,river:250,shore:320};
  update(day);
  assert.deepEqual(paths.slice(-2),['/audio/ambience/day_1.mp3','/audio/ambience/wind.mp3']);
  update({...day,age:.6});
  assert.equal(paths[15],'/audio/creature/hiss_3.mp3');
  update({...day,age:8});
  assert.ok(!paths.some(p=>/river|surf|night|day_2|owls/.test(p)));
  update({...day,age:78,river:90});
  assert.ok(paths.some(p=>p.endsWith('river.mp3')));
  update({...day,age:150,darkness:1,shore:5});
  const all = [];
  createSoundPlan(clip=>all.push(clip.path),true,false);
  assert.equal(all.length,74);
  assert.equal(paths.length,74);
  assert.equal(new Set(paths).size,74);
  assert.deepEqual(paths.sort(),all.sort());
  for(const p of paths)assert.ok(existsSync(new URL('../../public'+p,import.meta.url)),p);
});

test('a dark start prioritizes night and classic islands have no shore',()=>{
  const paths = [], update=createSoundPlan(c=>paths.push(c.path),false,true);
  update({age:0,darkness:1,river:200,shore:1});
  assert.equal(paths[13],'/audio/ambience/night_1.mp3');
  assert.ok(!paths.some(p=>/day_|surf/.test(p)));
});

test('a failed low-rate decoder retries with intact bytes and keeps the remaining field recordings audible',async t=>{
  const previous=globalThis.OfflineAudioContext;
  t.after(()=>{if(previous===undefined)delete globalThis.OfflineAudioContext;else globalThis.OfflineAudioContext=previous;});
  let lowRate=0,fullRate=0;
  globalThis.OfflineAudioContext=class {
    async decodeAudioData(bytes){
      lowRate++;
      structuredClone(bytes,{transfer:[bytes]});
      throw new Error('device does not support offline resampling');
    }
  };
  t.mock.method(globalThis,'fetch',async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(17)}));
  const loaded=[];
  const main={sampleRate:48000,async decodeAudioData(bytes){
    fullRate++;
    return {length:bytes.byteLength};
  }};
  const bank=createSoundBank(main,true,true,(clip,data)=>loaded.push([clip.path,data.length]));
  bank.update({age:0,darkness:0,shore:200,river:160});
  await new Promise(resolve=>setImmediate(resolve));
  bank.dispose();
  assert.equal(loaded.length,15);
  assert.equal(lowRate,1);
  assert.equal(fullRate,15);
  assert.ok(loaded.every(([,n])=>n===17));
  assert.ok(loaded.some(([p])=>p.endsWith('/wind.mp3')));
});

test('the decode queue limits outstanding work, avoids duplicates and drains past a failed clip',async()=>{
  const jobs=[], errors=[];
  const lane=createClipQueue(2,clip=>new Promise((resolve,reject)=>jobs.push({clip,resolve,reject})),clip=>errors.push(clip.path));
  for (const path of ['a','b','a','c','d','e']) lane.add({path});
  const settle=()=>new Promise(resolve=>setImmediate(resolve));
  assert.equal(jobs.length,2);
  jobs[1].reject(new Error('missing'));await settle();
  assert.equal(jobs.length,3); assert.equal(jobs.at(-1).clip.path,'c');
  jobs[0].resolve();await settle();
  assert.equal(jobs.length,4); assert.deepEqual(errors,['b']);
  lane.close();jobs[2].reject(new Error('cancel'));jobs[3].resolve();await settle();
  assert.equal(jobs.length,4);assert.deepEqual(errors,['b']);
});

test('the stereo shoreline and river loops use their own sample rates and leave the middle untouched',()=>{
  for(const sampleRate of [16000,24000,44100]){
    const length=sampleRate*15;
    const channels=[new Float32Array(length).fill(1),new Float32Array(length).fill(-1)];
    channels[0].fill(.2,sampleRate*12);channels[1].fill(-.35,sampleRate*12);
    const loopEnd=closeWaterLoop({length,sampleRate,numberOfChannels:2,getChannelData:i=>channels[i]});
    assert.equal(loopEnd,12);
    assert.ok(Math.abs(channels[0][0]-.2)<1e-6&&Math.abs(channels[1][0]+.35)<1e-6);
    assert.equal(channels[0][sampleRate*3],1);
    assert.equal(channels[1][sampleRate*3],-1);
  }
});
