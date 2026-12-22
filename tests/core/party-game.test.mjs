import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { createPartyGame } = await import('../../game/core/party-game.ts');
const { initialState, applyAction } = await import('../../game/sim/objectives/objectives.ts');
const { createRescue } = await import('../../game/sim/run/rescue.ts');

const guest = 'p1234567890abcdef';
const p = { x: 10, y: 1, z: 2, yaw: .2, pitch: 0 };
function crew() {
  const members = new Map(), ids = ['local', guest];
  const add = id => {
    let events, state = initialState({ belt: { kind: 'belt', status: 'world', poi: 'logstack' }, wheel: { kind: 'wheel', status: 'world', poi: 'well' } });
    const output = [], sounds = [], observed = [], listeners = [], notes = [];
    const stats = { blocked: false, wake: 1, paused: false, hold: false, closed: false };
    const emit = e => { output.push(e); listeners.forEach(fn => fn(e)); };
    let door = { target: 0, barred: false, mid: p, id: 'door', placement: 'cabin' };
    const dispatch = action => { const result = applyAction(state, action); state = result.state; result.events.forEach(emit); };
    const game = createPartyGame({
      online: true, me: id, ids, guest: id !== 'local', hosting: id === 'local',
      listen: handlers => { events = handlers; },
      world: frame => stats.blocked ? false : members.get(guest).events.world(structuredClone(frame)),
      input: data => members.get('local').events.input(id, structuredClone(data)),
    }, {
      get objectiveState() { return state; },
      objectives: {
        subscribe: fn => listeners.push(fn), emit,
        dispatch,
        setState(s) { state = s; },
      },
      interaction: { position: () => p },
      doors: { get: () => door, set: (id, on) => { door.target = on ? 1 : 0; }, setBar: (id, on) => { door.barred = on; }, list: () => [door] },
      indoors: () => true,
    }, {
      pose: () => ({ ...p, torch:stats.hold }), heard: n => sounds.push(n), remoteSound() {}, note:m=>notes.push(m),
      roster:ids=>stats.roster?.(ids),incapacitatedAt:id=>stats.downed?.(id),
      disconnected:()=>{stats.closed=true;},
      host: () => ({ run: { day: 2 }, wake: stats.wake, body: { x: 40, warning: stats.warning }, hours: 10, paused: stats.paused }), receive: s => observed.push(s),
    });
    members.set(id, { game, get state() { return state; }, events, output, sounds, observed, door, dispatch, stats, notes });
    events.roster(ids);
    return members.get(id);
  };
  return [add('local'), add(guest)];
}

test('a fallen guest marks the actual landing or carrier, and cannot move, drive or take gear',()=>{
  const [host,peer]=crew();
  host.game.tick(0,true);peer.game.tick(0,true);
  const now={x:24,y:2,z:-18};
  host.stats.downed=id=>id===guest?now:undefined;
  peer.game.submit({type:'pickup',item:'belt'});
  assert.equal(host.state.items.belt.holder,undefined);
  peer.game.ping(p);
  assert.equal(host.game.mark,undefined,'never mark the original grab after being carried away');
  host.events.input(guest,{pose:{...p,x:-54,torch:true,bike:true},ping:{x:23,z:-17}});
  const {x,y,z,torch,bike}=host.game.others.get(guest);
  assert.deepEqual({x,y,z},now);assert.equal(torch,false);assert.equal(bike,false);
  host.game.tick(100,true);
  assert.deepEqual(peer.game.mark,{x:24,z:-18,by:guest});
});

for(const loss of ['guest disconnect','host connection lost'])test(loss+' sets the passenger down at the last carrier position',()=>{
  const [host,carrier]=crew();
  host.game.tick(0,true);carrier.game.tick(0,true);
  const rescue=createRescue({
    pose:id=>id===guest?host.game.others.get(id):p,visible:()=>true,cue(){},
    placement:rider=>({x:rider.x+.7,y:rider.y,z:rider.z}),
  });
  host.stats.roster=ids=>rescue.roster(ids);
  rescue.down('local',0,p,0);
  const serial=rescue.fallen('local').serial;
  assert.equal(rescue.request(guest,{kind:'carry',serial}),true);
  host.events.input(guest,{pose:{...p,x:-9,y:2,z:5}});
  if(loss==='guest disconnect')host.events.roster(['local']);else host.events.closed('Disconnected');
  assert.equal(host.game.others.size,0);
  const landing=rescue.fallen('local');
  assert.equal(landing.carrier,undefined);
  assert.deepEqual(landing.pose,{x:-8.3,y:2,z:5});
});

