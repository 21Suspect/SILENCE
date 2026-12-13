import test from 'node:test';
import assert from 'node:assert/strict';
import { createDepartureTrack, departureCue } from '../../game/audio/departure.ts';
import { fieldLevels } from '../../game/audio/field-mix.ts';

const gate={x:7,y:1,z:2},eye={x:5,y:1.55,z:2};
const frame=(escapeSeconds,exit='mine',escapeRide=true)=>({escapeSeconds,exit,escapeRide,gate});

test('only a confirmed local mine escape plays the bolt, swing, stop and tunnel walk',()=>{
  const move=createDepartureTrack(),heard=[];
  assert.equal(move({...frame(undefined),workId:'exit:gallery',workProgress:.99},eye),undefined);
  assert.equal(move(frame(0,null),eye),undefined);
  for(let n=0;n<360;n++){
    const cue=move(frame(n/60),eye).cue;
    if(cue)heard.push(cue);
    assert.equal(move(frame(n/60),eye).cue,undefined);
  }
  assert.deepEqual(heard,['bolt','hinge','drag','stop','step','step','step','step']);
  assert.equal(move(frame(6),eye).blackout,1);
  move({},eye);
  assert.equal(move(frame(0),eye).cue,'bolt');
  assert.equal(move(frame(2.59),eye).cue,undefined);
});

test('a remote win stays distant and reduced motion keeps the gate but skips the walk',()=>{
  const remote=createDepartureTrack(),local=createDepartureTrack();
  for(let n=0;n<200;n++) {
    const s=n/30;
    assert.equal(remote(frame(s,'mine',false),{x:80,y:0,z:0}).cue,undefined);
    const reduced=local(frame(s,'mine',false),eye);
    if(!n)assert.equal(reduced.cue,'bolt');
    assert.notEqual(reduced.cue,'step');
    if(s>=2.1)assert.equal(reduced.blackout,1);
  }
});

test('the outside recedes at the gate and birds fade behind the boat while the motor stays clear',()=>{
  const mix=(seconds,exit)=>fieldLevels({darkness:0,...createDepartureTrack()(frame(seconds,exit),eye)});
  const open=fieldLevels({darkness:0}),mine=mix(3,'mine'),boat=mix(3,'boat');
  assert.ok(mine.outside<open.outside*.25 && mine.airHz<600 && mine.reflections>open.reflections);
  assert.ok(boat.birdsDb<open.birdsDb-10 && boat.windHz<open.windHz/4);
  assert.equal(boat.machinery,open.machinery);
  assert.equal(boat.outside,open.outside);
  for(const exit of ['boat','mine']){
    assert.equal(mix(3.2,exit).master,open.master);
    assert.ok(mix(4.2,exit).master>0 && mix(4.2,exit).master<open.master);
    assert.equal(mix(5.4,exit).master,0);
  }
});

test('the striker and stop are separate and only the walk uses gravel',()=>{
  for(const cue of ['bolt','hinge','drag','stop','step']){
    const hits=[];
    const fx=Object.fromEntries(['hit','rub','thud','ground'].map(type=>[type,(...args)=>hits.push([type,...args])]));
    departureCue(fx,cue);
    assert.ok(hits.length>0&&hits.length<10);
    assert.equal(hits.some(([type,name])=>type==='ground'&&name==='gravel'),cue==='step');
    assert.equal(hits.some(([type])=>type==='thud'),!['hinge','drag'].includes(cue));
  }
});
