import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { createRescue, inReach, RESCUE } = await import('../../../game/sim/run/rescue.ts');
const ground = { x:1, y:0, z:0, yaw:0 };
const ids = ['one','two','three','four'];
function crew() {
  const people = Object.fromEntries(ids.map(id => [id, { ...ground, z:1.55, pitch:-.5, bike:false }]));
  const events = [], conditions = { visible:true, safe:true };
  const host = createRescue({
    pose:id=>people[id], visible:()=>conditions.visible,
    placement:(p,drop)=>conditions.safe ? {x:p.x,y:p.y,z:p.z-(drop?.85:0)} : undefined,
    kit:(site,p)=>site==='ruin' && inReach(p,ground) ? ground : undefined,
    cue:e=>events.push(e),
  });
  const attend=(id,by,from,to)=>{
    const stamp=host.fallen(id)?.serial;
    for(let i=0;i<=(to-from)*10;i++) {const t=from+i/10;host.attend(by,stamp,t);host.step(t,ids);}
  };
  return { people,events,host,conditions,attend };
}

test('return at the final landing on the same day costs exactly one kit and grants brief protection',()=>{
  const {host,events,attend}=crew();
  host.down('one',0,ground,0);
  assert.equal(host.state.kits,1);
  assert.ok(host.protected('one',1));
  attend('one','two',1,3.9);
  assert.ok(host.fallen('one'));
  host.step(4,ids);
  assert.equal(host.fallen('one'),undefined);
  assert.equal(host.state.kits,0);
  assert.deepEqual(host.state.returned[0].at,{x:1,y:0,z:0});
  assert.ok(host.protected('one',4.1));
  assert.equal(host.protected('one',4+RESCUE.grace),false);
  assert.deepEqual(events.map(e=>e.kind),['down','revive']);
  host.down('one',0,ground,10);
  attend('one','two',11,15);
  assert.ok(host.fallen('one'));
  assert.equal(host.state.returned.length,0);
  assert.equal(host.step(100,ids),true);
});

test('release, an obstruction, backing off, a stale connection or switching patients cancels the hold',()=>{
  const {host,attend,conditions,people}=crew();
  host.down('one',1,ground,0);
  const a=host.fallen('one').serial;
  attend('one','two',1,3);
  host.attend('two',undefined,3.1);
  assert.equal(host.fallen('one').help,undefined);
  attend('one','two',4,6);
  conditions.visible=false;host.step(6.1,ids);
  assert.equal(host.fallen('one').help,undefined);
  conditions.visible=true;
  attend('one','two',7,9);
  people.two.z=10;host.step(9.1,ids);
  assert.equal(host.fallen('one').help,undefined);
  people.two.z=1;
  attend('one','two',10,12);
  host.step(14,ids);
  assert.equal(host.fallen('one').help,undefined);
  host.down('three',3,ground,15);
  host.attend('two',a,15);
  host.attend('two',host.fallen('three').serial,15.2);
  assert.equal(host.fallen('one').help,undefined);
  assert.equal(host.fallen('three').help.by,'two');
  assert.equal(host.state.kits,1);
});

test('confirmation grace cannot start a late hold or keep an unconfirmed hold alive indefinitely',()=>{
  for(const start of [87,87.05]){
    const {host}=crew();
    host.down('one',0,ground,0);
    const {serial}=host.fallen('one');
    let wipeAt;
    for(let i=0;i<80;i++){
      const now=start+i*.05;
      host.attend('two',serial,now,{attempt:1,seen:Math.min(now,89.95)});
      if(host.step(now,ids)){wipeAt=now;break;}
    }
    if(start===87)assert.ok(wipeAt>90&&wipeAt<90.8);
    else assert.equal(wipeAt,90);
    assert.equal(host.state.kits,1);
    assert.equal(host.state.returned.length,0);
  }
});

test('stale requests cannot grab a new fall, deposit a passenger twice or spend another hiker’s kit',()=>{
  const {host,events,attend}=crew();
  host.down('one',1,ground,0);
  const carry={kind:'carry',serial:host.fallen('one').serial};
  assert.ok(host.request('two',carry));
  assert.equal(host.request('three',carry),false);
  const drop={kind:'drop',serial:host.load('two').serial};
  assert.equal(host.request('one',drop),false);
  assert.equal(host.request('three',drop),false);
  attend('one','three',1,6);
  assert.ok(host.request('two',drop));
  assert.equal(host.request('two',drop),false);
  assert.equal(host.request('two',carry),false);
  assert.equal(host.fallen('one').until,RESCUE.window);
  assert.deepEqual(events.map(e=>e.kind),['down','carry','drop']);
  attend('one','three',7,10);
  assert.deepEqual(host.state.returned[0].at,{x:1,y:0,z:1.55-.85});
  assert.equal(host.state.kits,0);
});

test('multiple teams can carry at once but cannot form a chain, self-revive or ride away',()=>{
  const {host,people,conditions}=crew();
  host.down('one',0,ground,1);
  host.down('three',2,ground,2);
  const a={kind:'carry',serial:host.fallen('one').serial};
  const b={kind:'carry',serial:host.fallen('three').serial};
  assert.ok(!host.request('one',a)&&!host.request('three',a));
  people.two.bike=true;
  assert.ok(!host.request('two',a));people.two.bike=false;
  people.two.y=5;assert.ok(!host.request('two',a));people.two.y=0;
  people.two.yaw=Math.PI;assert.ok(!host.request('two',a));people.two.yaw=0;
  assert.ok(host.request('two',a));
  assert.ok(!host.request('two',b));
  assert.ok(host.request('four',b));
  conditions.safe=false;
  assert.ok(!host.request('two',{kind:'drop',serial:host.load('two').serial}));
  host.interrupt('two');
  assert.equal(host.fallen('one').carrier,undefined);
  assert.equal(host.fallen('three').carrier,'four');
  host.roster(['one','two','three']);
  assert.equal(host.fallen('three').carrier,undefined);
  assert.equal(host.step(6,['one','three']),true);
  host.reset();assert.equal(host.state.down.length,0);
});

test('pouches are single-use, shared and retained across dawn, simultaneous revives cannot double spend',()=>{
  const {host,people}=crew();
  const r={kind:'kit',site:'ruin'};
  people.two.x=20;assert.equal(host.request('two',r),false);
  people.two.x=1;assert.equal(host.request('two',{...r,site:'bogus'}),false);
  host.down('one',0,ground,0);host.down('three',2,ground,0);
  for(let i=0;i<=31;i++){
    host.attend('two',host.fallen('one')?.serial,i/10);
    host.attend('four',host.fallen('three')?.serial,i/10);
    host.step(i/10,ids);
  }
  assert.equal(host.state.kits,0);assert.equal(host.state.down.length,1);
  assert.ok(!host.request('three',r));
  assert.ok(host.request('two',r));assert.ok(!host.request('one',r));
  host.reset();
  assert.ok(!host.request('two',r));assert.equal(host.state.kits,1);
  assert.equal(host.state.returned.length,0);
});
