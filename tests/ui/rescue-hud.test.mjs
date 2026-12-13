import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const {createRescueHud}=await import('../../game/ui/rescue-hud.ts');
const {defaults}=await import('../../game/core/settings.ts');

test('pending confirmation never shows success and a broken hold offers a fresh start',t=>{
  const before=Object.getOwnPropertyDescriptor(globalThis,'document');
  const element=()=>({style:{},classList:{toggle(){}},setAttribute(){},append(...nodes){this.children=nodes;},remove(){}});
  Object.defineProperty(globalThis,'document',{value:{createElement:element},configurable:true});
  t.after(()=>{if(before)Object.defineProperty(globalThis,'document',before);else delete globalThis.document;});
  let panel;
  const hud=createRescueHud({appendChild:e=>{panel=e;}},defaults());
  const [,prompt,fill]=panel.children;
  const subject={id:'guest',slot:1,until:97,serial:4};
  const frame=(now,start)=>hud.show({...subject,help:start===undefined?undefined:{by:'me',start}},now,'me',1,true,1);
  frame(8.5,7);assert.equal(fill.style.transform,'scaleX(0.5)');
  frame(10.16,7);assert.equal(fill.style.transform,'scaleX(0.96)');
  assert.match(prompt.textContent,/Hold \[E\].*Confirming/);
  frame(10.27);assert.ok(fill.hidden);assert.match(prompt.textContent,/Hold \[E\].*Restart/);
  frame(10.7,10.5);assert.ok(!fill.hidden);assert.match(prompt.textContent,/Restarting/);
  frame(12,10.5);assert.equal(fill.style.transform,'scaleX(0.5)');
  assert.match(prompt.textContent,/Giving first aid/);
  hud.show(undefined,14,'me',0,false,0);assert.ok(panel.hidden);
  hud.dispose();
});
