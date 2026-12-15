import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import '../../helpers/register-ts-hooks.mjs';
const { createObjectivesRuntime } = await import('../../../game/render/props/objectives-runtime.ts');

// The places the runtime looks for, each a hook on an asset, matching the names in the brief.
const placements = ['mine', 'lookout', 'logstack', 'camp', 'generator', 'hut', 'mast'].map((asset, i) => ({ id: `p-${asset}`, asset, x: i * 50, z: 10 }));
const hooks = {
  mine: { fuse: [0, 1, 0] }, lookout: { fuse: [50, 1, 10] }, logstack: { fuse: [100, 1, 10] }, camp: { jerrycan: [150, 1, 10] },
  generator: { pullcord: [200, 1, 10] }, hut: { fusebox: [250, 1.4, 10], radio: [251, 1.2, 10], window: [252, 1.5, 12] }, mast: { beacon: [300, 25, 10] },
};
const fakePois = (table = hooks) => ({
  hook: (id, name) => { const asset = id.slice(2), h = table[asset]?.[name]; return h ? new THREE.Vector3(...h) : undefined; },
  object: () => undefined,
});
const setup = (over = {}) => {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(69, 1.6, .075, 100), registered = new Map();
  camera.position.set(0, 1.7, 0); camera.updateMatrixWorld(true);
  const rt = createObjectivesRuntime({
    scene, camera, heightAt: () => 0, placements: over.placements ?? placements, newState: over.newState, crouch: over.crouch, localPlayer: over.me,
    pois: fakePois(over.table), random: over.random ?? (() => 0), load: () => new Promise(() => {}), submit: over.submit, firstAid: over.firstAid,
    interaction: { dropPoint: over.dropPoint, register: item => { registered.set(item.id, item); return () => registered.delete(item.id); } },
  });
  return { rt, scene, camera, registered, label: id => { const l = registered.get(id).label; return typeof l === 'function' ? l() : l; }, ok: id => registered.get(id).enabled(), use: id => registered.get(id).activate() };
};
const wait = () => new Promise(resolve => setTimeout(resolve, 0));

test('only an active crew sees a searched first-aid pouch, and the host claim removes it for everyone', async () => {
  const { initialState } = await import('../../../game/sim/objectives/objectives.ts');
  const { kitSites } = await import('../../../game/sim/run/first-aid.ts');
  const { salvage } = await import('../../../game/sim/run/salvage.ts');
  const ids = ['trailhead-board', 'watertower', 'ruin', 'pumphouse', 'logging-camp', 'well', 'shrine', 'graves'];
  const places = [...placements, ...ids.map((id, i) => ({ id, asset: id, x: i * 18, z: 90, yaw: .34 }))];
  const newState = () => initialState(salvage(places, 1842));
  const sites = kitSites(newState().items), key = 'aid:' + sites[0];
  const solo = setup({ placements: places, newState });
  solo.use('case:' + sites[0]);
  assert.ok(!solo.registered.has(key));
  assert.equal(solo.scene.getObjectByName('Survey kit • first-aid pouch'), undefined);
  solo.rt.dispose();

  const claims = new Set(), attempts = [];
  let active = false, accept = false;
  const firstAid = { active: () => active, claimed: id => claims.has(id),
    take(id) { attempts.push(id); if (accept) claims.add(id); } };
  const options = { placements: places, newState, firstAid };
  const host = setup(options), guest = setup({ ...options, me: 'other' });
  const pouch = (side, site) => side.scene.getObjectByName('Tool case • ' + site).getObjectByName('Survey kit • first-aid pouch');
  const mesh = pouch(host, sites[0]), other = pouch(host, sites[1]), target = host.registered.get(key);
  assert.equal(mesh.geometry, other.geometry);
  assert.equal(mesh.material, other.material);
  assert.equal(target.range, 2.45);
  mesh.updateWorldMatrix(true, false);
  assert.ok(new THREE.Box3().setFromObject(mesh).containsPoint(target.position));
  assert.equal([...host.registered.keys()].filter(k => k.startsWith('aid:')).length, 2);
  assert.match(host.label(key), /first-aid pouch/);
  active = true;
  host.use(key);
  assert.ok(!mesh.visible && !host.ok(key) && attempts.length === 0);
  active = false;
  host.use('case:' + sites[0]);
  assert.ok(!mesh.visible && !host.ok(key));
  assert.ok(host.rt.state.slips[sites[0]], 'the packing slip remains available');
  guest.rt.setState(structuredClone(host.rt.state));
  active = true;
  for (const side of [host, guest]) {
    side.rt.update(1);
    assert.ok(pouch(side, sites[0]).visible && side.ok(key) && !pouch(side, sites[1]).visible);
  }
  guest.use(key);
  assert.ok(guest.ok(key), 'a refused request leaves the pouch available');
  accept = true;
  guest.use(key);
  host.use(key);
  assert.deepEqual(attempts, [sites[0], sites[0]]);
  host.rt.update(2);
  assert.ok(!host.ok(key) && !guest.ok(key) && !mesh.visible && !pouch(guest, sites[0]).visible);
  host.use('case:' + sites[1]);
  assert.ok(other.visible);
  active = false; host.rt.update(3);
  assert.ok(!other.visible && !host.ok('aid:' + sites[1]));
  active = true; host.rt.update(4);
  assert.ok(other.visible && !mesh.visible);
  let freed = 0;
  mesh.geometry.addEventListener('dispose', () => freed++);
  host.rt.dispose(); guest.rt.dispose();
  assert.equal(freed, 1);
  assert.ok(!host.registered.has(key) && !guest.registered.has(key));
});

