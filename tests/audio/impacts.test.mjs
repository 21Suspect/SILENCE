import test from 'node:test';
import assert from 'node:assert/strict';
import '../helpers/register-ts-hooks.mjs';
const { impactBuffer }=await import('../../game/audio/impacts.ts');
const surfaces=['latch','timber','frame','stone','jaw','case','plate','carton'];

function context(sampleRate) {
  return {sampleRate,createBuffer:(channels,length,rate)=>{
    const data=new Float32Array(length);
    return {duration:length/rate,sampleRate:rate,numberOfChannels:channels,getChannelData:()=>data};
  }};
}

test('rough contacts have bounded attack, a short decay and a silent end at different output rates',()=>{
  for (const rate of [16000,44100,48000,96000]) {
    const c=context(rate);
    for(const kind of surfaces){
      const b=impactBuffer(c,kind), x=b.getChannelData(0);
      assert.equal(b.numberOfChannels,1);
      assert.ok(b.duration<.3 && b.duration>.05);
      assert.ok(b.sampleRate<=24000);
      assert.ok(x.every(Number.isFinite));
      const peak=arr=>arr.reduce((p,v)=>Math.max(p,Math.abs(v)),0);
      assert.ok(peak(x)<=.831);
      assert.ok(peak(x.subarray(0,Math.floor(.012*b.sampleRate)))>.35);
      assert.ok(peak(x.subarray(-Math.floor(.015*b.sampleRate)))<.03);
      assert.equal(Math.abs(x[x.length-1]),0);
      assert.equal(impactBuffer(c,kind),b);
    }
  }
});

test('each surface has a distinct response and buffers are scoped to one context',()=>{
  const a=context(48000),b=context(48000);
  const hits=surfaces.map(kind=>impactBuffer(a,kind));
  assert.equal(new Set(hits).size,hits.length);
  const latch=impactBuffer(b,'latch');
  assert.notEqual(hits[0],latch);
  assert.deepEqual(hits[0].getChannelData(0),latch.getChannelData(0));
});
