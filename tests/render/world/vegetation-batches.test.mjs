import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import '../../helpers/register-ts-hooks.mjs';

const { createVegetationBatcher } = await import('../../../game/render/world/vegetation-batches.ts');

test('sector batches preserve the global instance budget and keep independent bounds', () => {
  const group = new THREE.Group(), batches = createVegetationBatcher(group, 16);
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  const definition = { id: 'crowns', geometry, material, capacity: 4 };
  batches.begin();
  for (const x of [0, 1, 64, 65]) {
    batches.place(definition, new THREE.Matrix4().makeTranslation(x, 0, 0), 2);
  }
  assert.equal(batches.allocate(definition, 66, 0), undefined);
  batches.end();
  assert.equal(group.children.length, 2);
  assert.equal(batches.count(definition), 4);
  for (const mesh of group.children) {
    assert.equal(mesh.geometry, geometry);
    assert.ok(mesh.boundingSphere.radius < 5);
    assert.deepEqual(mesh.instanceMatrix.updateRanges, [{ start: 0, count: 32 }]);
  }
  assert.ok(group.children[0].boundingSphere.center.distanceTo(group.children[1].boundingSphere.center) > 60);
  let geometryDisposals = 0;
  geometry.addEventListener('dispose', () => geometryDisposals++);
  for (let step = 0; step < 10; step++) {
    batches.begin();
    batches.place(definition, new THREE.Matrix4().makeTranslation(64, 0, 0));
    batches.end();
  }
  assert.equal(group.children.length, 1);
  assert.equal(geometryDisposals, 0);
  batches.dispose();
  geometry.dispose();
  material.dispose();
});

test('streamed root attributes are private to each sector', () => {
  const group = new THREE.Group(), batches = createVegetationBatcher(group, 16);
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  geometry.setAttribute('rootHeightsA', new THREE.InstancedBufferAttribute(new Float32Array(16), 4));
  const definition = { id: 'trunks', geometry, material, capacity: 4 };
  batches.begin();
  const first = batches.allocate(definition, 0, 0);
  const second = batches.allocate(definition, 64, 0);
  first.mesh.geometry.getAttribute('rootHeightsA').setX(first.index, .25);
  batches.end();
  assert.equal(second.mesh.geometry.getAttribute('rootHeightsA').getX(second.index), 0);
  assert.deepEqual(first.mesh.geometry.getAttribute('rootHeightsA').updateRanges, [{ start: 0, count: 4 }]);
  batches.dispose();
  geometry.dispose();
  material.dispose();
});

/** A camera at the origin, 1.7 m up, looking along -z. */
function viewCamera() {
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, .1, 500);
  camera.position.set(0, 1.7, 0); camera.lookAt(0, 1.7, -10); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  return camera;
}

test('merged batches draw the sectors a camera sees from a near and a far mesh, nearest first', () => {
  const group = new THREE.Group(), batches = createVegetationBatcher(group, 16, { merge: () => true });
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  const definition = { id: 'crowns', geometry, material, capacity: 8 };
  batches.begin();
  // Ahead at 100 m, behind at 64 m, ahead at 20 m: two sectors in view, one out of it.
  for (const z of [-100, 64, -20]) batches.place(definition, new THREE.Matrix4().makeTranslation(0, 0, z), 2);
  batches.end();
  // The sectors are stores, not drawn: only the definition's two meshes are in the group, empty until a camera asks.
  assert.equal(group.children.length, 2);
  assert.ok(group.children.every(mesh => !mesh.visible));
  batches.prepare(viewCamera());
  const [near, far] = group.children;
  assert.equal(near.count, 1); assert.equal(near.instanceMatrix.array[14], -20);
  assert.equal(far.count, 1); assert.equal(far.instanceMatrix.array[14], -100);
  assert.ok(near.visible && far.visible);
  assert.deepEqual(far.instanceMatrix.updateRanges, [{ start: 0, count: 16 }]);
  // Turned round, the sector behind comes in at once; the ones now out of view stay a while (no rewrite each turn).
  const back = viewCamera(); back.lookAt(0, 1.7, 10); back.updateMatrixWorld();
  batches.prepare(back);
  assert.equal(near.count + far.count, 3);
  batches.dispose();
  assert.equal(group.children.length, 0);
  geometry.dispose(); material.dispose();
});

