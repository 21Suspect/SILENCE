import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { goal, clockText, pickupAlert, planStatus, routeProgress, routeClue } = await import('../../../game/sim/objectives/guide.ts');
const { initialState, applyAction } = await import('../../../game/sim/objectives/objectives.ts');

test('a player sees the same needs regardless of the seed, distance or hiding place', () => {
  const read = (poi, x, route) => {
    const gear = kind => ({kind, status:'world', poi, poiId:poi, at:{x,z:-51}, inCase:poi});
    const state = initialState({cord:gear('cord'),patch:gear('patch'),belt:gear('belt'),wheel:gear('wheel')});
    return planStatus(state,route);
  };
  for(const key of ['boat','mine','helicopter']){
    const near=read('well',0,key),far=read('ruin',501,key);
    assert.deepEqual(near,far);
    assert.deepEqual(Object.keys(near),['title','detail']);
    assert.doesNotMatch(JSON.stringify(near),/well|ruin|metres|coordinates|target|by trail/i);
  }
  assert.match(read('well',0,'boat').detail,/Hull patch.*Starter cord/);
  assert.match(read('well',0,'mine').detail,/Pump belt.*Valve wheel/);
  assert.equal(clockText(24.25), '00:15');
  for (const dawn of [30, 54, 78, 102]) assert.equal(clockText((dawn - 40 / 60) % 24), '05:20');
});

test('part locations live on the checklist and only repairs change the standing plan', () => {
  const gear = (kind, inCase) => ({ kind, inCase, status:'world', poi:inCase });
  const state = initialState({cord:gear('cord','well'),patch:gear('patch','ruin'),belt:gear('belt','shrine'),wheel:gear('wheel','graves')});
  const read = (route = 'boat') => planStatus(state, route);
  const initial = read();
  state.searched=['well'];
  Object.assign(state.items.patch,{status:'banked',bank:'chest',inCase:undefined});
  assert.deepEqual(read(), initial);
  assert.deepEqual(routeProgress(state,'a','boat').map(row => row.state), ['Cabin chest','Open case','Needs repair']);
  Object.assign(state.repairs,{cord:true,patch:true});
  assert.equal(read().title, 'Boat repaired');
  assert.match(read().detail,/0\/3 pulls/);
  state.repairs.pulls=3;
  assert.equal(read().detail,'Engine running');
  Object.assign(state.repairs,{belt:true,drainedAt:state.clock+1});
  Object.assign(state.items.wheel,{status:'held',holder:'a'});
  state.carrying.a='wheel';
  assert.equal(read('mine').detail,'Valve wheel');
  state.repairs.wheel = true;
  assert.equal(read('mine').detail,'Pumping');
  state.clock += 1;
  assert.equal(read('mine').title,'Mine exit ready');
  Object.assign(state,{phase:'signalSent',signalBy:'a',pad:{bulbs:true,cable:true,fuel:1.5,lit:false},
    helicopter:{status:'inbound',arrives:30,until:null,calls:1}});
  assert.deepEqual(read('helicopter'), {title:'Dawn pickup',detail:'06:00  ·  Pad ready'});
  assert.equal(pickupAlert(state,10,false), undefined);
});

