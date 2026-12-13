import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { applyAction, initialState, draining, drained, STARTER_SECONDS, PUMP_HOURS, nextDawn, rewindClock } = await import('../../../game/sim/objectives/objectives.ts');

test('developer rewind preserves work timers and the next natural dawn without letting ordinary actions rewind',()=>{
  const s=initialState();
  s.clock=19.8;
  Object.assign(s.repairs,{patch:true,cord:true,pulls:1,lastPull:19.8,drainedAt:20.3});
  s.helicopter={status:'inbound',arrives:30,until:null,calls:1};
  const earlier=rewindClock(s,16);
  assert.equal(earlier.repairs.lastPull,16);assert.equal(earlier.repairs.drainedAt,16.5);
  assert.equal(earlier.helicopter.arrives,30);
  assert.equal(s.clock,19.8);assert.equal(s.repairs.lastPull,19.8);
  const ready=applyAction(earlier,{type:'time',hours:16+STARTER_SECONDS/60}).state;
  assert.equal(applyAction(ready,{type:'pull-outboard',player:'local'}).state.repairs.pulls,2);
  assert.equal(applyAction(s,{type:'time',hours:16}).state,s);
  assert.equal(rewindClock(s,3).helicopter.arrives,6);
  s.helicopter={status:'landed',arrives:19.5,until:20.3,calls:1};
  assert.equal(rewindClock(s,6).helicopter.until,6.5);
});

function run() {
  let s = initialState(Object.fromEntries(['patch', 'cord', 'belt', 'wheel', 'backpack', 'jerry'].map(kind => [kind, { kind, status: 'world', poi: 'camp' }])));
  return {
    get state() { return s; },
    act(type, data = {}, player = 'a') {
      const r = applyAction(s, { type, player, ...data });
      s = r.state;
      return r.events.map(e => e.type);
    },
  };
}

test('only the first successful cord pickup can trip the trailhead bell', () => {
  for (const quiet of [true, false]) {
    const seed = initialState({ cord: { kind: 'cord', status: 'world', poi: 'noticeboard', at: { x: 7, z: -13 }, bell: true } });
    const pickup = (s, player) => applyAction(s, { type: 'pickup', item: 'cord', player, quiet });
    const first = pickup(seed, 'a');
    assert.equal(first.events.find(e => e.type === 'rescue-bell').quiet, quiet);
    const noise = first.events.find(e => e.type === 'noise');
    assert.deepEqual([noise.x, noise.z], [7, -13]);
    assert.equal(noise.loudness, quiet ? .06 : 20);
    assert.equal(seed.items.cord.bell, true);
    assert.ok(!first.state.items.cord.bell);
    assert.deepEqual(pickup(first.state, 'b').events.map(e => e.type), ['refused']);
    const dropped = applyAction(first.state, { type: 'drop', player: 'a', at: { x: 10, y: 1, z: -7 } });
    assert.deepEqual(pickup(dropped.state, 'b').events.map(e => e.type), ['picked-up', 'noise']);
  }
});

test('boat repairs can be split up, pulls have a cooldown, and a win locks all exits', () => {
  const g = run();
  assert.deepEqual(g.act('cast-off'), ['refused']);
  assert.deepEqual(g.act('pull-outboard'), ['refused']);
  for (const [part, player] of [['cord', 'a'], ['patch', 'b']]) {
    g.act('pickup', { item: part }, player);
    assert.deepEqual(g.act('fit', { part }, player), ['fitted', 'noise']);
    assert.deepEqual(g.act('fit', { part }, player), ['refused']);
    assert.equal(g.state.items[part].status, 'used');
  }
  for (let i = 0; i < 3; i++) {
    g.act('time', { hours: 10 + i * STARTER_SECONDS / 60 });
    assert.deepEqual(g.act('pull-outboard'), ['outboard', 'noise']);
    assert.deepEqual(g.act('pull-outboard'), ['refused']);
  }
  assert.deepEqual(g.act('cast-off'), ['escaped']);
  assert.equal(g.state.repairs.exit, 'boat');
  assert.deepEqual(g.act('board'), ['refused']);
  assert.deepEqual(g.act('start-pump'), ['refused']);
});

