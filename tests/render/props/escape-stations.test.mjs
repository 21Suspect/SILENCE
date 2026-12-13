import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import '../../helpers/register-ts-hooks.mjs';
globalThis.location = { search: '?seed=7741' };
const { createEscapeStations } = await import('../../../game/render/props/escape-stations.ts');
const { lineOfSight } = await import('../../../game/render/props/interaction.ts');
const { initialState, PUMP_HOURS, STARTER_PULLS } = await import('../../../game/sim/objectives/objectives.ts');
const { FITTINGS, SKIFF } = await import('../../../game/sim/world/field-sites.ts');
const { POI_PLACEMENTS } = await import('../../../game/sim/world/world-layout.ts');
const { structureClearance, surveyHeightAt, vegetationExclusion } = await import('../../../game/sim/world/world.ts');
const { SEA_LEVEL } = await import('../../../game/sim/world/coastal-geography.ts');
const { caseSite } = await import('../../../game/sim/run/field-cases.ts');

function fixture() {
  const scene = new Scene(), state = initialState();
  const hums = new Map(), prompts = new Map();
  const interaction = { register(item) {
    prompts.set(item.id, item); return () => prompts.delete(item.id);
  }, progress: 0 };
  const sites = createEscapeStations(scene, { hook: () => new Vector3(0, 1.4, 0) },
    { state, localPlayer: 'local' }, interaction, { setHum: (name, p) => hums.set(name, p) }, () => 0);
  const get = name => scene.getObjectByName(name);
  sites.update(0, 0);
  return { sites, state, r: state.repairs, get, interaction, prompts, hums, scene };
}

test('the three prompts are reachable from their fronts and share the survey anchors', () => {
  const { sites, prompts, scene, get } = fixture();
  for (const [id, fitting] of Object.entries({ stern: FITTINGS.boat, gallery: FITTINGS.gate, pump: FITTINGS.pump })) {
    const prompt = prompts.get('exit:' + id), p = prompt.position;
    assert.equal(p.x, fitting.target.x);
    assert.equal(p.z, fitting.target.z);
    const eye = p.clone().add(new Vector3(1.7 * Math.sin(fitting.yaw), .97, 1.7 * Math.cos(fitting.yaw)));
    assert.ok(prompt.enabled() && eye.distanceTo(p) < prompt.range);
    assert.ok(lineOfSight({ nearby: () => sites.solids }, eye, p), id);
  }
  let disposals = 0;
  get('Sump pump • sheave').geometry.addEventListener('dispose', () => disposals++);
  sites.dispose();
  assert.equal(disposals, 1);
  assert.equal(prompts.size, 0);
  assert.equal(scene.children.length, 0);
});

test('the pull grip follows the active hold and recoils on release, then follows the departing boat', () => {
  const { sites, get, r, interaction, hums, scene } = fixture();
  const { x, z } = sites.targets.stern;
  assert.ok(surveyHeightAt(x, z - .12) < SEA_LEVEL - .19, 'the propeller clears the sand');
  assert.ok(surveyHeightAt(x, z + 1.65) > SEA_LEVEL - .2, 'the stern is reachable at ankle depth');
  const grip = get('Survey launch • pull grip'), line = get('Survey launch • pull cord');
  const mooring = get('Survey launch • stern line');
  const eye = () => mooring.localToWorld(new Vector3(0, 0, 1.7));
  const rest = grip.position.clone();
  assert.ok(!grip.visible && !line.visible && !get('Salvage • patch').visible);
  r.patch = r.cord = true;
  interaction.focused = { id: 'exit:stern' }; interaction.progress = .9;
  assert.ok(sites.update(.03, 1));
  assert.ok(grip.visible && line.visible && get('Salvage • patch').visible);
  assert.ok(line.scale.z > .45 && grip.position.distanceTo(rest) > .45);
  interaction.progress = 0;
  for (let i = 0; i < 20; i++) sites.update(.04, 1 + .04 * i);
  assert.ok(grip.position.distanceTo(rest) < .001);
  r.pulls = STARTER_PULLS; interaction.progress = .98;
  sites.update(.02, 2);
  assert.ok(eye().y > SEA_LEVEL + .54, 'the eye lifts over the cleat before falling');
  r.exit = 'boat';
  sites.update(2, 4);
  assert.ok(grip.position.distanceTo(rest) < .001);
  assert.ok(sites.boat.position.z < SKIFF.z - 3);
  assert.equal(hums.get('outboard'), sites.boat.position);
  assert.ok(Math.abs(eye().y - SEA_LEVEL) < .02 && eye().z > sites.boat.position.z + 3);
  assert.equal(scene.userData.skiffPosition, sites.boat.position);
  assert.ok(scene.userData.skiffRunning && scene.userData.skiffSpeed > 3);
  sites.dispose();
  assert.equal(scene.userData.skiffPosition, undefined);
});