test('the diagnostic walker can target interactions from bed to boat, including a banked part and a route change', () => {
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

test('the local pickup alert waits for touchdown and shows the remaining boarding window', () => {
  const state = initialState();
  state.clock = 29.5; state.signalBy = 'a'; state.phase = 'signalSent';
  state.pad = { lit: true, fuel: 1.5, cable: true, bulbs: true };
  state.helicopter = { status: 'inbound', arrives: 30, until: null, calls: 1 };
  const read = touchdown => pickupAlert(state, 12, touchdown);
  assert.deepEqual(read(false), { title:'Helicopter inbound', detail:'Pad lights on  ·  30s to arrival' });
  state.clock = 30; state.helicopter.status = 'landed'; state.helicopter.until = 30.75;
  assert.equal(read(false).title, 'Helicopter descending');
  state.clock += 17 / 60;
  assert.deepEqual(read(true), { title: 'Board the helicopter', detail: '28s left' });
  state.pad.fuel = .25;
  assert.equal(read(true).detail, '15s left');
  state.phase = 'escaped';
  assert.equal(read(true), undefined);
});

test('a live flight interrupts the corner only at the pad, without changing the open notebook', () => {
  const s=initialState();
  s.clock=29;
  s.helicopter={status:'inbound',arrives:30,until:null,calls:1};
  assert.equal(pickupAlert(s,12,false),undefined);
  s.clock=29.25;
  assert.equal(pickupAlert(s,12,false).title,'Helicopter inbound');
  assert.equal(pickupAlert(s,48,false),undefined);
  for(const status of ['circling','landed']){
    s.helicopter.status=status;
    assert.match(pickupAlert(s,35,false).title,/Helicopter/);
    assert.equal(pickupAlert(s,36,false),undefined);
    assert.match(planStatus(s,'boat').title,/boat/i);
  }
  s.helicopter.status='gone';
  assert.equal(pickupAlert(s,5,false),undefined);
});

test('the last available flight still shows the nearest door on day five', () => {
  const state = initialState();
  state.clock = 102; state.pad.fuel = .4; state.helicopter = { status: 'landed', until: 102.75 };
  const guide = goal({ state, route: 'helicopter', torch: true, me: 'a', briefed: true, finalDay: true,
    player: { x: 2, z: 0 }, locate: id => ({ x: id.endsWith('right') ? 3 : -3, z: 0 }), place: id => id });
  assert.equal(guide.id, 'helicopter:right');
  assert.match(guide.detail, /24s left/);
});

const { salvage } = await import('../../../game/sim/run/salvage.ts');
const { POI_PLACEMENTS } = await import('../../../game/sim/world/world-layout.ts');
function act(state, type, fields) {
  const result = applyAction(state, { type, player:'a', ...fields });
  assert.notEqual(result.events[0]?.type, 'refused', JSON.stringify({ type, fields, events:result.events }));
  return result.state;
}

test('opening the board or picking up supplies never chooses a route', () => {
  let s = initialState({ ...initialState().items, ...salvage(POI_PLACEMENTS, 17) });
  const first = planStatus(s);
  assert.match(first.title, /Choose/);
  assert.match(first.detail, /map.*board/);
  s = act(s, 'pickup', { item:'backpack-cabin' });
  s = act(s, 'read-board');
  s = act(s, 'search', { site:'trailhead-board' });
  assert.deepEqual(planStatus(s), first);
});

test('the chosen repair stays put while the player explores and finds clues', () => {
  const baseline = initialState();
  for (const route of ['boat', 'mine', 'helicopter']) {
    const plan = planStatus(baseline, route);
    assert.deepEqual(Object.keys(plan), ['title', 'detail']);
    assert.doesNotMatch(JSON.stringify(plan), /waypoint|next|trailhead|tower|check |try |metres|here/i);
    for (let seed = 1; seed <= 40; seed++) {
      let s = initialState({ ...baseline.items, ...salvage(POI_PLACEMENTS, seed) });
      assert.deepEqual(planStatus(s, route), plan);
      for (const site of ['well', 'ruin', 'trailhead-board']) {
        s = act(s, 'search', { site });
        assert.deepEqual(planStatus(s, route), plan);
      }
    }
  }
});

test('a packing slip is recorded separately, without turning into a destination', () => {
  let s = initialState({ ...initialState().items, ...salvage(POI_PLACEMENTS, 7741) });
  assert.equal(routeClue(s,'boat'), undefined);
  const title = planStatus(s,'boat');
  for (const site of ['trailhead-board', 'ruin', 'well', 'watertower', 'logging-camp', 'pumphouse', 'shrine','graves']) {
    s = act(s,'search',{ site });
    if (routeClue(s,'boat')) break;
  }
  assert.ok(routeClue(s,'boat'));
  assert.deepEqual(planStatus(s,'boat'), title);
});

test('loose gear is only marked after a discovery, and the checklist follows storage, drops and repairs', () => {
  let s = initialState();
  const rows = known => routeProgress(s, 'a', 'helicopter', known);
  assert.equal(rows()[0].state,'Missing');
  assert.equal(rows({'fuse-mine':s.items['fuse-mine']})[0].state,'Spotted');
  s = act(s,'pickup',{ item:'fuse-mine' });
  assert.equal(rows()[0].state,'1 carried');
  s = act(s,'deposit',{ bank:'chest' });
  assert.equal(rows()[0].state,'Cabin chest');
  s = act(s,'withdraw',{ bank:'chest', item:'fuse-mine' });
  s = act(s,'drop',{ at:{x:4,y:0,z:7} });
  assert.equal(rows()[0].state,'Dropped');
  for (const [slot, item] of ['fuse-mine','fuse-lookout','fuse-logstack'].entries()) {
    s = act(s, 'pickup', { item });
    s = act(s, 'insert-fuse', { slot });
  }
  assert.equal(rows()[0].state,'Fitted');
  assert.equal(rows()[0].done,true);
});

test('the checklist distinguishes discoveries from completed work, including a friend’s pickups', () => {
  let s = initialState(salvage(POI_PLACEMENTS, 12));
  const rows = () => routeProgress(s, 'a', 'boat');
  assert.deepEqual(rows()[0], { label:'Hull patch', state:'Missing', done:false });
  for (const item of ['patch','cord']) {
    s = act(s, 'search', { site:s.items[item].inCase });
    assert.equal(rows()[item === 'patch' ? 0 : 1].state, 'Open case');
    s = act(s, 'pickup', { item, player:item === 'patch' ? 'b' : 'a' });
  }
  assert.deepEqual(rows().slice(0,2).map(row => row.state), ['With crew','Carried']);
  s = act(s, 'fit', { part:'cord' });
  assert.equal(planStatus(s,'boat').detail, 'Hull patch');
  s = act(s, 'fit', { part:'patch', player:'b' });
  assert.deepEqual(rows().map(row => row.state), ['Fitted','Fitted','Ready']);
});