test('merged batches keep a shadow-only definition out of the view and give the shadow pass what its camera sees', () => {
  const group = new THREE.Group(), batches = createVegetationBatcher(group, 16, { merge: () => true });
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  const casters = { id: 'casters', geometry, material, capacity: 8, castShadow: true, shadowOnly: true };
  batches.begin();
  for (const x of [0, 200]) batches.place(casters, new THREE.Matrix4().makeTranslation(x, 0, -20), 2);
  batches.end();
  const [mesh] = group.children;
  assert.equal(group.children.length, 1);
  assert.equal(mesh.userData.shadowOnly, true);
  batches.prepare(viewCamera());
  assert.equal(mesh.visible, false);
  // A sun over the first caster with a 72 m map: only it is in the shadow camera's frustum.
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true; sun.position.set(10, 50, -10); sun.target.position.set(0, 0, -20);
  Object.assign(sun.shadow.camera, { left: -36, right: 36, top: 36, bottom: -36, near: .5, far: 230 }); sun.shadow.camera.updateProjectionMatrix();
  sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
  batches.prepareShadow([sun]);
  assert.equal(mesh.visible, true);
  assert.equal(mesh.count, 1); assert.equal(mesh.instanceMatrix.array[12], 0);
  batches.restore();
  assert.equal(mesh.visible, true);
  batches.dispose(); geometry.dispose(); material.dispose(); sun.dispose();
});

test('merged batches keep a seen caster (the trunks) as one sector of its own, drawn as before', () => {
  const group = new THREE.Group(), batches = createVegetationBatcher(group, 16, { merge: () => true });
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  geometry.setAttribute('rootHeightsA', new THREE.InstancedBufferAttribute(new Float32Array(16), 4));
  const trunks = { id: 'trunks', geometry, material, capacity: 4, castShadow: true };
  batches.begin();
  const first = batches.allocate(trunks, 0, 0), second = batches.allocate(trunks, 64, 0);
  batches.end();
  assert.equal(first.mesh, second.mesh);
  assert.deepEqual([first.index, second.index], [0, 1]);
  assert.equal(group.children.length, 1);
  assert.equal(group.children[0].count, 2);
  batches.dispose(); geometry.dispose(); material.dispose();
});

test('crowns sharing one sector are culled separately without re-uploading a steady view', () => {
  const group = new THREE.Group(), batches = createVegetationBatcher(group, 56, { merge: () => true });
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  const crowns = { id: 'crowns', geometry, material, capacity: 8, cullMembers: true };
  const add = z => batches.place(crowns, new THREE.Matrix4().makeTranslation(0, 0, z), 2);
  batches.begin();
  add(20); add(-20);
  batches.end();
  const [near, far] = group.children, camera = viewCamera();
  batches.prepare(camera);
  assert.equal(near.count, 1);
  assert.equal(near.instanceMatrix.array[14], -20);
  assert.equal(far.count, 0);
  const version = near.instanceMatrix.version;
  for (let i = 0; i < 50; i++) batches.prepare(camera);
  assert.equal(near.instanceMatrix.version, version);
  camera.lookAt(0, 1.7, 10); camera.updateMatrixWorld();
  batches.prepare(camera);
  assert.equal(near.count, 2, 'new crowns appear on the first frame and old ones can linger');
  for (let i = 0; i < 50; i++) batches.prepare(camera);
  assert.equal(near.count, 1);
  assert.equal(near.instanceMatrix.array[14], 20);
  batches.begin();
  add(-20); add(10);
  batches.end();
  batches.prepare(camera);
  assert.equal(near.count, 1, 'a reused slot cannot inherit visibility from the last ring');
  assert.equal(near.instanceMatrix.array[14], 10);
  batches.dispose(); geometry.dispose(); material.dispose();
});

test('crown casters follow the union of light views even within a sector', () => {
  const group = new THREE.Group(), batches = createVegetationBatcher(group, 56, { merge: () => true });
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  const crowns = { id: 'casters', geometry, material, capacity: 8, castShadow: true, shadowOnly: true, cullMembers: true };
  batches.begin();
  for (const x of [-16, 16]) batches.place(crowns, new THREE.Matrix4().makeTranslation(x, 0, 0), 2);
  batches.end();
  const [mesh] = group.children;
  function sunAt(x) {
    const sun = new THREE.DirectionalLight();
    sun.castShadow = true; sun.position.set(x, 40, 4); sun.target.position.set(x, 0, 0);
    sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
    return sun;
  }
  const west = sunAt(-16), east = sunAt(16);
  batches.prepareShadow([east]);
  assert.equal(mesh.count, 1); assert.equal(mesh.instanceMatrix.array[12], 16);
  const version = mesh.instanceMatrix.version;
  batches.prepareShadow([east]);
  assert.equal(mesh.instanceMatrix.version, version);
  batches.prepareShadow([east, west]);
  assert.equal(mesh.count, 2);
  batches.prepareShadow([west]);
  assert.equal(mesh.count, 1); assert.equal(mesh.instanceMatrix.array[12], -16);
  batches.prepareShadow([]);
  assert.equal(mesh.count, 0);
  batches.dispose(); geometry.dispose(); material.dispose(); west.dispose(); east.dispose();
});