test('a guest sees the closed case and only sees the part after a shared search', async () => {
  const { initialState } = await import('../../../game/sim/objectives/objectives.ts');
  const places = [...placements, {id:'well',asset:'well',x:3,z:2,yaw:0}, {id:'ruin',asset:'ruin',x:15,z:12,yaw:0}];
  const newState = () => initialState({ cord: { kind: 'cord', status: 'world', inCase: 'well', poi: 'well', poiId: 'well',
    bell: true, at: { x: 2.15, z: 3.8 } } });
  let holding = false;
  const options = { placements: places, newState, crouch: {held:()=>holding,label:()=>'K'} };
  const host = setup(options), guest = setup({ ...options, me: 'other' });
  const h = guest.scene.getObjectByName('Pickup cord'), box = guest.scene.getObjectByName('Tool case • well');
  const cord = guest.registered.get('pickup:cord');
  assert.ok(box.visible); assert.ok(!h.visible && !cord.enabled());
  assert.ok(guest.ok('case:ruin') && guest.ok('case:well'));
  const noises=[];
  host.rt.subscribe(e=>{if(e.type==='noise')noises.push(e);});
  host.use('case:well');guest.rt.setState(structuredClone(host.rt.state));
  assert.ok(h.visible && cord.enabled() && !guest.ok('case:well'));
  assert.ok(Math.abs(noises[0].x-2.15)<.01 && Math.abs(noises[0].z-3.8)<.01);
  assert.match(cord.work().verb,/starter cord.*rings the bell\n.*Crouch first with K/);
  holding = true;assert.match(cord.work().verb,/quietly\nStay crouched/);
  for(let i=1;i<=12;i++)guest.rt.update(i/20);
  assert.ok(box.children[0].rotation.x < 0);
  box.updateMatrixWorld(true);
  const approach = new THREE.Vector3(0, 1.62, -1.95);
  const toCord = new THREE.Vector3(0, h.position.y + .025, 0).sub(approach);
  const sight = new THREE.Raycaster(approach.add(box.position), toCord.clone().normalize(), 0, toCord.length());
  assert.equal(sight.intersectObject(box).length, 0, 'the open lid and bell clear the view from behind the tray');
  host.use('pickup:cord');guest.rt.setState(structuredClone(host.rt.state));
  assert.ok(!h.visible && !guest.ok('case:well'));
  assert.ok(!noises.some(n=>n.source==='rescue-bell'));
  host.rt.dispose();guest.rt.dispose();
});

