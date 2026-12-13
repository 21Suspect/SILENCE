import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { branchX, riverX }=await import('../../game/sim/world/world-noise.ts');
const { streamPoint }=await import('../../game/audio/water-position.ts');

test('the river voice projects onto the curved centre line on either bank and falls quiet beyond the water',()=>{
  const z=-55,x=riverX(z);
  const mid=streamPoint(x,z,[]);
  assert.equal(mid.gain,1);
  assert.equal(mid.distance,0);
  for(const sign of [-1,1]) {
    const p=streamPoint(x+sign*7,z,[]);
    assert.ok(p.distance>0&&p.distance<=7.001);
    assert.ok(p.gain>0&&p.gain<1);
    assert.ok(Math.abs(riverX(p.z)-p.x)<.001);
  }
  assert.equal(streamPoint(800,z,[]).gain,0);
  assert.equal(streamPoint(riverX(2000),2000,[]).gain,0);
});

test('a seeded tributary is audible beside the branch and quiet at its dry end',()=>{
  const side={kind:'tributary',z0:-200,z1:100,side:1,reach:158,phase:2};
  const z=-20,x=branchX(side,z),branch=streamPoint(x,z,[side]);
  assert.ok(branch.distance<.001);
  assert.ok(branch.gain>.71&&branch.gain<1);
  assert.ok(streamPoint(x,z,[]).gain < .1);
  const dry=streamPoint(branchX(side,100),100,[side]);
  assert.ok(dry.gain<.01);
});

test('an inaudible loop is parked, not decoded again, between visits to the beach',async()=>{
  const {ForestAudio}=await import('../../game/audio/audio.ts');
  const made=[],node=()=>({connect(t){return t;},disconnect(){this.closed=true;}});
  const context={currentTime:0,createGain:()=>({...node(),gain:{value:1,setTargetAtTime(){}}}),
    createChannelSplitter:node,createPanner:node,createBufferSource(){
      const s={...node(),playbackRate:{value:1},start(){this.begun=true;},stop(at){this.stopAt=at;}};
      made.push(s);return s;
    }};
  const audio=new ForestAudio();
  Object.assign(audio,{context,ambienceGroup:node()});
  const ch=[new Float32Array(4000),new Float32Array(4000)];
  let reads=0;
  audio.install({name:'surf',family:'forest'},{sampleRate:1000,length:4000,numberOfChannels:2,getChannelData:i=>{reads++;return ch[i];}});
  assert.equal(made.length,0);
  audio.waterLoop('surf',175);
  assert.equal(made.length,0);
  audio.waterLoop('surf',5);
  assert.equal(made.length,1);assert.equal(audio.surfVoices.length,2);
  assert.equal(made[0].loopEnd,3);
  assert.ok(made[0].begun);
  audio.waterLoop('surf',118);
  assert.equal(made[0].stopAt,undefined);
  audio.waterLoop('surf',200);
  assert.ok(made[0].stopAt>0);assert.equal(audio.surfVoices.length,0);
  audio.waterLoop('surf',4);
  made[0].onended();
  assert.equal(audio.sources.size,1);
  assert.equal(audio.surfVoices.length,2);
  assert.equal(made[0].buffer,made[1].buffer);
  assert.equal(reads,2);
});