test('the pump can drain while the wheel is in a pack, including across midnight', () => {
  const g = run();
  g.act('time', { hours: 23 });
  assert.deepEqual(g.act('start-pump'), ['refused']);
  for (const item of ['backpack', 'patch', 'wheel', 'belt']) g.act('pickup', { item });
  assert.deepEqual(g.act('fit', { part: 'belt' }), ['fitted', 'noise']);
  assert.deepEqual(g.act('start-pump'), ['pump-started', 'noise']);
  assert.ok(draining(g.state));
  assert.deepEqual(g.act('start-pump'), ['refused']);
  assert.deepEqual(g.act('leave-mine'), ['refused']);
  assert.deepEqual(g.act('time', { hours: 23 + PUMP_HOURS }), ['drained']);
  assert.deepEqual(g.act('time', { hours: 30 }), []);
  assert.ok(drained(g.state));
  assert.deepEqual(g.act('leave-mine'), ['refused']);
  g.act('fit', { part: 'wheel' });
  assert.deepEqual(g.act('leave-mine'), ['escaped']);
  assert.equal(g.state.repairs.exit, 'mine');
  assert.equal(g.state.carrying.a, 'patch');
  assert.deepEqual(JSON.parse(JSON.stringify(g.state)), g.state);
});

test('the watch skips empty waiting and leaves time for approach and boarding on one tank', async () => {
  const { watchUntil, PAD_FUEL_HOURS } = await import('../../../game/sim/objectives/objectives.ts');
  const s = initialState(); s.clock = 16;
  assert.equal(watchUntil(s), undefined);
  s.phase = 'signalSent'; s.signalBy = 'local';
  s.helicopter = { status: 'inbound', calls: 1, arrives: nextDawn(s.clock), until: null };
  s.pad = { bulbs: true, cable: true, lit: false, fuel: PAD_FUEL_HOURS };
  const watch = watchUntil(s);
  const at = applyAction(s, { type: 'time', hours: watch }).state;
  assert.equal(watchUntil(at), undefined); assert.equal(at.pad.fuel, PAD_FUEL_HOURS);
  const lit = applyAction(at, { type: 'pad-lights', player: 'local' }).state;
  const landed = applyAction(lit, { type: 'time', hours: watch + 60 / 60 }).state;
  assert.equal(landed.helicopter.status, 'landed');
  assert.equal(applyAction(landed, { type: 'board', player: 'local' }).state.repairs.exit, 'helicopter');
});

test('time leaves collectible data alone until a dry tank requires a replacement can', () => {
  const g = run(), fresh = g.state;
  g.act('time', { hours: 7 });
  assert.equal(g.state.items, fresh.items);
  g.act('pickup', { item: 'jerry' });
  g.act('refuel');
  g.act('pull-start');
  const before = g.state;
  g.act('time', { hours: nextDawn(7) });
  assert.equal(g.state.items.jerry.status, 'world');
  assert.equal(before.items.jerry.status, 'used');
  assert.deepEqual(g.act('pickup', { item: 'jerry' }), ['picked-up', 'noise']);
});

test('a late relay top-up and shutting down the lamps with a few seconds left do not strand the crew', () => {
  const fuel = () => ({ kind: 'jerry', status: 'world', poi: 'camp' });
  let state = initialState({ one: fuel(), two: fuel() });
  state.pad.bulbs = state.pad.cable = true;
  const act = (type, data) => {
    const r = applyAction(state, { type, player: 'a', ...data });
    assert.ok(!r.events.some(e => e.type === 'refused'), type); state = r.state;
  };
  const spare = () => Object.keys(state.items).filter(k => state.items[k].status === 'world');
  act('pickup', { item: 'one' }); act('refuel'); act('pull-start'); act('time', { hours: 3.6 });
  act('pickup', { item: 'two' }); act('refuel'); act('stop-generator');
  assert.equal(spare().length, 1);
  act('pickup', { item: spare()[0] }); act('pad-refuel');
  assert.equal(spare().length, 0);
  act('pad-lights', { on: true }); act('time', { hours: 5 }); act('pad-lights', { on: false });
  assert.ok(state.pad.fuel > 0 && state.pad.fuel < .5);
  assert.equal(spare().length, 1);
  act('pickup', { item: spare()[0] }); act('pad-refuel');
  assert.equal(state.pad.fuel, 1.5);
});
