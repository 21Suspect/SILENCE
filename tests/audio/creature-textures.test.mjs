import test from 'node:test';
import assert from 'node:assert/strict';
import { creatureTexture } from '../../game/audio/creature-textures.ts';

function context(sampleRate){
  return {sampleRate,createBuffer:(_,n,sr)=>{
    const x=new Float32Array(n);
    return {duration:n/sr,sampleRate:sr,getChannelData:()=>x};
  }};
}

test('the rasp, wet compression and pour are bounded, varied and reused on one context',()=>{
  for (const rate of [16000,44100,48000,96000]){
    const c=context(rate);
    for(const name of ['rasp','crush','pour']){
      let previous;
      for(let take=0;take<3;take++){
        const b=creatureTexture(c,name,take), x=b.getChannelData(0);
        assert.ok(x.every(v=>Number.isFinite(v)&&Math.abs(v)<=.811));
        assert.equal(b,creatureTexture(c,name,take));
        assert.ok(b.sampleRate<=24000);
        assert.ok(Math.abs(x.at(-1))<.00001);
        assert.ok(Math.abs(x[0])<.00001);
        assert.ok(x.reduce((peak,v)=>Math.max(peak,Math.abs(v)),0)>.5);
        if(previous)assert.notDeepEqual(previous,x);
        previous=x;
      }
    }
  }
});

test('wet compression builds from contact instead of an isolated full-level first sample',()=>{
  const c=context(48000),b=creatureTexture(c,'crush',2),x=b.getChannelData(0);
  const energy=span=>span.reduce((s,v)=>s+v*v,0)/span.length;
  assert.ok(b.duration>.18&&b.duration<.31);
  assert.ok(energy(x.subarray(0,40))<energy(x.subarray(480,2400))*.1);
  assert.ok(energy(x.subarray(2400,4800))>.0005);
});