test('two game clients converge on gear, doors, a ping, the Listener, a wake-up and blocked actions', () => {
  const [a, b] = crew();
  a.game.tick(0, true); b.game.tick(0, true);
  assert.equal(b.game.waiting, false);
  assert.equal(b.observed[0].wake, 1); assert.equal(b.observed[0].body.x, 40);
  b.game.submit({ type: 'pickup', item: 'belt' });
  assert.equal(a.state.items.belt.holder, guest);
  a.stats.warning=true;
  a.game.tick(100, true); assert.deepEqual(b.state, a.state);
  assert.equal(b.game.snapshot.body.warning,true,'pre-grab warning reaches the guest');
  delete a.stats.warning;
  assert.equal(b.output.filter(e => e.type === 'picked-up').length, 1);
  b.game.door({ id: 'door', open: true });
  b.game.ping({ x: 11, z: 15 });
  b.game.sound({ x: 10, z: 1, source: 'footstep', loudness: .4, hiker: 'local' });
  a.game.tick(200, true);
  assert.equal(b.game.snapshot.body.warning,undefined);
  assert.equal(b.door.target, 1); assert.equal(b.game.mark.by, guest);
  assert.ok(a.notes.some(n=>n.includes('marked')));
  assert.ok(a.sounds.some(n => n.source === 'footstep' && n.hiker === guest));
  assert.deepEqual(b.output.filter(e=>e.type==='noise').map(e=>e.source),['door'],'own door sounds once and the predicted footstep never echoes');
  b.game.submit({ type: 'fit', part: 'belt' });
  b.game.submit({ type: 'start-pump' });
  b.game.submit({ type: 'pickup', item: 'wheel' });
  b.game.submit({ type: 'fit', part: 'wheel' });
  b.game.submit({ type: 'time', hours: 10 });
  assert.equal(a.state.clock, 0);
  b.game.submit({ type: 'leave-mine' }); assert.notEqual(a.state.phase, 'escaped');
  a.events.input(guest, { pose: { ...p, yaw: Infinity } });
  a.events.input(guest, { pose: p, sound: { x: 10, z: 1, source: 'outboard', loudness: 20 } });
  assert.ok(!a.sounds.some(n => n.source === 'outboard'));
  a.events.roster(['local']);
  assert.ok(!a.game.others.has(guest));
});

test('host accepts only an earned escape and both guests and host finish in the same state', () => {
  const [a, b] = crew();
  a.game.tick(0, true); b.game.tick(0, true);
  b.game.submit({ type: 'pickup', item: 'belt' });
  b.game.submit({ type: 'fit', part: 'belt' });
  b.game.submit({ type: 'start-pump' });
  b.game.submit({ type: 'pickup', item: 'wheel' });
  b.game.submit({ type: 'fit', part: 'wheel' });
  a.dispatch({ type: 'time', hours: 10 });
  b.game.submit({ type: 'leave-mine' });
  a.game.tick(120, true);
  assert.deepEqual(b.state, a.state); assert.equal(b.state.phase, 'escaped');
  assert.equal(b.state.repairs.exit, 'mine'); assert.equal(b.output.at(-1).type, 'escaped');
  b.events.closed('Host left');
  assert.equal(b.game.waiting,false);
  assert.equal(b.stats.closed,false,'the ending card should survive the host leaving');
});

test('a late or reconnecting guest waits through deltas and old rosters without replaying missed events', () => {
  const [a,b]=crew();
  const late={run:{day:1},wake:1,body:{x:40},hours:7,paused:false,members:[['local',p]],doors:[]};
  b.events.world(late);
  b.events.world({...late,objectives:initialState()});
  assert.equal(b.observed.length,0);
  assert.equal(b.game.waiting,true);
  a.dispatch({type:'pickup',player:'local',item:'belt'});
  a.game.tick(0,true);
  assert.equal(b.game.waiting,false);
  assert.deepEqual(b.state,a.state);
  assert.deepEqual(b.output,[]);
  b.events.closed('Connection lost');
  b.events.world(late);
  assert.equal(b.game.waiting,true);
  a.game.tick(90,true);
  assert.equal(b.game.waiting,true);
  a.game.tick(510,true);
  assert.equal(b.game.waiting,false);
});