test('one prompt per pickup and station is registered, at the hooks the assets provide', () => {
  const { registered, rt } = setup();
  assert.deepEqual([...registered.keys()].sort(), ['generator:cord', 'hut:fusebox', 'hut:radio', 'pickup:fuse-logstack', 'pickup:fuse-lookout', 'pickup:fuse-mine', 'pickup:jerry-camp']);
  assert.deepEqual(registered.get('generator:cord').position.toArray(), [200, 1, 10]);
  assert.deepEqual(registered.get('pickup:jerry-camp').position.toArray(), [150, 1.22, 10], 'aimed a hand above the base of the can');
  assert.deepEqual(registered.get('pickup:fuse-mine').position.toArray(), [0, 1.08, 0]);
  assert.equal(rt.state.phase, 'gather');
});

test('missing hooks are reported once, in one line, and the rest still works', () => {
  const logs = [], original = console.warn; console.warn = m => logs.push(m);
  try {
    const { registered } = setup({ table: { ...hooks, camp: {}, hut: { fusebox: [250, 1.4, 10] }, mast: {} } });
    assert.equal(logs.length, 1); assert.match(logs[0], /camp\.jerrycan/); assert.match(logs[0], /hut\.radio/); assert.match(logs[0], /mast\.beacon/);
    assert.equal(registered.has('pickup:jerry-camp'), false); assert.equal(registered.has('hut:radio'), false); assert.equal(registered.has('hut:fusebox'), true);
  } finally { console.warn = original; }
});

test('the whole loop plays through the prompts, with the right words at each step', () => {
  const { rt, label, ok, use } = setup();
  assert.equal(label('pickup:jerry-camp'), 'Left click to pick up jerry can');
  assert.deepEqual(['generator:cord', 'hut:fusebox', 'hut:radio'].map(ok), [true, true, true], 'each station says what it needs before anything is carried');
  assert.equal(label('hut:fusebox'), 'Relay box · needs 3 fuses');
  const observed = [];
  const finish = rt.subscribe(e => observed.push(e));
  use('hut:fusebox'); finish();
  assert.deepEqual(observed, [], 'inspecting the empty box does not attempt a repair or make noise');
  assert.equal(label('generator:cord'), 'Out of fuel: bring a jerry can');
  use('generator:cord');
  assert.equal(rt.state.generator.running, false, 'a dry pull goes nowhere');

  use('pickup:jerry-camp');
  assert.equal(rt.state.carrying.local, 'jerry-camp');
  assert.equal(label('pickup:fuse-mine'), 'Fuse · Hands full'); assert.equal(ok('pickup:jerry-camp'), false, 'what you hold is not offered again');
  use('pickup:fuse-mine'); assert.equal(rt.state.items['fuse-mine'].status, 'world', 'refused, nothing dropped for you');
  assert.equal(label('generator:cord'), 'Left click to refuel the generator');
  use('generator:cord'); assert.equal(rt.state.phase, 'fueled');
  assert.equal(label('generator:cord'), 'Left click to pull the cord (fuel 4.0 h)');
  use('generator:cord'); assert.equal(rt.state.phase, 'running'); assert.equal(label('generator:cord'), 'Left click to switch off the generator (4.0 h left)'); assert.equal(ok('generator:cord'), true, 'a running generator can be switched off');

  use('pickup:fuse-mine');
  assert.equal(ok('hut:fusebox'), true); assert.equal(label('hut:fusebox'), 'Left click to fit the fuse (1/3)');
  use('hut:fusebox'); assert.deepEqual(rt.state.fuseBox, ['fuse-mine', null, null]);
  assert.equal(ok('hut:fusebox'), true);
  assert.equal(label('hut:fusebox'), 'Relay box · needs 2 fuses');
  use('pickup:fuse-lookout'); use('hut:fusebox'); use('pickup:fuse-logstack');
  assert.equal(label('hut:radio'), 'The radio is dead: it needs one more fuse and the generator running', 'the box is not full yet');
  use('hut:fusebox');
  assert.deepEqual(rt.state.fuseBox, ['fuse-mine', 'fuse-lookout', 'fuse-logstack']);
  assert.equal(rt.state.phase, 'powered'); assert.equal(ok('hut:radio'), true); assert.equal(label('hut:radio'), 'Left click to call the helicopter on the radio');
  use('hut:radio');
  assert.equal(rt.state.phase, 'signalSent');
  assert.deepEqual(['generator:cord', 'hut:fusebox', 'hut:radio', 'pickup:jerry-camp', 'pickup:fuse-mine'].map(ok), [true, false, false, false, false], 'after the call only the cord is left: it switches the still running generator off');
});

