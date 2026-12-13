import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { createFieldHud } = await import('../../game/ui/field-hud.ts');
const { defaults, bindKey } = await import('../../game/core/settings.ts');

function fixture() {
  const elements = [];
  function node() {
    const n={style:{},textContent:'',appendChild(){},remove(){}};
    elements.push(n);
    return n;
  }
  const settings=defaults(), doc={createElement:node}, root={ownerDocument:doc,appendChild(){}};
  const field=createFieldHud(root,settings,false,{});
  const update=(patch={})=>field.update({
    dt:.03,now:100,breath:{held:false,left:0,recovering:0},capacity:8,threat:0,active:true,
    phase:'none',pin:0,left:0,listening:false,bike:false,online:false,cooldown:0,impact:0,hint:true,...patch,
  });
  return {settings,field,update,words:()=>elements.map(e=>e.textContent).join(' ')};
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

test('rescuers hear the warning without a competing tip to throw something',()=>{
  const {field,update,words}=fixture();
  update({threat:.3,listening:true});
  assert.match(field.message,/pebble/i);
  field.heard('clicks',0,5,0);
  update({threat:.3,listening:true,assisting:true});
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
