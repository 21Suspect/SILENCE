import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import '../../helpers/register-ts-hooks.mjs';
const { createScatterBatches } = await import('../../../game/render/props/scatter-batches.ts');

const camera = (x, z, toX, toZ) => { const c = new THREE.PerspectiveCamera(60, 1, .1, 500); c.position.set(x, 1.6, z); c.lookAt(toX, 1.6, toZ); c.updateMatrixWorld(); return c; };
const at = (x, z) => new THREE.Matrix4().makeTranslation(x, 0, z);

function setup() {
  const scene = new THREE.Scene(), roots = [], shadowPasses = [];
  const farShadow = { addCasterRoot: r => roots.push(r), removeCasterRoot: r => roots.splice(roots.indexOf(r), 1), invalidate() {} };
  const originalBefore = scene.onBeforeRender, shadowRender = (lights, s) => shadowPasses.push(s.children);
  const renderer = { shadowMap: { enabled: true, autoUpdate: false, needsUpdate: false, render: shadowRender } };
  const batches = createScatterBatches(scene, farShadow);
  const material = new THREE.MeshStandardMaterial();
  const whole = new THREE.BoxGeometry(1, 1, 1), coarse = new THREE.BoxGeometry(1, 1, 1);
  const model = batches.model('rock', [{ geometries: [whole, coarse], material, rel: new THREE.Matrix4() }], 8);
  const view = camera => scene.onBeforeRender(renderer, scene, camera, null);
  const list = name => scene.getObjectByName(name) ?? roots[0].getObjectByName(name);
  return { scene, renderer, batches, model, view, list, roots, shadowPasses, originalBefore, shadowRender, coarse };
}

test('scattered copies are drawn only where the camera looks, and stay listed a while after it turns away', () => {
  const { model, view, list } = setup();
  model.begin();
  model.add(at(0, -20), 0); model.add(at(0, 20), 0); model.add(at(3, -60), 1);
  model.end();
  const north = camera(0, 0, 0, -10), south = camera(0, 0, 0, 10);
  view(north);
  assert.equal(list('Scatter rock').count, 1, 'the copy behind is not drawn');
  assert.equal(list('Scatter rock (level 1)').count, 1, 'each level has its own list');
  const m = new THREE.Matrix4(); list('Scatter rock').getMatrixAt(0, m); assert.equal(m.elements[14], -20);
  assert.ok(list('Scatter rock').boundingSphere.center.distanceTo(new THREE.Vector3(0, 0, -20)) < .01);
  view(south);
  assert.equal(list('Scatter rock').count, 2, 'turning round keeps what it just saw');
  for (let i = 0; i < 45; i++) view(south);
  assert.equal(list('Scatter rock').count, 1, 'and drops it later');
  assert.equal(list('Scatter rock (level 1)').count, 0);
  assert.equal(list('Scatter rock (level 1)').visible, false, 'an empty list is no draw');
});

test('a shadow map gets the copies its light can see, the island\'s map every copy at the coarsest level', () => {
  const { scene, renderer, model, view, list, roots, coarse } = setup();
  model.begin(); model.add(at(0, 20), 0); model.add(at(0, -200), 0); model.end();
  assert.equal(roots.length, 1);
  const island = list('Scatter rock (island shadow)');
  assert.equal(island.count, 2); assert.equal(island.geometry, coarse); assert.equal(island.frustumCulled, false);
  view(camera(0, 0, 0, -10));
  const caster = list('Scatter rock shadow');
  assert.equal(caster.count, 0);
  const sun = new THREE.DirectionalLight(); sun.position.set(0, 100, 10); sun.target.position.set(0, 0, 0); sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
  Object.assign(sun.shadow.camera, { left: -36, right: 36, top: 36, bottom: -36, near: 1, far: 200 }); sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.autoUpdate = false; sun.shadow.needsUpdate = true;
  renderer.shadowMap.needsUpdate = true;
  renderer.shadowMap.render([sun], scene, camera(0, 0, 0, -10));
  assert.equal(caster.count, 1, 'the copy 20 m behind the eye shades; the one 200 m ahead is outside the box');
  assert.equal(caster.visible, true); assert.equal(caster.castShadow, true);
  view(camera(0, 0, 0, -10));
  assert.equal(caster.visible, false, 'never drawn into a view');
  scene.onAfterRender(renderer, scene, camera(0, 0, 0, -10), null);
  assert.equal(caster.visible, true, 'shown between frames, for the dealing of the sun\'s map');
  sun.shadow.needsUpdate = false;
  renderer.shadowMap.render([sun], scene, camera(0, 0, 0, -10));
  assert.equal(caster.count, 1, 'a frame that draws no shadow leaves the list');
});

test('disposing takes the hooks and lists away', () => {
  const { scene, renderer, batches, model, view, roots, originalBefore, shadowRender } = setup();
  model.begin(); model.add(at(0, -20), 0); model.end();
  view(camera(0, 0, 0, -10));
  batches.dispose();
  assert.equal(scene.onBeforeRender, originalBefore);
  assert.equal(renderer.shadowMap.render, shadowRender);
  assert.equal(roots.length, 0);
  assert.equal(scene.children.length, 0);
});
