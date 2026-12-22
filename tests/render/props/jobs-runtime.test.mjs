import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const { createPlaceJobs, jobNote, JOB_SPOTS } = await import('../../../game/render/props/jobs-runtime.ts');
const { applyAction, initialState } = await import('../../../game/sim/objectives/objectives.ts');
const { POI_PLACEMENTS, placeLocal } = await import('../../../game/sim/world/world-layout.ts');
const { NOISE } = await import('../../../game/sim/noise/noise-scale.ts');

const places = ['chapel', 'watertower', 'lookout'].map(id => POI_PLACEMENTS.find(p => p.id === id));

function setup({ listener } = {}) {
  const scene = new THREE.Scene(), items = new Map(), heard = [], machines = [], noises = [];
  const interaction = {
    progress: 0, focused: undefined,
    register(item) { items.set(item.id, item); return () => items.delete(item.id); },
  };
  let state = { ...initialState(), clock: 21 };
  let jobs;
  const dispatch = action => {
    const r = applyAction(state, jobs.complete(action)); state = r.state; heard.push(...r.events); return r.events;
  };
  jobs = createPlaceJobs({
    scene, heightAt: () => 0, interaction, pois: { seats: () => places.map(p => ({ id: p.id, asset: p.asset, placement: p, ground: 0 })) },
    state: () => state, dispatch, setState: s => { state = s; }, me: 'local',
    noise: e => noises.push(e), onMachine: (id, at) => machines.push([id, !!at]), audio: () => undefined, listener,
  });
  const camera = new THREE.Vector3(places[1].x, 2, places[1].z);
  /** Play `seconds` as the engine does: the clock in half seconds, the runtime every tenth. */
  const play = seconds => {
    for (let i = 0; i < Math.round(seconds * 10); i++) {
      if (i % 5 === 4) state = applyAction(state, { type: 'time', hours: state.clock + .5 / 60 }).state;
      jobs.update(.1, camera, true);
    }
  };
  return { scene, items, interaction, jobs, heard, machines, noises, play, camera, get state() { return state; }, dispatch };
}

test('three prompts stand where their things do, and go once each job is spent', () => {
  const s = setup();
  assert.deepEqual([...s.items.keys()].sort(), ['job:bell', 'job:sight', 'job:siren']);
  const chapel = places[0], [rx, rz] = placeLocal(chapel, JOB_SPOTS.rope.x, JOB_SPOTS.rope.z);
  const bell = s.items.get('job:bell');
  assert.ok(Math.hypot(bell.position.x - rx, bell.position.z - rz) < .01);
  assert.ok(bell.position.y - JOB_SPOTS.rope.floor > 1.4 && bell.position.y - JOB_SPOTS.rope.floor < 2, 'a hand can reach the sally');
  assert.equal(s.items.get('job:siren').position.y > .9 && s.items.get('job:siren').position.y < 1.4, true);
  assert.ok(Math.abs(s.items.get('job:sight').position.y - 15.47) < .05, 'on the top platform, not below it');
  for (const item of s.items.values()) { assert.ok(item.keyOnly && item.enabled()); assert.ok(item.work().seconds > 0); }
  assert.equal(bell.work().verb, 'ring the bell');
  bell.activate();
  assert.equal(bell.work(), undefined);
  assert.equal(bell.label(), 'The bell has rung today');
  bell.activate();
  assert.equal(s.heard.filter(e => e.type === 'bell-rung').length, 1);
});

test('the host fills in where the tolls are heard and what the finder sees', () => {
  const s = setup({ listener: () => ({ x: places[2].x - 400, z: places[2].z - 400 }) });
  s.items.get('job:bell').activate();
  const toll = s.heard.find(e => e.type === 'noise'), chapel = places[0];
  const [x, z] = placeLocal(chapel, 0, JOB_SPOTS.tolls.z);
  assert.ok(Math.hypot(toll.x - x, toll.z - z) < .01);
  // Outside the front wall (5.2), so it searches there rather than laying siege.
  assert.ok(JOB_SPOTS.tolls.z > 5.9);
  s.items.get('job:sight').activate();
  const sighted = s.heard.find(e => e.type === 'sighted');
  assert.ok(sighted.found.length >= 1);
  assert.deepEqual(sighted.report, { bearing: 'north-west', range: 'far' });
  const marks = s.jobs.marks();
  assert.equal(marks.length, sighted.found.length);
  for (const m of marks) assert.ok(Math.hypot(m.x - places[2].x, m.z - places[2].z) <= 261);
  s.jobs.debug.reset(true);
  assert.equal(s.jobs.marks().length, 0);
  assert.ok(s.items.get('job:bell').work());
});

test('the siren is a running source only while it wails, and keeps the clock while it waits', () => {
  const s = setup();
  s.items.get('job:siren').activate();
  assert.ok(s.jobs.busy);
  assert.equal(s.items.get('job:siren').label(), 'The siren is wound');
  s.play(11);
  assert.deepEqual(s.machines, []);
  s.play(2);
  assert.deepEqual(s.machines, [['siren', true]]);
  assert.equal(s.items.get('job:siren').label(), 'The siren is wailing');
  s.play(26);
  assert.deepEqual(s.machines, [['siren', true], ['siren', false]]);
  assert.ok(!s.jobs.busy);
  assert.equal(s.items.get('job:siren').label(), 'The siren has sounded today');
});

test('winding clatters into the noise stream while the key is held, and only while the game runs', () => {
  const s = setup();
  s.interaction.focused = { id: 'job:siren' };
  s.interaction.progress = .2;
  for (let i = 0; i < 30; i++) s.jobs.update(.1, s.camera, true);
  assert.equal(s.noises.length, 5);
  for (const n of s.noises) { assert.equal(n.loudness, NOISE.sirenWind); assert.equal(n.source, 'siren-wind'); assert.ok(!n.sustained); }
  for (let i = 0; i < 30; i++) s.jobs.update(.1, s.camera, false);
  s.interaction.progress = 0;
  for (let i = 0; i < 30; i++) s.jobs.update(.1, s.camera, true);
  assert.equal(s.noises.length, 5);
});

test('disposing takes the props, the prompts and a running siren with it', () => {
  const s = setup();
  s.items.get('job:siren').activate();
  s.play(13);
  let triangles = 0;
  s.scene.traverse(x => { if (x.isMesh) triangles += x.geometry.index.count / 3; });
  assert.ok(triangles > 3000 && triangles < 14000, String(triangles));
  assert.equal(s.jobs.solids.length, 1);
  s.jobs.dispose();
  assert.equal(s.scene.children.length, 0);
  assert.equal(s.items.size, 0);
  assert.deepEqual(s.machines.at(-1), ['siren', false]);
});

test('field notes: the winding is told to all, a sighting only to the one who looked', () => {
  assert.match(jobNote({ type: 'siren-wound', player: 'a' }, 'b').text, /twelve seconds/);
  assert.equal(jobNote({ type: 'sighted', player: 'a', found: [] }, 'b'), undefined);
  assert.equal(jobNote({ type: 'sighted', player: 'a', found: ['well', 'ruin'], report: { bearing: 'north-west', range: 'far' } }, 'a').text,
    'Two tool cases · marked on the map\nSomething moves · north-west, far');
  assert.equal(jobNote({ type: 'sighted', player: 'a', found: [] }, 'a').text, 'No new tool cases in sight');
  assert.equal(jobNote({ type: 'bell-rung', player: 'a' }, 'a'), undefined);
});
