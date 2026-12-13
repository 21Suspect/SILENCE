import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const { alignStep, walkerStep } = await import('../../game/audio/footsteps.ts');

const context = { createBuffer(numberOfChannels,length,sampleRate) {
  const channels = Array.from({length:numberOfChannels},()=>new Float32Array(length));
  return { numberOfChannels,length,sampleRate,getChannelData:c=>channels[c] };
} };
const assets = new URL('../../public/audio/footsteps/',import.meta.url);
function wav(name) {
  const bytes = readFileSync(new URL(name,assets));
  const channels=bytes.readUInt16LE(22),rate=bytes.readUInt32LE(24),data=bytes.indexOf('data')+8;
  assert.equal(bytes.readUInt16LE(34),16);
  const clip=context.createBuffer(channels,bytes.readUInt32LE(data-4)/(2*channels),rate);
  for(let c=0;c<channels;c++){
    const dst=clip.getChannelData(c);
    for(let i=0;i<clip.length;i++)dst[i]=bytes.readInt16LE(data+(i*channels+c)*2)/32768;
  }
  return clip;
}

test('all shipped boot contacts align near the simulation tick with balanced peaks',()=>{
  const names=readdirSync(assets).filter(name=>name.endsWith('.wav'));
  assert.equal(names.length,32);
  for(const name of names) {
    const raw=wav(name), clip=alignStep(context,raw);
    const x=clip.getChannelData(0);
    assert.equal(clip.numberOfChannels,1);
    const window=Math.round(.004*clip.sampleRate);
    let loudest=0, onset=0, peak=0;
    for(let i=0;i<x.length;i+=window){
      let sum=0;
      for(let j=i;j<Math.min(i+window,x.length);j++){
        sum+=x[j]*x[j];peak=Math.max(peak,Math.abs(x[j]));
      }
      const rms=Math.sqrt(sum/window);
      if (i<.016*clip.sampleRate)onset=Math.max(onset,rms);
      loudest=Math.max(loudest,rms);
    }
    assert.ok(peak<=.821,name+' peak '+peak);
    assert.ok(onset>=loudest*.15,name+' onset '+onset/loudest);
    assert.ok(loudest>=.075 && loudest<.17,name+' RMS '+loudest);
  }
});

test('crouching softens weight, a sprint raises it and an adjacent take is never the same',()=>{
  for(const surface of ['road','dirt','wood','forest','beach']){
    const step=(speed,crouch=false)=>walkerStep(surface,speed,crouch,0,-1,()=>.5);
    const slow=step(.95,true),walk=step(1.8),fast=step(5.6);
    assert.ok(slow.level<walk.level*.5&&walk.level<fast.level);
    assert.ok(slow.rate<walk.rate&&walk.rate<fast.rate);
    for(let i=0;i<40;i++)assert.notEqual(walkerStep(surface,1.8,false,walk.take,-1,()=>i/40).take,walk.take);
  }
});
