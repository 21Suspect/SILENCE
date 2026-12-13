import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const {createRescueContacts} = await import('../../game/audio/rescue-contacts.ts');

const patient = (start=0,slot=1)=>({serial:slot+4,slot,help:{by:'friend',start}});

test('a short tap is silent and repeated cancellations cannot chatter the pouch',()=>{
  const track=createRescueContacts(), heard=[];
  for(let n=0;n<12;n++){
    const d=patient(n*.32);
    assert.equal(track.advance(d,n*.32+.191,true),undefined);
    const cue=track.advance(d,n*.32+.274,true);
    if(cue)heard.push(cue);
    assert.equal(track.advance({...d,help:undefined},n*.32+.29,true),undefined);
  }
  assert.deepEqual(heard,['unpack','unpack','unpack']);
});

test('the helper stops on local release and an observer never gets missed phases in a burst',()=>{
  const track=createRescueContacts(), d=patient();
  for(let i=0;i<40;i++)assert.equal(track.advance(d,.255+i*.024,false),undefined);
  assert.equal(track.advance(d,1.58,true),undefined);
  assert.equal(track.advance(d,1.84,true),'press');
  assert.equal(track.advance(d,1.81,true),undefined);
  assert.equal(track.advance(d,2.1,true),undefined);
  assert.equal(track.advance(d,3.01,true),undefined);
});

test('two hiker rescues stay independent and reconnects clear old contacts',()=>{
  const track=createRescueContacts(), a=patient(12,1),b=patient(12,2);
  assert.equal(track.advance(a,12.303,true),'unpack');
  assert.equal(track.advance(b,12.317,true),'unpack');
  assert.equal(track.advance(a,12.376,true),undefined);
  track.move(b,12.5);
  track.reset();
  assert.equal(track.advance(b,13.114,true),undefined);
  assert.equal(track.advance(a,12.29,true),'unpack');
});
