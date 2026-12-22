import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { JOBS, jobDay, jobReady, jobsSounding, sirenState, listenerReport, lookoutCases } = await import('../../../game/sim/run/place-jobs.ts');
const { applyAction, initialState, rewindClock } = await import('../../../game/sim/objectives/objectives.ts');
const { guestAction } = await import('../../../game/sim/run/party.ts');
const { NOISE } = await import('../../../game/sim/noise/noise-scale.ts');

const hiker = 'p1234567890abcdef';
const at = clock => ({ ...initialState(), clock });
const step = (state, action) => applyAction(state, action);
/** The run's clock moving on by `seconds` of play, in half-second steps as objectives-runtime sends it. */
function play(state, seconds) {
  const events = [];
  for (let s = 0; s < seconds; s += .5) { const r = step(state, { type: 'time', hours: state.clock + .5 / 60 }); state = r.state; events.push(...r.events); }
  return { state, events };
}
const noises = events => events.filter(e => e.type === 'noise');

test('days turn at dawn, not at midnight, and each job works once between dawns', () => {
  assert.equal(jobDay(23), jobDay(29.9));
  assert.notEqual(jobDay(29.9), jobDay(30.1));
  for (const type of ['ring-bell', 'wind-siren', 'sight-finder']) {
    const action = { type, player: hiker, ...(type === 'sight-finder' ? { from: { x: 0, z: 0 }, sites: [] } : {}) };
    let r = step(at(21), action);
    assert.equal(r.events[0].type, { 'ring-bell': 'bell-rung', 'wind-siren': 'siren-wound', 'sight-finder': 'sighted' }[type]);
    const later = play(r.state, 60).state;
    const again = step(later, action);
    assert.equal(again.events[0].type, 'refused', type);
    assert.equal(again.state, later);
    // Past midnight it is still the same night.
    assert.equal(step({ ...later, clock: 24 + 5.9 }, action).events[0].type, 'refused');
    r = step({ ...later, clock: 24 + 6.01 }, action);
    assert.notEqual(r.events[0].type, 'refused', type + ' works again after dawn');
  }
});

test('the bell tolls five times over ten seconds, each heard by the whole island at the chapel', () => {
  let { state, events } = step(at(20), { type: 'ring-bell', player: hiker, at: { x: 4, z: -9 } });
  assert.equal(noises(events).length, 1);
  const rest = play(JSON.parse(JSON.stringify(state)), 30);
  const all = [...noises(events), ...noises(rest.events)];
  assert.equal(all.length, JOBS.bell.tolls);
  for (const n of all) {
    assert.equal(n.loudness, NOISE.island); assert.equal(n.source, 'chapel-bell'); assert.equal(n.poi, 'chapel');
    assert.equal(n.x, 4); assert.equal(n.z, -9); assert.equal(n.hiker, hiker); assert.ok(!n.sustained);
  }
  assert.equal(rest.state.jobs.tolls, JOBS.bell.tolls);
  assert.ok(!jobsSounding(rest.state.jobs, rest.state.clock));
  // The tolls come one at a time, about 2.4 s apart.
  let s = state, when = [];
  for (let i = 0; i < 40; i++) { const r = play(s, .5); s = r.state; if (noises(r.events).length) { assert.equal(noises(r.events).length, 1); when.push((s.clock - 20) * 60); } }
  assert.equal(when.length, 4);
  when.forEach((t, k) => assert.ok(Math.abs(t - (k + 1) * JOBS.bell.gap) <= .51, `toll ${k + 2} at ${t}`));
});

test('a night skipped in one step drops the tolls rather than sounding them at dawn', () => {
  const rung = step(at(20), { type: 'ring-bell', player: hiker }).state;
  const r = step(rung, { type: 'time', hours: 30 });
  assert.equal(noises(r.events).length, 0);
  assert.equal(r.state.jobs.tolls, JOBS.bell.tolls);
});

test('the siren is silent for twelve seconds, wails for twenty-five and then stops', () => {
  let s = step(at(20), { type: 'wind-siren', player: hiker }).state;
  const state = () => sirenState(s.jobs, s.clock);
  assert.equal(state().wailing, false);
  assert.ok(jobsSounding(s.jobs, s.clock), 'the clock keeps real time while it is armed');
  s = play(s, 11.5).state; assert.equal(state().wailing, false);
  s = play(s, .5).state; assert.equal(state().wailing, true);
  assert.ok(Math.abs(state().seconds - 12) < .01);
  s = play(s, 24.5).state; assert.equal(state().wailing, true);
  s = play(s, .5).state; assert.equal(state(), undefined);
  assert.ok(!jobsSounding(s.jobs, s.clock));
  assert.ok(!jobReady(s.jobs, 'siren', s.clock));
  assert.ok(jobReady(s.jobs, 'siren', 30.01));
});

