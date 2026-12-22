import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const { createForest } = await import('../../../game/render/world/forest.ts');
const { naturalLayout } = await import('../../../game/sim/world/placement.ts');
const { IMPOSTORS_STAND } = await import('../../../game/render/world/tree-range.ts');

/** No network, no canvas: the forest builds with its procedural stand-ins. */
function headless(t) {
  const previous = globalThis.document;
  const context = { createImageData: (w, h) => ({ data: new Uint8ClampedArray(4 * w * h) }), putImageData() {}, beginPath() {}, moveTo() {}, quadraticCurveTo() {}, stroke() {} };
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  t.after(() => { if (previous) globalThis.document = previous; else delete globalThis.document; });
  t.mock.method(THREE.TextureLoader.prototype, 'load', () => new THREE.Texture());
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async () => { throw new Error('offline'); });
  t.mock.method(console, 'warn', () => {});
  t.mock.method(console, 'error', () => {});
}

test('once the impostors stand, trees past 68 m leave the view and only their trunks still cast', async t => {
  headless(t);
  const scene = new THREE.Scene(), player = new THREE.Vector3(16, 0, 16), heightAt = () => 0;
  const layout = naturalLayout({ heightAt });
  const tree = (x, seed) => ({ x: 16 + x, z: 16, y: 0, kind: 2, width: 1, height: 1, yaw: .3, seed });
  const trees = [tree(20, 0), tree(60, 1), tree(80, 2), tree(100, 3)];
  t.mock.method(layout, 'cell', (cx, cz) => ({ trees: trees.filter(o => Math.floor(o.x / 32) === cx && Math.floor(o.z / 32) === cz), young: [], snags: [], scatter: [], rubble: [], deadfall: [], sticks: [], stumps: [], river: [], footprints: [] }));
  const forest = createForest(scene, heightAt, () => .15, player);
  t.after(() => forest.dispose());
  await new Promise(resolve => setImmediate(resolve));
  forest.update(1, player);
  const camera = new THREE.PerspectiveCamera(100, 2, .1, 1000);
  camera.position.set(16, 2, 16); camera.lookAt(216, 2, 16); camera.updateMatrixWorld(true);
  const sun = new THREE.DirectionalLight(); sun.castShadow = true;
  sun.position.set(16, 300, 17); sun.target.position.set(16, 0, 16); sun.updateMatrixWorld(true); sun.target.updateMatrixWorld(true);
  Object.assign(sun.shadow.camera, { left: -200, right: 200, top: 200, bottom: -200, near: 1, far: 600 }); sun.shadow.camera.updateProjectionMatrix();
  const renderer = { shadowMap: { enabled: true, autoUpdate: false, needsUpdate: false, render() {} } };
  const drawn = () => {
    scene.onBeforeRender(renderer, scene, camera, null);
    const view = [], casters = [];
    scene.traverseVisible(o => { if (o.isInstancedMesh && o.count && /Norway spruce/.test(o.name) && !/shadow$/.test(o.name)) view.push(o); });
    renderer.shadowMap.needsUpdate = true; renderer.shadowMap.render([sun], scene, camera);
    scene.traverseVisible(o => { if (o.isInstancedMesh && o.count && /Norway spruce.*shadow$/.test(o.name)) casters.push(o); });
    const count = list => list.reduce((n, m) => n + m.count, 0);
    const result = { view: count(view), casters: count(casters), far: casters.filter(m => / far shadow$/.test(m.name)).reduce((n, m) => n + m.count, 0) };
    scene.onAfterRender(renderer, scene, camera, null);
    return result;
  };
  const before = drawn();
  assert.deepEqual(before, { view: 4, casters: 4, far: 0 }, 'until the impostors stand the streamed trees reach 98 m');
  scene.userData[IMPOSTORS_STAND] = true;
  for (let i = 0; i < 50; i++) forest.update(2 + i, player);
  // The batches keep what left the view for 40 renders (vegetation-batches.ts).
  for (let i = 0; i < 45; i++) scene.onBeforeRender(renderer, scene, camera, null);
  assert.deepEqual(drawn(), { view: 2, casters: 4, far: 2 }, 'the two past 68 + 7.5 m are impostors to the eye, their trunks still shade');
});