test('the fuse box takes a fuse with the generator off; the radio waits for the generator', () => {
  const { rt, label, ok, use } = setup();
  use('pickup:fuse-mine');
  assert.equal(ok('hut:fusebox'), true); assert.equal(label('hut:fusebox'), 'Left click to fit the fuse (1/3)');
  use('hut:fusebox'); assert.equal(rt.state.fuseBox[0], 'fuse-mine');
  assert.equal(label('hut:radio'), 'The radio is dead: it needs two more fuses and the generator running');
});

test('the cord switches a running generator off, keeps its fuel, and starts it again', () => {
  const { rt, label, use } = setup();
  use('pickup:jerry-camp'); use('generator:cord'); use('generator:cord');
  assert.equal(rt.state.generator.running, true); assert.equal(label('generator:cord'), 'Left click to switch off the generator (4.0 h left)');
  use('generator:cord');
  assert.equal(rt.state.generator.running, false); assert.equal(rt.state.generator.hours, 4);
  assert.equal(label('generator:cord'), 'Starter rewinding');
  rt.update(4); assert.equal(label('generator:cord'), 'Left click to pull the cord (fuel 4.0 h)');
  rt.update(5);
  use('generator:cord'); assert.equal(rt.state.generator.running, true);
});

test('noise events reach subscribers with a world position, which is what the creature will listen to', () => {
  const { rt, use } = setup(), heard = [];
  const off = rt.subscribe(e => heard.push(e));
  use('pickup:jerry-camp'); use('generator:cord'); use('generator:cord');
  const noise = heard.filter(e => e.type === 'noise');
  assert.deepEqual(noise.map(n => n.source), ['pickup', 'refuel', 'generator-pull', 'generator-start']);
  const start = noise.at(-1), pull = noise.find(n => n.source === 'generator-pull');
  assert.ok(pull.loudness === .75 && pull.x === 200 && pull.z === 10, JSON.stringify(pull));
  assert.ok(start.loudness >= .9 && start.x === 200 && start.z === 10, JSON.stringify(start));
  assert.deepEqual([noise[0].x, noise[0].z], [150, 10], 'picking the can up is heard at the camp');
  off(); use('pickup:fuse-mine'); assert.equal(heard.filter(e => e.type === 'noise').length, 4, 'unsubscribed');
});

test('dispatch takes plain JSON, so a remote player can drive it too; setState adopts a snapshot', () => {
  const { rt, use, label } = setup();
  const events = rt.dispatch({ type: 'pickup', player: 'someone-else', item: 'jerry-camp' });
  assert.equal(events[0].type, 'picked-up');
  assert.equal(rt.state.carrying['someone-else'], 'jerry-camp');
  assert.equal(label('pickup:fuse-mine'), 'Left click to pick up fuse', 'my hands are still empty');
  const snapshot = JSON.parse(JSON.stringify(rt.state));
  const other = setup(); other.rt.setState(snapshot);
  assert.deepEqual(other.rt.state, rt.state);
  other.rt.dispatch({ type: 'refuel', player: 'someone-else' }); assert.equal(other.rt.state.generator.fuel, true);
});

