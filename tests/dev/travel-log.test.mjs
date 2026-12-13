import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTravelLog } from '../../game/dev/travel-log.ts';

test('movement between discoveries excludes pauses, work, reading and encounters', () => {
  const log = createTravelLog('me');
  let x = 0;
  const step = (mode, distance = 0, route = 'boat') => log.tick(1,{x:x+=distance, z:0},route,mode);
  step('walking');
  for(let i=0;i<35;i++)step('walking',2);
  log.event({type:'picked-up',kind:'cord',player:'other'});
  for(let i=0;i<10;i++)step('reading');
  for(let i=0;i<30;i++)step('riding',7);
  log.event({type:'case-opened',found:'patch',player:'me'});
  step('working'); step('walking',2);
  step('danger',2); step('walking',1);
  step('away',500); step('walking',123);
  step('walking',1); step('walking',2,'mine');
  const r = log.report();
  assert.equal(r.longWalks.length,1);
  assert.deepEqual(r.longWalks[0],{route:'boat',start:'Start',end:'Found patch',from:{x:0,z:0},to:{x:280,z:0},travelSeconds:65,metres:280});
  assert.deepEqual(r.totals,{walking:39,riding:30,reading:10,danger:1,working:1,stationary:2,metres:288});
  assert.equal(r.legs.at(-1).route,'mine');
  assert.equal(r.legs.at(-1).metres,2);
  assert.ok(r.legs.some(l=>l.end==='Listener close'));
  log.reset();
  assert.equal(log.report().legs.length,0);
  assert.equal(log.report().totals.metres,0);
});

test('a teleport splits a leg without awarding a hundred metres or extra travel seconds',()=>{
  const log=createTravelLog('me');
  for(const z of [0,1.8,101.8,103.6]) log.tick(1,{x:1,z},'boat','walking');
  assert.deepEqual(log.report().legs.map(l=>[l.travelSeconds,l.metres]), [[1,1.8],[1,1.8]]);
  assert.equal(log.report().totals.metres,3.6);
});