test('frozen frames do not hold the beam, and actions from before dawn are ignored', () => {
  const [a,b]=crew();
  a.game.tick(0,true);
  b.stats.hold=true;
  b.game.tick(0,true);
  assert.equal(a.game.others.get(guest).torch,true);
  b.game.tick(40,false);
  assert.equal(a.game.others.get(guest).torch,false);
  b.game.tick(80,true);
  a.game.tick(performance.now()+3000,true);
  assert.equal(a.game.others.get(guest).torch,false);
  a.stats.wake++;
  a.game.tick(performance.now()+3500,true);
  const take={type:'pickup',item:'wheel'};
  a.events.input(guest,{pose:p,wake:1,action:take});
  assert.equal(a.state.items.wheel.status,'world');
  b.game.submit(take);
  assert.equal(a.state.items.wheel.holder,guest);
});

test('an interaction that crosses a menu pause cannot change the run', () => {
  const [a,b]=crew();
  a.game.tick(0,true);
  b.game.tick(0,true);
  a.stats.paused=true;a.game.tick(50,false);
  assert.ok(b.game.waiting);
  b.game.submit({type:'pickup',item:'belt'});
  assert.equal(a.state.items.belt.status,'world');
  a.stats.paused=false;a.game.tick(99,true);
  assert.equal(b.game.waiting,false);
  b.game.submit({type:'pickup',item:'belt'});
  assert.equal(a.state.items.belt.holder,guest);
});

test('two fast inventory actions cannot swap a different part into a drop', () => {
  const [a,b]=crew();
  a.game.tick(0,true); b.game.tick(0,true);
  b.game.submit({type:'pickup',item:'belt'});
  b.game.submit({type:'pickup',item:'wheel'});
  a.game.tick(100,true);
  b.game.submit({type:'move',from:'hand',to:0});
  b.game.submit({type:'drop',at:p});
  assert.equal(a.state.carrying[guest],'wheel');
  assert.equal(a.state.packs[guest][0],'belt');
  a.game.tick(200,true);
  b.game.submit({type:'drop',at:p});
  assert.equal(a.state.items.wheel.status,'world');
});

test('stalled sends retain accepted events and door changes until delivery', () => {
  const [a,b]=crew();
  a.game.tick(0,true);b.game.tick(0,true);
  a.game.tick(90,true);
  assert.deepEqual(b.observed.at(-1).doors,[],'steady frames omit unchanged doors');
  b.game.door({id:'door',open:true});
  b.game.submit({type:'pickup',item:'belt'});
  a.stats.blocked=true;a.game.tick(200,true);
  assert.equal(b.door.target,0);
  a.stats.blocked=false;a.game.tick(300,true);
  assert.equal(b.door.target,1);
  assert.deepEqual(b.state,a.state);
  a.game.tick(400,true);
  assert.equal(b.output.filter(e=>e.type==='picked-up').length,1);
});

test('a guest works a place job through the host, a late joiner hears of it, and the winding ratchet is bounded', () => {
  const [a, b] = crew();
  a.game.tick(0, true); b.game.tick(0, true);
  a.dispatch({ type: 'time', hours: 21 });
  b.game.submit({ type: 'ring-bell', from: { x: 0, z: 0 } });
  assert.equal(a.state.jobs.ringer, guest);
  a.game.tick(100, true);
  assert.deepEqual(b.state, a.state);
  assert.equal(b.output.filter(e => e.type === 'bell-rung').length, 1);
  b.game.submit({ type: 'ring-bell' });
  assert.equal(a.state.jobs.ringer, guest);
  assert.equal(a.output.filter(e => e.type === 'bell-rung').length, 1, 'once a day');
  b.game.sound({ x: 10, z: 1, source: 'siren-wind', loudness: 5, hiker: guest });
  assert.equal(a.sounds.find(n => n.source === 'siren-wind').loudness, .45);
  // A joiner's first snapshot carries the whole of it.
  const [, late] = crew();
  late.events.world({ run: { day: 2 }, wake: 1, body: { x: 40 }, hours: 21, paused: false, members: [], doors: [], objectives: JSON.parse(JSON.stringify(a.state)) });
  assert.deepEqual(late.state.jobs, a.state.jobs);
});
