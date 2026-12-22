import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import '../../helpers/register-ts-hooks.mjs';
const { createPois } = await import('../../../game/render/props/pois.ts');

const wait = () => new Promise(resolve => setTimeout(resolve, 0));

test('a placed prop drawn whole casts its shadow with the level within 1 cm, and is whole again after', async t => {
  // One level of 4 triangles (error 3 mm) and one of 2 (3 cm), over a box of 12.
  const data = new Uint16Array([0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7, 0, 1, 2, 2, 1, 3]).buffer;
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, arrayBuffer: async () => data }));
  const lods = { crate: { url: '/x.bin', prims: [{ vertices: 24, indices: 36 }], levels: [
    { error: .003, triangles: 4, prims: [{ offset: 0, count: 12, wide: false }] },
    { error: .03, triangles: 2, prims: [{ offset: 24, count: 6, wide: false }] },
  ] } };
  const load = async () => {
    const scene = new THREE.Group(), box = new THREE.BoxGeometry(1, 1, 1);
    box.clearGroups();
    scene.add(new THREE.Mesh(box, new THREE.MeshStandardMaterial()));
    return { scene };
  };
  const scene = new THREE.Scene();
  const pois = createPois(scene, () => 0, undefined, { assets: { crate: { url: '/c.glb', radius: 1 } }, placements: [{ id: 'c', asset: 'crate', x: 0, z: 0, yaw: 0 }], scatter: [], load, lods, pixelAngle: () => 1e-6 });
  t.after(() => pois.dispose());
  for (let i = 0; i < 6 && !pois.object('c'); i++) { pois.update(new THREE.Vector3(1, 0, 0)); await wait(); }
  pois.update(new THREE.Vector3(1.01, 0, 0));
  const mesh = pois.object('c').children[0], geometry = mesh.geometry;
  assert.equal(geometry.index.count, 36, 'seen close, it is drawn whole');
  mesh.onBeforeShadow(null, mesh, null, null, geometry, null, null);
  assert.equal(geometry.index.count, 12, 'its shadow takes the 3 mm level; the 3 cm one is too coarse for a shadow');
  mesh.onAfterShadow(null, mesh, null, null, geometry, null, null);
  assert.equal(geometry.index.count, 36);
});
