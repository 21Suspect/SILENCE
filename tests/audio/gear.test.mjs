import test from 'node:test';
import assert from 'node:assert/strict';
import { gearContact } from '../../game/audio/gear.ts';

function render(kind,item,material='grass'){
  const actions=[];
  const fx={
    hit:(mode,gain,t)=>actions.push({mode,gain,t}),
    rub:(_from,_to,gain,d,attack,t=0)=>actions.push({mode:'rub',gain,t,end:t+d,attack}),
    thud:(_f,gain,d,t=0)=>actions.push({mode:'thud',gain,t,end:t+d}),
    ground:(floor,gain,t)=>actions.push({mode:'floor',floor,gain,t}),
    wet:(gain,t)=>actions.push({mode:'liquid',gain,t}),
  };
  gearContact(fx,kind,item,material,()=>.5);
  return actions;
}

test('gear actions have short material-specific contacts',()=>{
  const all=['fuse','bulbs','cord','belt','patch','jerry','backpack','wheel','cable'];
  const events=['picked-up','moved','banked','withdrawn','dropped','fitted','pad-fitted','fuse-inserted','refueled','pad-refueled','pump-started','signal-sent','generator-stopped','pad-lights'];
  for(const item of all)for(const kind of events){
    const hits=render(kind,item);
    assert.ok(hits.length>0&&hits.length<=6);
    assert.ok(hits.every(x=>x.gain>0&&x.t>=0&&(x.end??x.t)<.6));
  }
  assert.ok(!render('picked-up','cord').some(x=>x.mode==='latch'));
  assert.ok(render('refueled','jerry').some(x=>x.mode==='liquid'));
  assert.ok(render('fitted','wheel').some(x=>x.mode==='frame'));
  assert.ok(render('fuse-inserted','fuse').some(x=>x.mode==='latch'));
});

test('weight and surface drive a drop without turning a soft item into metal',()=>{
  const heavy=render('dropped','wheel','wood'),small=render('dropped','bulbs','wood');
  assert.ok(heavy[0].gain>small[0].gain*2);
  assert.ok(heavy.some(x=>x.mode==='floor'&&x.floor==='wood'));
  assert.ok(!render('dropped','belt','wood').some(x=>['latch','case','frame'].includes(x.mode)));
  assert.ok(render('dropped','patch','wood').some(x=>x.mode==='plate'));
  assert.ok(!render('dropped','fuse','water').some(x=>x.mode==='floor'));
});

test('the hull plate, lamp carton, rubber belt and unknown pack swaps have different contacts',()=>{
  assert.ok(render('fitted','patch').some(x=>x.mode==='plate'));
  assert.ok(render('picked-up','bulbs').some(x=>x.mode==='carton'));
  assert.ok(!render('fitted','belt').some(x=>x.mode==='latch'));
  assert.ok(render('moved').every(x=>x.mode==='rub'));
});

test('only the radio crackles and only the pump puts weight behind the switch',()=>{
  assert.ok(render('signal-sent').some(x=>x.mode==='rub'));
  assert.ok(render('pump-started').some(x=>x.mode==='thud'));
  for(const kind of ['generator-stopped','pad-lights']) {
    assert.ok(!render(kind).some(x=>x.mode==='thud'||x.mode==='rub'));
  }
});