test('the open gallery keeps the real perspective of distant rails clear of the rockfall', () => {
  const { sites, get, scene, r } = fixture();
  const mesh = get('Lower gallery • daylight'), tunnel = sites.tunnel;
  assert.ok(!mesh.visible && tunnel.material.visible);
  r.exit = 'mine'; sites.update(2, 2);
  assert.ok(mesh.visible && !tunnel.material.visible);
  const camera = new PerspectiveCamera(69, 1.6, .075, 20000);
  scene.updateMatrixWorld(true);
  for (const [rise, z] of [[.28, 2.45], [.14, 1.29], [0, .13]]) {
    camera.position.copy(tunnel.localToWorld(new Vector3(0, rise, z)));
    camera.lookAt(tunnel.position); camera.updateMatrixWorld(true);
    mesh.onBeforeRender(null, scene, camera);
    const rail = new Vector3(.48, -.82, -12);
    const inWorld = rail.clone().applyMatrix4(mesh.matrixWorld);
    const depth = tunnel.worldToLocal(inWorld.clone()).z;
    assert.ok(depth < 0 && depth > -.08);
    const expected = tunnel.localToWorld(rail).project(camera);
    const actual = inWorld.project(camera);
    assert.ok(Math.hypot(expected.x - actual.x, expected.y - actual.y) < 1e-8);
  }
  sites.dispose();
});

test('the pump needle rises, the level falls with drainage, then the gallery wheel and door can turn', () => {
  const { sites, get, r, state, interaction, hums } = fixture();
  const level = get('Gallery water level'), needle = get('Sump pump • pressure needle');
  const beacon = get('Lower gallery • pump signal');
  assert.ok(!beacon.visible, 'no beacon before the pump starts');
  const drive = get('Sump pump • sheave'), door = get('Lower gallery • pressure door');
  const wheel = get('Salvage • wheel'), belt = get('Sump pump • belt');
  assert.deepEqual(wheel.scale.toArray(), [1, 1, 1], 'remains the same size as the wheel in the case');
  const bolt = get('Lower gallery • locking bolt'), locked = bolt.position.x;
  assert.ok(!wheel.visible && !belt.visible);
  assert.equal(level.scale.y, 1);
  const rest = needle.rotation.z;
  r.belt = r.wheel = true;
  r.drainedAt = state.clock + PUMP_HOURS; state.clock += PUMP_HOURS / 2;
  interaction.focused = { id: 'exit:gallery' }; interaction.progress = .5;
  for (let i = 0; i < 60; i++) sites.update(1 / 60, i / 60);
  assert.ok(needle.rotation.z < rest - 2 && drive.rotation.z > 0);
  assert.equal(level.scale.y, .5);
  assert.ok(beacon.visible && beacon.material.color.r > beacon.material.color.g);
  assert.ok(belt.visible && wheel.visible);
  assert.equal(Math.abs(wheel.rotation.y), 0);
  assert.equal(bolt.position.x, locked);
  assert.equal(hums.get('pump'), sites.targets.pump);
  state.clock = r.drainedAt;
  sites.update(.01, 1);
  assert.ok(level.scale.y < .01);
  assert.ok(beacon.visible && beacon.material.color.g > beacon.material.color.r);
  assert.equal(hums.get('pump'), undefined);
  assert.equal(wheel.rotation.y, -Math.PI);
  assert.ok(bolt.position.x < locked - .07);
  const shut = door.parent.rotation.y;
  r.exit = 'mine'; sites.update(2, 3);
  assert.ok(door.parent.rotation.y < shut - 1.5);
  assert.ok(bolt.position.x + .164 < .8, 'the extended end has cleared the stationary jamb');
  assert.ok(needle.rotation.z > rest - .1);
  sites.dispose();
});

test('cover cannot sprout through the pump or the handheld equipment in any tool case', () => {
  const cases = POI_PLACEMENTS.map(caseSite).filter(Boolean);
  assert.equal(cases.length, 8);
  for (const { x, z } of [...cases, FITTINGS.pump]) {
    assert.ok(structureClearance(x, z) < 0);
    assert.equal(vegetationExclusion(x, z), 1);
  }
});