const visible = (scene, name) => { let v; scene.traverse(o => { if (o.name === name) v = o.visible; }); return v; };

test('pickups are drawn where they lie, vanish when taken, and the held one rides in the left hand', () => {
  const { rt, scene, camera, use } = setup();
  const group = id => scene.getObjectByName(`Pickup ${id}`);
  assert.equal(group('fuse-mine').visible, true);
  assert.deepEqual(group('fuse-mine').position.toArray(), [0, 1, 0]);
  assert.equal(rt.update(0), true, 'placing them dirtied the shadows');
  assert.equal(rt.update(.1), false);
  use('pickup:fuse-mine');
  assert.equal(rt.update(.2), true);
  assert.equal(group('fuse-mine').visible, true, 'still visible: it is in my hand');
  rt.update(.23, true);
  assert.equal(group('fuse-mine').visible, false, 'clear view during capture');
  rt.update(.28, false);
  assert.equal(group('fuse-mine').visible, true, 'restored on waking');
  const carried = group('fuse-mine').position.clone().sub(camera.position);
  assert.ok(carried.length() < .95 && carried.x < -.21 && carried.y < -.61, 'down beside the left hip');
  group('fuse-mine').traverse(o => { if (o.isMesh) assert.equal(o.castShadow, false, 'a carried thing casts no shadow'); });
  assert.equal(group('jerry-camp').visible, true, 'the others stay put');
  // Put it down ahead of the player, on the deck they stand on rather than the ground below it.
  camera.rotation.set(0, 0, 0); camera.updateMatrixWorld(true);
  assert.equal(rt.dropHeld(new THREE.Vector3(10, .42, 20), new THREE.Vector3(0, 0, -1)), true);
  assert.equal(rt.state.carrying.local, undefined);
  assert.deepEqual(group('fuse-mine').position.toArray().map(v => +v.toFixed(3)), [10, .42, 19.2]);
  assert.equal(rt.dropHeld(new THREE.Vector3(10, .42, 20), new THREE.Vector3(0, 0, -1)), false, 'nothing in hand to drop');
});

test('no safe landing keeps the part in hand and reports why without making a drop noise', () => {
  const { rt, use } = setup({ dropPoint: () => undefined });
  use('pickup:jerry-camp');
  const before = rt.state, events = [];
  rt.subscribe(e => events.push(e));
  assert.equal(rt.dropHeld(new THREE.Vector3(), new THREE.Vector3(1, 0, 0)), false);
  assert.equal(rt.state, before);
  assert.equal(rt.state.carrying.local, 'jerry-camp');
  assert.deepEqual(events, [{ type: 'refused', action: 'drop', player: 'local', reason: 'no-ground' }]);
});

test('a dropped item is offered again where it lies, and picking it up clears the spot', () => {
  const { rt, registered, use } = setup();
  use('pickup:jerry-camp');
  rt.dropHeld(new THREE.Vector3(5, 0, 5), new THREE.Vector3(1, 0, 0));
  assert.deepEqual(registered.get('pickup:jerry-camp').position.toArray().map(v => +v.toFixed(3)), [5.8, .22, 5]);
  assert.equal(registered.get('pickup:jerry-camp').enabled(), true);
  use('pickup:jerry-camp'); assert.equal(rt.state.carrying.local, 'jerry-camp');
});

