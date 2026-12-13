import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { CAPTURE:C, captureFov, catchUp, createCaptureTrack } = await import('../../../game/sim/player/capture.ts');
const { GRAB, grabTimeline } = await import('../../../game/sim/player/lives.ts');

test('each contact gets one sound even around an unusual frame rate or a repeat frame',()=>{
  for(const hz of [25,30,60,144]){
    const track=createCaptureTrack(),heard=[];
    const step=t=>track.step(t,{wall:{time:Infinity},ground:{time:2.36-C.release}},name=>heard.push(name));
    for(let i=0;i<4*hz;i++){step(i/hz);step(i/hz);}
    assert.deepEqual(heard,['grab','hoist','gape','lunge','bite','unlock','cast','release','land','recover']);
    track.reset();step(0);assert.equal(heard.at(-1),'grab');
  }
});

test('one hard thump per impact, with a second landing only after a separated fall',()=>{
  const recorded=(a,b,hz=60,start=0)=>{
    const track=createCaptureTrack(),heard=[],hits={wall:{time:a},ground:{time:b}};
    for(let i=0;i<2*hz;i++)track.step(C.release+start+i/hz,hits,name=>{
      if(name==='collision'||name==='land')heard.push(name);
    });
    return heard;
  };
  for(const hz of [15,25,60,120,165]){
    assert.deepEqual(recorded(.2,.62,hz),['collision','land']);
    assert.deepEqual(recorded(.55,.62,hz),['collision']);
    assert.deepEqual(recorded(.62,.55,hz),['land']);
    assert.deepEqual(recorded(.61,.61,hz),['land']);
    assert.deepEqual(recorded(.2,.65,hz,.98),[]);
    assert.deepEqual(recorded(.2,.65,hz,.53),['land']);
  }
});

test('late arrivals do not get a backlog of impacts and a clock correction never rewinds the throw',()=>{
  const heard=[];
  createCaptureTrack().step(2.03,undefined,name=>heard.push(name));
  assert.deepEqual(heard,[]);
  assert.equal(catchUp(1,2),2);
  assert.equal(catchUp(1,.9),1);
  assert.equal(catchUp(1,NaN),1);
  assert.ok(catchUp(1,1.08)>1&&catchUp(1,1.08)<1.08);
  assert.equal(catchUp(4,4.2),4);
});

test('enough time after the cast to land, with a hard cut before the dawn card',()=>{
  assert.ok(C.release>C.bite&&C.black-C.release>=1.35);
  assert.equal(grabTimeline(C.black-.01).black,0);
  assert.equal(grabTimeline(C.black).black,1);
  assert.ok(GRAB.respawn>C.black);
  assert.equal(grabTimeline(GRAB.respawn).respawn,true);
  assert.equal(grabTimeline(GRAB.cardHold).card,1);
  assert.equal(grabTimeline(GRAB.done).done,true);
  assert.equal(grabTimeline(1.61,true).respawn,true);
  assert.equal(grabTimeline(1.61).respawn,false);
  assert.equal(captureFov(0),0);assert.equal(captureFov(C.black),0);
});
