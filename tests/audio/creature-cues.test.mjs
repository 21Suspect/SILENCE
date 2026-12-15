import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { cueShape, phraseLength, createCreatureVoice, lairPlan } = await import('../../game/audio/creature-cues.ts');

function burst(start, level) {
  const rate=24000, x=new Float32Array(rate*3);
  x.fill(level, Math.round(rate*start),rate*2);
  return {sampleRate:rate, duration:3, getChannelData:()=>x};
}

test('a late crack keeps its edge and the short warning stays available to interrupt clicks',()=>{
  const branch=burst(.595,.1);
  assert.ok(Math.abs(cueShape('branch',branch).offset-.579)<.006);
  assert.equal(cueShape('clicks',branch).offset,0);
  assert.ok(phraseLength('clicks',{duration:6.9},0,.96)<2.8);
  assert.ok(phraseLength('hiss',branch,.2,1.04)<=2.8/1.04);
  assert.ok(phraseLength('call',{duration:7.8},0,.96)<4);
  const a=cueShape('hiss',burst(0,.25)).level,b=cueShape('hiss',burst(0,.06)).level;
  assert.ok(a<1 && b>1 && a*.25>b*.06);
});

function voice(origin) {
  const stop=[], fade=[];
  const param={cancelAndHoldAtTime(){},linearRampToValueAtTime:(v,t)=>fade.push([v,t])};
  return {origin,source:{stop:t=>stop.push(t)},gain:{gain:param},pan:{positionX:{},positionY:{},positionZ:{}},stop,fade,until:7};
}

test('a call follows the moving animal, retaining its original height and no stale position after teleport',()=>{
  const voiceBus=createCreatureVoice(), body={x:4,y:0,z:10}, point={x:4,y:1.75,z:10.1};
  const v=voice(point);
  voiceBus.follow(body,0);voiceBus.start(v,0);
  body.z=11; point.z=70;
  voiceBus.follow(body,.1);
  assert.equal(v.pan.positionX.value,4);
  assert.equal(v.pan.positionY.value,1.75);
  assert.ok(Math.abs(v.pan.positionZ.value-11.1)<1e-6);
  voiceBus.follow({...body,x:200},.3);
  assert.equal(v.stop.length,1);assert.equal(v.fade[0][0],0);
  assert.ok(v.stop[0]>.3&&v.stop[0]<.5);
  assert.equal(v.pan.positionX.value,4);
});

test('far calls survive hidden-body updates and stale cries never run under the next warning',()=>{
  const voiceBus=createCreatureVoice(), p={x:155,y:1,z:0};
  const a=voice(p), b=voice(p);
  voiceBus.start(a,0);voiceBus.follow(undefined,.05);voiceBus.follow(undefined,.2);
  assert.equal(a.stop.length,0);
  voiceBus.start(b,.7);assert.equal(a.stop.length,1);
  voiceBus.cut(.8);voiceBus.cut(.9);
  assert.equal(b.stop.length,1);
});

test('the mountain carries a softer, darker call across the basin with no close-range spike',()=>{
  const near=lairPlan(150), middle=lairPlan(500), far=lairPlan(950);
  assert.deepEqual(lairPlan(0),near);
  assert.ok(near.level>middle.level && middle.level>far.level && far.level>near.level*.45);
  assert.ok(near.cutoff>middle.cutoff && middle.cutoff>far.cutoff);
  assert.ok(near.echo<far.echo && far.echo<.5);
  for(const d of [951,Infinity,NaN])assert.equal(lairPlan(d),undefined);
});

test('the call stays in the den as the body departs and a later warning silences it',()=>{
  const bus=createCreatureVoice(), den={x:4,y:65,z:-32}, v=voice(den);
  bus.follow(den,0); bus.start(v,0,true);
  bus.follow({...den,x:30},.35); bus.follow(undefined,.5);
  assert.equal(v.stop.length,0);
  assert.equal(v.pan.positionX.value,undefined);
  bus.cut(.9);
  assert.equal(v.stop.length,1);
});

test('only an audible hiss trims the overlapping reveal and leaves its fade running',async()=>{
  const {ForestAudio}=await import('../../game/audio/audio.ts');
  const audio=new ForestAudio(), ctx={currentTime:3}, trim=[];
  audio.context=ctx;
  audio.reveal={level:{context:ctx,gain:{setTargetAtTime:(...args)=>trim.push(args)}}};
  const point={x:1,y:2,z:3};
  audio.sample=()=>false;
  audio.hiss(point);
  assert.equal(trim.length,0);
  audio.sample=()=>true;
  audio.hiss(point);
  assert.equal(trim.length,1);
  const [[level,at,decay]]=trim;
  assert.ok(level>.5 && level<.63);
  assert.equal(at,ctx.currentTime);
  assert.ok(decay>0 && decay<=.05);
});