test('a running generator lights the beacon and the window; both are dark and hidden until then', () => {
  const { rt, scene, use } = setup();
  assert.equal(visible(scene, 'Generator light'), false);
  const lights = () => { const r = []; scene.traverse(o => { if (o.name === 'Generator light') r.push(o); }); return r; };
  assert.equal(lights().length, 2);
  assert.ok(lights().every(l => !l.visible));
  use('pickup:jerry-camp'); use('generator:cord'); use('generator:cord');
  rt.update(0);
  assert.ok(lights().every(l => l.visible));
  const beacon = lights().find(l => l.position.y === 25), opacities = [];
  for (let t = 0; t < 3; t += .05) { rt.update(t); opacities.push(beacon.material.opacity); }
  assert.ok(Math.max(...opacities) > .95 && Math.min(...opacities) < .1, 'it flashes');
  const bright = opacities.filter(o => o > .5).length / opacities.length;
  assert.ok(bright > .1 && bright < .35, `a short flash, a long dark: ${bright.toFixed(2)}`);
  assert.equal(beacon.material.color.getHex(), 0xff2a1a, 'aircraft-warning red');
  const window = lights().find(l => l.position.y === 1.5); assert.ok(window.material.opacity > .4 && window.material.opacity < .8);
});

test('a hut material called "glow" is switched on with the generator, and reset on dispose', async () => {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), registered = new Map();
  const lamp = new THREE.MeshStandardMaterial({ name: 'window glow', emissive: 0xffaa55, emissiveIntensity: 0 }), wall = new THREE.MeshStandardMaterial({ name: 'wall', emissive: 0x000000 });
  const hut = new THREE.Group(); hut.add(new THREE.Mesh(new THREE.BoxGeometry(), lamp), new THREE.Mesh(new THREE.BoxGeometry(), wall));
  let loaded = false;
  const pois = { hook: fakePois().hook, object: id => loaded && id === 'p-hut' ? hut : undefined };
  const rt = createObjectivesRuntime({ scene, camera, heightAt: () => 0, placements, pois, random: () => 0, load: () => new Promise(() => {}), interaction: { register: i => { registered.set(i.id, i); return () => {}; } } });
  registered.get('pickup:jerry-camp').activate(); registered.get('generator:cord').activate(); registered.get('generator:cord').activate();
  rt.update(0); assert.equal(lamp.emissiveIntensity, 0, 'the hut has not streamed in yet');
  loaded = true; rt.update(1);
  assert.ok(lamp.emissiveIntensity >= 1.6, 'lit as soon as it appears'); assert.equal(wall.emissiveIntensity, 1, 'other materials are left alone');
  rt.dispose(); assert.equal(lamp.emissiveIntensity, 0);
});

test('placeholders stand in until the GLB arrives, then are swapped for it', async () => {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), asked = [];
  const fuseModel = new THREE.Group(); fuseModel.name = 'the real fuse'; fuseModel.add(new THREE.Mesh(new THREE.BoxGeometry(.01, .01, .01), new THREE.MeshBasicMaterial()));
  createObjectivesRuntime({ scene, camera, heightAt: () => 0, placements, pois: fakePois(), interaction: { register: () => () => {} },
    load: url => { asked.push(url); return url.includes('fuse') ? Promise.resolve({ scene: fuseModel }) : Promise.reject(new Error('404')); } });
  const names = id => scene.getObjectByName(`Pickup ${id}`).children.map(c => c.name || c.type);
  assert.deepEqual(names('fuse-mine'), ['Group'], 'the placeholder, straight away');
  await wait(); await wait();
  assert.deepEqual([...new Set(asked)].sort(), ['/world/fuse.glb', '/world/jerrycan.glb'], 'each model is fetched once however many pickups use it');
  assert.equal(asked.filter(u => u.includes('fuse')).length, 1);
  assert.deepEqual(names('fuse-lookout'), ['the real fuse']); assert.deepEqual(names('fuse-mine'), ['the real fuse']);
  assert.deepEqual(names('jerry-camp'), ['Group'], 'a failed model keeps its placeholder');
});

test('dispose removes everything it added', () => {
  const { rt, scene, registered } = setup();
  assert.ok(scene.children.length > 0 && registered.size > 0);
  rt.dispose(); assert.equal(scene.children.length, 0); assert.equal(registered.size, 0);
});

