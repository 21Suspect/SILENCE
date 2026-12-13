import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const {outboardPull,chuffGaps}=await import('../../game/audio/generator-audio.ts');
const {firingHz}=await import('../../game/audio/engines.ts');
const {createRotorTracking,createRunAudio,helicopterBuffer}=await import('../../game/audio/helicopter-audio.ts');

test('an outboard winds down before another pull and catches at its own firing rate',()=>{
  for(const random of [()=>0,()=>.5,()=>.9999]){
    const first=outboardPull(false,1,random), second=outboardPull(false,2,random), third=outboardPull(true,3,random);
    assert.ok(first.end < second.end && second.end < 1.2);
    assert.equal(second.humAt,undefined);
    assert.ok(third.outboard && third.humAt < third.end);
    assert.ok(Math.abs(chuffGaps(third).at(-1)-1/firingHz('outboard'))<1e-6);
  }
});

test('the approaching rescue rises in pitch and a teleport never changes its engine speed',()=>{
  const next=createRotorTracking();
  assert.equal(next(600,.04,1),1);
  let rate;
  for(let i=1;i<=30;i++)rate=next(600-i*2,.04,1);
  assert.ok(rate>1.14 && rate<1.2);
  assert.equal(next(50,.04,.97),.97);
  for(let i=1;i<=30;i++)rate=next(50+i*2,.04,1);
  assert.ok(rate>.85 && rate<.9);
  assert.equal(next(810,1,1),1);
});

function graph(){
  const nodes=[],sources=[];
  const node=()=>{const n={connect(to){return to;},disconnect(){this.closed=true;}};nodes.push(n);return n;};
  return {nodes,sources,context:{
    sampleRate:22050,state:'running',listener:{},
    createBuffer:(channels,n)=>{const a=new Float32Array(n);return {getChannelData:()=>a};},
    createGain:()=>({...node(),gain:{}}),createBiquadFilter:()=>({...node(),frequency:{}}),
    createPanner:()=>({...node(),positionX:{},positionY:{},positionZ:{}}),
    createBufferSource:()=>{const s={...node(),playbackRate:{},start(){},stop(){this.stopped=true;}};sources.push(s);return s;},
    close(){throw Error('the shared listener must stay open');},
  }};
}

test('rotor slaps carry over the air between them and fade away after departure without closing the forest mix',()=>{
  const {context,sources}=graph();
  const data=helicopterBuffer(context).getChannelData(0);
  assert.equal(data.at(-1),0);
  assert.equal(Math.abs(data[0]),0);
  assert.ok(data.every(n=>Number.isFinite(n)&&Math.abs(n)<1));
  const game=createRunAudio(), ear={position:{x:0,y:0,z:0},forward:{x:0,y:0,z:-1}};
  game.attach(context,{});
  game.setHelicopter({x:1,y:50,z:-3});
  for(let i=0;i<60;i++)game.update(1/30,ear,true);
  assert.equal(sources.length,1);
  assert.equal(sources[0].playbackRate.value,1);
  game.setHelicopter(undefined);
  for(let i=0;i<180;i++)game.update(1/30,ear,true);
  assert.ok(sources[0].stopped&&sources[0].closed);
  game.dispose();
});
