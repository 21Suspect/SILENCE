import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { goal, notebook, clockText, urgentPickup } = await import('../../../game/sim/objectives/guide.ts');
const { initialState, applyAction } = await import('../../../game/sim/objectives/objectives.ts');

test('a player sees the same needs regardless of the seed, distance or hiding place', () => {
  const read = (poi, x, route) => {
    const gear = kind => ({kind, status:'world', poi, poiId:poi, at:{x,z:-51}, inCase:poi});
    const state = initialState({cord:gear('cord'),patch:gear('patch'),belt:gear('belt'),wheel:gear('wheel')});
    return notebook({state,me:'a',route,torch:true,briefed:true});
  };
  for(const key of ['boat','mine','helicopter']){
    const near=read('well',0,key),far=read('ruin',501,key);
    assert.deepEqual(near,far);
    assert.deepEqual(Object.keys(near),['title','detail']);
    assert.doesNotMatch(JSON.stringify(near),/well|ruin|metres|coordinates|target|by trail/i);
  }
  assert.match(read('well',0,'boat').detail,/Starter cord.*Hull patch/);
  assert.match(read('well',0,'mine').detail,/Pump belt.*Valve wheel/);
  assert.equal(clockText(24.25), '00:15');
  for (const dawn of [30, 54, 78, 102]) assert.equal(clockText((dawn - 40 / 60) % 24), '05:20');
});

test('one next step follows the player from bed to boat, including a banked part and a route change', () => {
  const gear = kind => ({ kind, status: 'world', poi: 'cabin' });
  let state = initialState({ 'backpack-cabin': gear('backpack'), cord: gear('cord'), patch: gear('patch'), belt: gear('belt') });
  const next = (route = 'boat', torch = true) => goal({ state, route, torch, me: 'a', briefed: false, player: { x: 0, z: 0 },
    locate: id => ({ x: id.includes('patch') ? 30 : 100, z: 0 }), place: id => id });
  const doIt = (type, fields) => { state = applyAction(state, { type, player: 'a', ...fields }).state; };
  assert.equal(next().id, 'pickup:backpack-cabin');
  doIt('pickup', { item: 'backpack-cabin' });
  assert.equal(next('boat', false).id, 'flashlight');
  assert.equal(next().id, 'board');
  doIt('read-board');
  assert.equal(next().id, 'pickup:patch');
  doIt('pickup', { item: 'patch' });
  assert.equal(next().id, 'pickup:cord');
  doIt('deposit', { bank: 'chest' });
  doIt('pickup', { item: 'cord' });
  assert.equal(next().id, 'bank:chest:take');
  doIt('withdraw', { item: 'patch', bank: 'chest' });
  assert.equal(next('mine').id, 'pickup:belt');
  assert.equal(next().id, 'exit:stern');
  for (const part of ['cord', 'patch']) doIt('fit', { part });
  assert.equal(next().title, 'Start the outboard');
});

test('a full trip gathers fuses before returning, except near the box or without a pack', () => {
  let state = initialState();
  const next = (x, finalDay = false) => goal({ state, route: 'helicopter', torch: true, me: 'a', briefed: true, finalDay,
    player: { x, z: 0 }, locate: id => ({ x: id.startsWith('hut') ? 70 : 5, z: 0 }), place: id => id });
  const pick = item => { state = applyAction(state, { type: 'pickup', item, player: 'a' }).state; };
  pick('fuse-mine');
  assert.equal(next(0).id, 'hut:fusebox');
  pick('backpack-cabin');
  assert.equal(next(0).id, 'pickup:fuse-lookout');
  assert.equal(next(66).id, 'hut:fusebox');
  pick('fuse-lookout'); pick('fuse-logstack');
  assert.equal(next(0).id, 'hut:fusebox');
  assert.match(next(0, true).detail, /boat or the mine/);
});

test('the notebook keeps the player inside the lights until the doors can be used', () => {
  const state = initialState();
  state.clock = 29.5; state.signalBy = 'a'; state.phase = 'signalSent';
  state.pad = { lit: true, fuel: 1.5, cable: true, bulbs: true };
  state.helicopter = { status: 'inbound', arrives: 30, until: null, calls: 1 };
  const read = touchdown => notebook({ state, me: 'a', torch: true, route: 'helicopter', briefed: true, touchdown });
  assert.match(read(false).title, /inside the lit ring/i);
  state.clock = 30; state.helicopter.status = 'landed'; state.helicopter.until = 30.75;
  assert.equal(read(false).title, 'Helicopter descending');
  state.clock += 17 / 60;
  assert.deepEqual(read(true), { title: 'Board the helicopter', detail: '28s left' });
});

test('a live flight interrupts the corner only at the pad, without changing the open notebook', () => {
  const s=initialState();
  s.clock=29;
  s.helicopter={status:'inbound',arrives:30,until:null,calls:1};
  assert.equal(urgentPickup(s,12),false);
  s.clock=29.25;
  assert.equal(urgentPickup(s,12),true);
  assert.equal(urgentPickup(s,48),false);
  for(const status of ['circling','landed']){
    s.helicopter.status=status;
    assert.equal(urgentPickup(s,35),true);
    assert.equal(urgentPickup(s,36),false);
    assert.match(notebook({state:s,me:'a',route:'boat',briefed:true,torch:true}).title,/boat/i);
  }
  s.helicopter.status='gone';
  assert.equal(urgentPickup(s,5),false);
});

test('the last available flight still shows the nearest door on day five', () => {
  const state = initialState();
  state.clock = 102; state.pad.fuel = .4; state.helicopter = { status: 'landed', until: 102.75 };
  const guide = goal({ state, route: 'helicopter', torch: true, me: 'a', briefed: true, finalDay: true,
    player: { x: 2, z: 0 }, locate: id => ({ x: id.endsWith('right') ? 3 : -3, z: 0 }), place: id => id });
  assert.equal(guide.id, 'helicopter:right');
  assert.match(guide.detail, /24s left/);
});
