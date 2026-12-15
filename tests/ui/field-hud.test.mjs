import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { createFieldHud } = await import('../../game/ui/field-hud.ts');
const { defaults, bindKey } = await import('../../game/core/settings.ts');

function fixture(touch=false) {
  const elements = [];
  function node() {
    const n={style:{},textContent:'',hidden:false,appendChild(){},remove(){}};
    elements.push(n);
    return n;
  }
  const settings=defaults(), doc={createElement:node}, root={ownerDocument:doc,appendChild(){}};
  const field=createFieldHud(root,settings,touch,{});
  const update=(patch={})=>field.update({
    dt:.03,now:100,breath:{held:false,left:0,recovering:0},capacity:8,threat:0,active:true,
    phase:'none',pin:0,left:0,listening:false,bike:false,online:false,pebbles:0,cooldown:0,impact:0,hint:true,...patch,
  });
  return {settings,field,update,elements,words:()=>elements.map(e=>e.textContent).join(' ')};
}

test('the close prompt follows bindings, changes during a hold, warns before a gasp and leaves the bike controls clear',()=>{
  const {field,settings,update,words}=fixture();
  bindKey(settings,'breath','KeyH');
  update({threat:.8});
  assert.match(field.message,/Hold \[H\]/);
  update({breath:{held:true,left:6,recovering:0}});
  assert.equal(field.message,'Breath held');
  update({breath:{held:true,left:1,recovering:0}});
  assert.match(field.message,/gasp/);
  update({breath:{held:false,left:0,recovering:3.9}});
  assert.match(field.message,/Gasp/);
  update({threat:.95,bike:true});
  assert.equal(field.message,'');assert.match(words(),/Dismount/);
  update({threat:.95,hint:false});
  assert.equal(field.message,'');
});

test('the bike explains reverse at a stop and quiet riding at speed, without hiding sound cues',()=>{
  const {field,settings,update,words}=fixture();
  bindKey(settings,'back','ArrowLeft');
  update({bike:true,bikeSpeed:0});
  assert.match(words(),/Hold \[Arrow left\] to reverse/);
  update({bike:true,bikeSpeed:3});
  assert.match(words(),/slowly on trails/);
  field.heard('clicks',0,5,0);
  update({bike:true,bikeSpeed:3});
  assert.match(words(),/Clicks · behind/);
  assert.doesNotMatch(words(),/trails|reverse/);
  update({bike:true,bikeSpeed:0,hint:false});
  assert.doesNotMatch(words(),/reverse/);
});

test('rescuers hear the warning without a competing tip to throw something',()=>{
  const {field,update,words}=fixture();
  update({threat:.3,listening:true,pebbles:1});
  assert.match(field.message,/pebble/i);
  field.heard('clicks',0,5,0);
  update({threat:.3,listening:true,pebbles:1,assisting:true});
  assert.equal(field.message,'');assert.match(words(),/Clicks · behind/);
  update({threat:.68,assisting:true});
  assert.equal(field.message,'');
  update({threat:.7,assisting:true,breath:{held:true,left:1,recovering:0}});
  assert.match(field.message,/gasp/);
});

test('the beam has distinct pin, recoil, release and resistance feedback',()=>{
  const {field,update}=fixture();
  update({pin:.4});assert.match(field.message,/beam/);
  update({phase:'slowing'});assert.match(field.message,/Pinned/);
  update({phase:'held',left:2});assert.match(field.message,/Pinned/);
  update({phase:'held',left:.6});assert.match(field.message,/breaking free/);
  update({phase:'starting'});assert.match(field.message,/resisted/);
});

test('a silent hunt has no direction caption and holding breath does not hide a footstep',()=>{
  const {field,update,words}=fixture();
  update({threat:.6,listening:true});
  assert.doesNotMatch(words(),/Clicks|behind|Movement/);
  field.heard('clicks',0,5,0);
  field.noise(.22);
  update({threat:.6,breath:{held:true,left:6,recovering:0}});
  assert.match(words(),/Clicks · behind/);
  assert.match(words(),/22 m/);
  update({dt:1.55,threat:.66});
  assert.doesNotMatch(words(),/Clicks|behind/);
});

test('the Listener hint only offers an available throw and respects the toss binding',()=>{
  const {field,settings,update}=fixture();
  const near={threat:.3,listening:true};
  update(near);
  assert.doesNotMatch(field.message,/pebble/i);
  update({...near,pebbles:1});
  assert.match(field.message,/\[R\].*pebble/i);
  bindKey(settings,'lure','KeyJ');
  update({...near,pebbles:1});
  assert.match(field.message,/\[J\].*pebble/i);
  update({...near,pebbles:1,cooldown:.5});
  assert.equal(field.message,'');
  update({...near,pebbles:0,cooldown:.5});
  assert.doesNotMatch(field.message,/pebble/i);
  update({pebbles:3});
  assert.equal(field.message,'');
});

test('the touch button shows the remaining stones even without hints and hides on the bike',()=>{
  const {field,update,elements}=fixture(true);
  update({pebbles:2,hint:false});
  const button=elements.find(e=>e.textContent==='Pebble · 2');
  assert.ok(button && !button.hidden);
  update({pebbles:1,threat:.3,listening:true});
  assert.match(field.message,/Tap Pebble/);
  assert.equal(button.textContent,'Pebble · 1');
  update({bike:true,pebbles:1});
  assert.equal(button.hidden,true);
  update({pebbles:0,threat:.3,listening:true});
  assert.equal(button.hidden,false);
  assert.equal(button.textContent,'Pebble · 0');
  assert.doesNotMatch(field.message,/pebble/i);
});
