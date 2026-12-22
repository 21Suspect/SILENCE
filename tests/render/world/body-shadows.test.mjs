import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

const { sunPastBody } = await import('../../../game/render/world/body-shadows-math.ts');
const { bodyShadowUniforms, gatherBodies, CAPSULES, MAX_BODIES } = await import('../../../game/render/world/body-shadows.ts');
const { hikerModel } = await import('../../../game/render/props/hiker-model.ts');
const post = [{ a: [0, 0, 0], b: [0, 1.8, 0], r: .1 }], low = [Math.SQRT1_2, Math.SQRT1_2, 0];

test('a post throws its shadow away from the sun, as long as it is tall at 45 degrees', () => {
  assert.equal(sunPastBody([-1, 0, 0], low, post), 0);
  assert.equal(sunPastBody([-1.7, 0, 0], low, post), 0);
  assert.equal(sunPastBody([-2.1, 0, 0], low, post), 1);
  assert.equal(sunPastBody([1, 0, 0], low, post), 1, 'nothing on the sunny side');
  assert.equal(sunPastBody([-1, 0, .3], low, post), 1, 'nothing beside it');
});

test('the edge of a shadow widens with the distance it has fallen', () => {
  const width = x => { let w = 0; for (let z = 0; z < .2; z += .0005) { const v = sunPastBody([x, 0, z], low, post); if (v > .05 && v < .95) w += .0005; } return w; };
  assert.ok(width(-1.6) > width(-.3) * 1.3, `${width(-1.6)} against ${width(-.3)}`);
});

test('a body does not darken its own cloth, but an arm held out still shades the leg', () => {
  assert.equal(sunPastBody([-.1, 1, 0], [1, 0, 0], post), 1);
  const arm = { a: [.8, 1, -.3], b: [.8, 1, .3], r: .06 };
  assert.ok(sunPastBody([.1, 1, 0], [1, 0, 0], [...post, arm]) < .05);
});

test('the hikers in the scene are gathered, nearest first, and leave when they are hidden or gone', () => {
  const scene = new THREE.Scene(), u = bodyShadowUniforms(), rigs = [0, 1, 2, 3, 0].map(i => hikerModel(i)), eye = new THREE.Vector3();
  rigs.forEach((r, i) => { r.root.position.set(0, 0, -30 + i * 6); r.torso.position.y = .9; for (const s of r.sides) s.leg.position.y = .9; scene.add(r.root); });
  scene.updateMatrixWorld(true); gatherBodies(scene, eye, u);
  assert.equal(u.bodyCount.value, MAX_BODIES); assert.ok(Math.abs(u.bodyRound.value[0].z + 6) < .1);
  const mine = u.bodyA.value.slice(0, CAPSULES), top = Math.max(...mine.map(v => v.y)), low = Math.min(...u.bodyB.value.slice(0, CAPSULES).map(v => v.y));
  assert.ok(mine.every(v => v.w > .03 && v.w < .2)); assert.ok(top > 1.5 && top < 1.75, String(top)); assert.ok(low < .12, String(low));
  rigs[4].root.visible = false; gatherBodies(scene, eye, u); assert.ok(Math.abs(u.bodyRound.value[0].z + 12) < .1);
  for (const r of rigs) r.dispose(); gatherBodies(scene, eye, u); assert.equal(u.bodyCount.value, 0);
});

test('a torch map takes the hikers in front of it, never whoever holds it, and the sun map takes none', async () => {
  const { takesBodies, bodyInBeam, throwsShadow } = await import('../../../game/render/world/body-shadows.ts');
  const scene = new THREE.Scene(), root = new THREE.Group(), torso = new THREE.Object3D(), torch = new THREE.PerspectiveCamera(), sun = new THREE.OrthographicCamera();
  torch.userData.bodies = true; root.add(torso); scene.add(root);
  const stop = throwsShadow({ root, torso, head: torso, sides: [], packed: () => false }), eye = new THREE.Vector3(), ahead = new THREE.Vector3(0, 0, -1);
  const at = (x, z) => { torso.position.set(x, 0, z); scene.updateMatrixWorld(true); return bodyInBeam(scene, eye, ahead, .95, 45); };
  assert.equal(at(0, -8), true); assert.ok(Math.abs(takesBodies(torch, torso) - 8) < 1e-9); assert.equal(takesBodies(sun, torso), 0);
  assert.equal(at(0, -.5), false, 'the one who holds it'); assert.equal(takesBodies(torch, torso), 0);
  assert.equal(at(0, 8), false, 'behind'); assert.equal(at(0, -60), false, 'out of reach'); assert.equal(at(8.8, -5), true, 'half in the beam');
  at(0, -8); root.visible = false; assert.equal(bodyInBeam(scene, eye, ahead, .95, 45), false, 'hidden'); root.visible = true; stop();
  assert.equal(bodyInBeam(scene, eye, ahead, .95, 45), false, 'gone');
});
