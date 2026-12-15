import test from 'node:test';
import assert from 'node:assert/strict';
import { fieldLevels, contactEnvelope, peakCurve } from '../../game/audio/field-mix.ts';
import { createHandContact } from '../../game/audio/hand-contact.ts';

test('indoors damps the forest and adds nearby reflections while danger creates space for the creature',()=>{
  const out=fieldLevels({darkness:0}),room=fieldLevels({darkness:0,indoors:true});
  assert.ok(room.reflections > out.reflections);
  assert.ok(room.outside < out.outside);
  assert.ok(room.airHz<out.airHz);
  const dark=fieldLevels({darkness:1}),held=fieldLevels({darkness:1,held:true});
  assert.ok(dark.windHz<out.windHz);
  assert.ok(held.outside<dark.outside);
  assert.ok(fieldLevels({darkness:1,warning:true}).outside<held.outside);
  assert.equal(out.machinery,1);
  assert.ok(fieldLevels({darkness:1,warning:true}).machinery<.5);
  assert.equal(fieldLevels({darkness:1,blackout:1}).master,0);
  assert.ok(fieldLevels({darkness:1,blackout:.5}).master<out.master);
});

test('the two daylight bird recordings recede by the first crossing without dimming other sounds',()=>{
  const clear=fieldLevels({darkness:0}), near=fieldLevels({darkness:0,hush:(40-30)/28});
  const close=fieldLevels({darkness:0,hush:(40-25)/28});
  assert.ok(near.birdsDb<clear.birdsDb-9 && close.birdsDb<near.birdsDb);
  assert.ok(near.windHz<1800 && close.windHz<near.windHz && close.windHz>=890);
  for(const bus of ['master','outside','airHz','machinery'])assert.equal(near[bus],clear[bus]);
  assert.equal(fieldLevels({darkness:1,hush:1}).windHz,fieldLevels({darkness:1}).windHz);
});

test('the padded output curve passes ordinary samples exactly and bounds coincident impacts',()=>{
  const lut=peakCurve();
  for(let i=0;i<lut.length;i++){
    const x=4*i/(lut.length-1)-2;
    if(Math.abs(x)<=.75)assert.equal(lut[i],x);
    assert.ok(Math.abs(lut[i])<=.901);
    assert.equal(lut[i]+lut[lut.length-1-i],0);
    if(i>0)assert.ok(lut[i]>=lut[i-1]);
  }
});

test('work sounds follow progress, cancel on release and never play a stack after a stall',()=>{
  const play=createHandContact(), id='case:well';
  assert.equal(play(id,.01),'touch');
  assert.equal(play(id,.03),undefined);
  assert.equal(play(id,.26),'latch');
  assert.equal(play(id,.26),undefined);
  assert.equal(play(id,0),undefined);
  assert.equal(play(id,.01),'touch');
  assert.equal(play(id,.91),'drag');
  assert.equal(play(id,1),undefined);
  assert.equal(play('pickup:cord',.035),'cloth');
  assert.equal(play('pickup:cord',.56),'strain');
  assert.equal(play('case:ruin',.026),'touch');
  assert.equal(play('exit:gallery',.29),'valve');
  assert.equal(play('unrelated',.25),undefined);
});

test('a contact has a shaped attack, a body and a silent tail even when delayed',()=>{
  const events=[];
  contactEnvelope({
    setValueAtTime:(v,t)=>events.push(['set',v,t]),
    linearRampToValueAtTime:(v,t)=>events.push(['linear',v,t]),
    exponentialRampToValueAtTime:(v,t)=>events.push(['exp',v,t]),
  },7,.085,.25,.19);
  assert.deepEqual(events[0],['set',0,7]);
  assert.deepEqual(events[1],['linear',.19,7.085]);
  assert.equal(events[2][0],'exp');
  assert.ok(events[2][1]>0&&events[2][1]<.005);
  assert.ok(events[2][2]>7.2&&events[2][2]<7.25);
  assert.deepEqual(events[3],['linear',0,7.25]);
});

test('bare mountain rock softens just the high night insect band, with a gradual transition',()=>{
  const forest=fieldLevels({darkness:1}), slope=fieldLevels({darkness:1,alpine:.5}), rock=fieldLevels({darkness:1,alpine:1});
  assert.ok(forest.insectsDb===0 && rock.insectsDb<=-3 && rock.insectsDb>=-5);
  assert.equal(slope.insectsDb,rock.insectsDb*.5);
  assert.deepEqual({...rock,insectsDb:forest.insectsDb},forest);
});