test('trunks share wood, with independent camera and sun lists including the correct ground offsets', () => {
  const group = new THREE.Group(), batches = createVegetationBatcher(group, 192, { merge: () => true, shareStatic: true });
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  geometry.setAttribute('rootHeightsA', new THREE.InstancedBufferAttribute(new Float32Array(16), 4));
  const trunks = { id: 'trunks', geometry, material, capacity: 4, castShadow: true, cullMembers: true };
  batches.begin();
  for (const z of [-20, 20]) {
    const handle = batches.place(trunks, new THREE.Matrix4().makeTranslation(0, 0, z), 2);
    handle.mesh.geometry.getAttribute('rootHeightsA').setXYZW(handle.index, z, z * 2, z * 3, z * 4);
  }
  batches.end();
  const [view, cast] = group.children;
  assert.equal(view.castShadow, false);
  assert.equal(cast.castShadow, true);
  assert.equal(cast.userData.shadowOnly, true);
  for (const mesh of [view, cast]) {
    assert.equal(mesh.geometry.index, geometry.index);
    assert.equal(mesh.geometry.getAttribute('position'), geometry.getAttribute('position'));
    assert.notEqual(mesh.geometry.getAttribute('rootHeightsA'), geometry.getAttribute('rootHeightsA'));
  }
  const camera = viewCamera(), sun = new THREE.DirectionalLight();
  sun.castShadow = true; sun.position.set(0, 40, 24); sun.target.position.set(0, 0, 20);
  sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
  batches.prepare(camera);
  assert.equal(view.visible, true);
  assert.equal(cast.visible, false);
  batches.prepareShadow([sun]);
  assert.equal(cast.visible, true);
  assert.equal(view.count, 1); assert.equal(cast.count, 1);
  for (const [mesh, z] of [[view, -20], [cast, 20]]) {
    assert.equal(mesh.instanceMatrix.array[14], z);
    assert.deepEqual([...mesh.geometry.getAttribute('rootHeightsA').array.slice(0, 4)], [z, z * 2, z * 3, z * 4]);
  }
  const version = view.instanceMatrix.version;
  batches.prepareShadow([]);
  batches.restore();
  assert.equal(cast.visible, false);
  assert.equal(view.visible, true);
  assert.equal(view.instanceMatrix.version, version);
  let releases = 0;
  for (const mesh of [view, cast]) mesh.geometry.addEventListener('dispose', () => releases++);
  batches.dispose();
  assert.equal(group.children.length, 0);
  assert.equal(releases, 0, 'retiring a ring must leave sibling vertex buffers intact');
  geometry.dispose();
  assert.equal(releases, 2, 'the source releases all wrappers together');
  material.dispose(); sun.dispose();
});

test('a single plant draw packs its visible slopes and tints with the matching transforms', () => {
  const group = new THREE.Group(), batches = createVegetationBatcher(group, 16, { merge: () => true, shareStatic: true });
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  geometry.setAttribute('plantSlope', new THREE.InstancedBufferAttribute(new Float32Array(6), 2));
  const plants = { id: 'plants', geometry, material, capacity: 3, spatial: false, cullMembers: true };
  batches.begin();
  for (const [i,z] of [15,-10,-45].entries()) {
    const handle = batches.place(plants, new THREE.Matrix4().makeTranslation(0, 0, z), 1);
    handle.mesh.geometry.getAttribute('plantSlope').setXY(handle.index, i, -i);
    handle.mesh.setColorAt(handle.index, new THREE.Color(i*.25, .75, .5));
  }
  batches.end();
  assert.equal(group.children.length, 1);
  const [mesh] = group.children;
  assert.ok(mesh.instanceColor, 'the warmup pass sees the final tint attribute');
  batches.prepare(viewCamera());
  assert.equal(mesh.count, 2);
  assert.deepEqual([...mesh.geometry.getAttribute('plantSlope').array.slice(0, 4)], [1, -1, 2, -2]);
  assert.deepEqual([...mesh.instanceColor.array.slice(0, 6)], [.25, .75, .5, .5, .75, .5]);
  assert.equal(mesh.instanceMatrix.array[14], -10); assert.equal(mesh.instanceMatrix.array[30], -45);
  batches.dispose(); geometry.dispose(); material.dispose();
});