const sites = [['ruin', 100, 0], ['well', 0, 250], ['graves', -321, 0], ['shrine', 50, 50], ['pumphouse', 0, -200]].map(([id, x, z]) => ({ id, x, z }));
const from = { x: 0, z: 0 };

test('the lookout rings the three nearest unopened cases within 320 m, and never what is in them', () => {
  assert.deepEqual(lookoutCases(sites, from, [], []), ['shrine', 'ruin', 'pumphouse']);
  assert.deepEqual(lookoutCases(sites, from, ['shrine'], []), ['ruin', 'pumphouse', 'well']);
  assert.deepEqual(lookoutCases(sites, from, ['shrine'], ['ruin', 'pumphouse']), ['well']);
  assert.deepEqual(lookoutCases(sites, { x: 600, z: 0 }, [], []), []);
  const state = { ...at(12), searched: ['ruin'] };
  const r = step(state, { type: 'sight-finder', player: hiker, from, sites, listener: { x: 0, z: -400 } });
  assert.deepEqual(r.state.jobs.seen, ['shrine', 'pumphouse', 'well']);
  assert.deepEqual(r.events, [{ type: 'sighted', player: hiker, found: ['shrine', 'pumphouse', 'well'] }], 'by day it says nothing of the Listener');
  assert.deepEqual(r.state.items, state.items, 'no gear is touched or named');
  // The next day it adds to what was marked before.
  const next = step({ ...r.state, clock: 36 }, { type: 'sight-finder', player: hiker, from, sites });
  assert.deepEqual(next.state.jobs.seen, ['shrine', 'pumphouse', 'well']);
  assert.deepEqual(next.events[0].found, []);
});

test('at night the lookout names the Listener by compass point and near or far', () => {
  const report = (x, z) => step(at(22), { type: 'sight-finder', player: hiker, from, sites, listener: { x, z } }).events[0].report;
  assert.deepEqual(report(-300, -300), { bearing: 'north-west', range: 'far' });
  assert.deepEqual(report(100, 0), { bearing: 'east', range: 'near' });
  assert.deepEqual(report(0, 149), { bearing: 'south', range: 'near' });
  assert.equal(listenerReport(from, { x: 0, z: -10 }).bearing, 'north');
  assert.equal(listenerReport(from, { x: -10, z: 1 }).bearing, 'west');
  assert.equal(step(at(22), { type: 'sight-finder', player: hiker, from, sites }).events[0].report, undefined, 'asleep, or not the host\'s to know');
  assert.equal(step(at(4), { type: 'sight-finder', player: hiker, from, sites, listener: { x: 1, z: 1 } }).events[0].report.range, 'near', 'before dawn is night');
});

test('a sighting without the host\'s facts is refused, so a bare request reveals nothing', () => {
  const r = step(at(22), { type: 'sight-finder', player: hiker });
  assert.equal(r.events[0].type, 'refused');
  assert.equal(r.state.jobs, undefined);
});

test('other actions keep the jobs, and a set-back clock takes their times with it', () => {
  const rung = step(at(30), { type: 'wind-siren', player: hiker }).state;
  const after = step(rung, { type: 'read-board', player: hiker }).state;
  assert.equal(after.jobs, rung.jobs);
  const back = rewindClock(after, 20);
  assert.equal(back.jobs.used.siren, 20);
  assert.ok(sirenState(back.jobs, back.clock));
  assert.equal(rung.jobs.used.siren, 30, 'the old state is untouched');
});

test('the host takes only the hiker from a guest and checks their reach to each thing', () => {
  const p = { x: 1, y: 1, z: 1, yaw: 0, pitch: 0 };
  const here = { bell: { x: 1, y: 2.5, z: 2 }, siren: { x: 1, y: 2, z: 2 }, sight: { x: 1, y: 2.5, z: 2 } };
  const locate = id => here[id.slice(4)];
  for (const [type, id] of [['ring-bell', 'job:bell'], ['wind-siren', 'job:siren'], ['sight-finder', 'job:sight']]) {
    const sent = { type, player: 'local', at: { x: 9, z: 9 }, from, sites, listener: from };
    assert.deepEqual(guestAction(sent, hiker, p, locate, Math.random), { type, player: hiker });
    assert.equal(guestAction(sent, hiker, { ...p, z: 8 }, locate, Math.random), undefined);
    assert.equal(guestAction(sent, hiker, p, () => undefined, Math.random), undefined, id);
    assert.equal(guestAction(sent, hiker, { ...p, y: -12 }, locate, Math.random), undefined, 'not from the floor below');
  }
});
