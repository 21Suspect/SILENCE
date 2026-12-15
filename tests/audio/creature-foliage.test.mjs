import test from 'node:test';
import assert from 'node:assert/strict';
import { foliagePlan, foliageBuffer } from '../../game/audio/creature-foliage.ts';

test('leaves only catch moving legs in vegetation, with air loss and a fade at the edge of hearing',()=>{
  const plan=(speed,surface='earth',forest=true,distance=10)=>foliagePlan(speed,surface,forest,distance,()=>.5);
  for(const surface of ['water','stone','rock','metal','wood','road'])assert.equal(plan(5,surface),undefined);
  assert.equal(plan(3,'earth',false),undefined);
  assert.equal(plan(.3),undefined);
  assert.ok(plan(2,'bark',false));
  const close=plan(3), far=plan(3,'earth',true,55), run=plan(9);
  assert.ok(far.cutoff<close.cutoff && far.level<close.level*.25);
  assert.equal(plan(3,'earth',true,58),undefined);
  assert.ok(run.next<close.next && run.level>close.level && run.rate>close.rate);
  assert.ok(close.next>1);
});

test('each rustle has a strong body, a quieter release, clean ends and a distinct cached take',()=>{
  for (const sampleRate of [16000,44100,48000,96000]) {
    const c={sampleRate,createBuffer(_,n,sr){
      const samples=new Float32Array(n);
      return {sampleRate:sr,getChannelData:()=>samples};
    }};
    const variants=new Set();
    for(let i=0;i<4;i++){
      const b=foliageBuffer(c,i),x=b.getChannelData(0);
      assert.equal(b,foliageBuffer(c,i));
      assert.ok(b.sampleRate<=24000 && x.every(v=>Number.isFinite(v)&&Math.abs(v)<1));
      assert.equal(x[0],0);
      assert.equal(x.at(-1),0);
      const power=(start,end)=>x.subarray(Math.round(start*b.sampleRate),Math.round(end*b.sampleRate)).reduce((sum,v)=>sum+v*v,0);
      const body=power(0,.35), release=power(.35,.8);
      assert.ok(body>1 && release>.01 && body>release);
      variants.add(body);
    }
    assert.equal(variants.size,4);
  }
});