test('a pull of the cord is luck: a bad roll does not catch, the cord waits a second, and the sixth always catches', () => {
  const rolls = [.99, .99, .99, .99, .99, .99], pulls = [];
  const { rt, use, label } = setup({ random: () => rolls.shift() ?? .99 });
  rt.subscribe(e => { if (e.type === 'generator-pull') pulls.push(e); });
  use('pickup:jerry-camp'); use('generator:cord');
  rt.update(10); use('generator:cord');
  assert.deepEqual(pulls.map(p => [p.caught, p.pull]), [[false, 1]]);
  assert.equal(rt.state.generator.running, false);
  assert.equal(label('generator:cord'), 'Starter rewinding');
  rt.update(10.5); use('generator:cord'); assert.equal(pulls.length, 1, 'half a second on, the cord has not wound back');
  assert.equal(label('generator:cord'), 'Starter rewinding');
  rt.update(11); assert.match(label('generator:cord'), /pull the cord/);
  use('generator:cord'); assert.equal(pulls.length, 2);
  for (let t = 12; pulls.length < 6; t++) { rt.update(t); use('generator:cord'); }
  assert.deepEqual(pulls.map(p => p.caught), [false, false, false, false, false, true], 'the sixth catches whatever is rolled');
  assert.equal(rt.state.generator.running, true);
  assert.equal(label('generator:cord'), 'Left click to switch off the generator (4.0 h left)');
});

test('a guest sees the cord wind back once and waits for the host to confirm ignition', () => {
  const host = setup(), submitted = [];
  host.use('pickup:jerry-camp'); host.use('generator:cord');
  const guest = setup({ me: 'guest', submit: a => { submitted.push(a); return true; } });
  guest.rt.setState(structuredClone(host.rt.state));
  guest.rt.update(5); guest.use('generator:cord'); guest.use('generator:cord');
  assert.equal(guest.label('generator:cord'), 'Starter rewinding');
  assert.equal(guest.rt.state.generator.running, false);
  assert.equal(submitted.length, 1);
  host.rt.dispatch(submitted[0]); guest.rt.setState(structuredClone(host.rt.state));
  assert.match(guest.label('generator:cord'), /switch off the generator/);
  host.rt.dispose(); guest.rt.dispose();
});

test('a refused pull (no fuel) does not start the wait, and the radio is shown dead until the call, then goes', () => {
  const { rt, use, ok, label } = setup();
  use('generator:cord'); use('pickup:jerry-camp'); use('generator:cord'); use('generator:cord');
  assert.equal(rt.state.generator.running, true, 'the pull right after the empty one was not held back');
  for (const id of ['fuse-mine', 'fuse-lookout', 'fuse-logstack']) { use(`pickup:${id}`); use('hut:fusebox'); }
  assert.equal(label('hut:radio'), 'Left click to call the helicopter on the radio');
  use('hut:radio'); assert.equal(rt.state.phase, 'signalSent'); assert.equal(ok('hut:radio'), false);
});

test('a late click or guest packet cannot slip through the last dawn between clock updates',async()=>{
  const { RUN } = await import('../../../game/sim/run/run.ts');
  const {rt,use,ok,label}=setup();
  const last = (RUN.days-1)*24+RUN.dawnHour;
  rt.time(last-.001,true);
  use('pickup:jerry-camp');use('generator:cord');use('generator:cord');
  for (const id of ['fuse-mine','fuse-lookout','fuse-logstack']) {use('pickup:'+id);use('hut:fusebox');}
  assert.equal(rt.state.phase,'powered');
  assert.match(label('hut:radio'),/call the helicopter/);
  rt.time(last);
  assert.ok(ok('hut:radio'));
  assert.match(label('hut:radio'),/boat or the mine/);
  const previous=rt.state;
  use('hut:radio');
  assert.equal(rt.state,previous);
  assert.equal(rt.dispatch({type:'transmit',player:'guest'})[0].reason,'no-more-flights');
  assert.equal(rt.state.helicopter.calls,0);
  assert.equal(rt.state.signalBy,null);
  rt.dispose();
});
