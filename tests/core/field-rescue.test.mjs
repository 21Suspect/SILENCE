import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const { createFieldRescue } = await import('../../game/core/field-rescue.ts');
const { freshRescue } = await import('../../game/sim/run/rescue.ts');

function guest(t) {
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'document');
  const element=()=>({append(){},appendChild(){},setAttribute(){},remove(){},classList:{toggle(){}},style:{}});
  Object.defineProperty(globalThis,'document',{value:{createElement:element},configurable:true});
  t.after(()=>{if(descriptor)Object.defineProperty(globalThis,'document',descriptor);else delete globalThis.document;});
  const me='stranded',channel={guest:true,me,ids:['local',me,'helper']};
  const peers=new Map([['helper',{x:-12,y:4,z:6,yaw:.7}]]);
  const sounds=[], contacts=[];
  let now=0;
  const rescue=createFieldRescue({
    channel,settings:{bindings:{ping:'KeyT',interact:'KeyE',drop:'KeyG',map:'KeyM'}},container:element(),crew:{},scene:new THREE.Scene(),collisions:{nearby:()=>[]},
    pose:id=>peers.get(id),audio:{rescueCue(kind,...args){sounds.push(kind);contacts.push([kind,...args]);}},note(){},now:()=>now,
  });
  t.after(rescue.dispose);
  const original={id:me,slot:1,serial:3,pose:{x:12,y:4,z:9},carrier:'helper',until:85};
  const frame={...freshRescue(),down:[original],version:3};
  rescue.receive(frame);
  return {rescue,channel,peers,sounds,contacts,original,frame,tick(t,held=false){now=t;rescue.frame(true,held,held);}};
}

test('the roster can precede the host drop without flashing the passenger back to the grab',t=>{
  const {rescue,channel,peers,sounds,original,frame}=guest(t);
  channel.ids=channel.ids.filter(id=>id!=='helper');
  rescue.roster();
  peers.clear();
  assert.deepEqual(rescue.location(rescue.mine()),{x:-12,y:4,z:6,yaw:.7});
  assert.equal(original.pose.x,12,'do not mutate a received snapshot');
  const safe={x:-12.5,y:4,z:5.7};
  rescue.receive({...frame,version:4,down:[{...original,carrier:undefined,pose:safe,serial:4}]});
  assert.deepEqual(rescue.location(rescue.mine()),safe);
  assert.deepEqual(sounds,['carry','drop']);
});

test('a guest accepts an unchanged rescue frame after reconnecting',t=>{
  const {rescue,frame}=guest(t);
  rescue.reset();assert.equal(rescue.mine(),undefined);
  rescue.receive(structuredClone(frame));
  assert.equal(rescue.mine().carrier,'helper');
});

test('a guest hears the shoulder, set-down and held first aid at the local animation times',t=>{
  const {rescue,contacts,original,frame,sounds,tick}=guest(t);
  tick(.25);tick(.46);tick(.47);
  assert.deepEqual(sounds,['carry','shoulder']);
  const lying={...original,carrier:undefined,pose:{x:-12.5,y:4,z:5.7},serial:4};
  rescue.receive({...frame,version:4,down:[lying]});
  tick(.91);assert.equal(sounds.at(-1),'drop');
  tick(1.09);assert.equal(sounds.at(-1),'settle');
  rescue.receive({...frame,version:5,down:[{...lying,help:{by:'helper',start:1.5}}]});
  for(let i=0;i<180;i++)tick(1.5+i/60);
  assert.deepEqual(sounds,['carry','shoulder','drop','settle','unpack','unwrap','press','fasten']);
  assert.ok(contacts.every(c=>c[4]===true));
  assert.deepEqual(contacts.at(-1),['fasten',-12.5,4.32,5.7,true]);
});

test('a new lift cancels the set-down and a paused observer never hears a backlog',t=>{
  const {rescue,sounds,frame,original,tick}=guest(t);
  tick(.19);
  rescue.receive({...frame,version:4,down:[{...original,serial:4,carrier:undefined}]});
  tick(.39);
  rescue.receive({...frame,version:5,down:[{...original,serial:5}]});
  tick(.81);
  tick(2);
  assert.deepEqual(sounds,['carry','drop','carry']);
});

test('a guest helper hears the kit up close until releasing it, while witnesses hear the other helper in place',t=>{
  const {rescue,channel,peers,contacts,frame,original,tick}=guest(t);
  peers.set(channel.me,{x:12,y:4,z:10,yaw:0});
  const patient={...original,id:'local',slot:0,serial:4,carrier:undefined};
  rescue.receive({...frame,version:4,down:[{...patient,help:{by:channel.me,start:1}}]});
  tick(1.3,true);
  assert.deepEqual(contacts.at(-1),['unpack',12,4.32,9,true]);
  // The host still thinks we're holding the key at the next contact.
  tick(1.88);
  assert.equal(contacts.at(-1)[0],'unpack');
  rescue.receive({...frame,version:5,down:[{...patient,help:{by:'helper',start:2.5}}]});
  tick(2.78);
  assert.deepEqual(contacts.at(-1),['unpack',12,4.32,9,false]);
});
