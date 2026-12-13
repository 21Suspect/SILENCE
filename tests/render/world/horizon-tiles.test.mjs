import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { horizonTiles } from '../../../game/render/world/horizon-tiles.ts';

test('patches share positions and keep every original triangle, winding and bound', () => {
  const mesh = new THREE.PlaneGeometry(90, 90, 12, 12);
  for (let i = 0; i < mesh.attributes.position.count; i++) mesh.attributes.position.setZ(i, Math.sin(i) * 9);
  const patches = horizonTiles(mesh, 12, 3), seen = [], expected = [], v = new THREE.Vector3();
  const triangles = g => Array.from({ length: g.index.count / 3 }, (_, i) => g.index.array.slice(3 * i, 3 * i + 3).join());
  expected.push(...triangles(mesh));
  for (const patch of patches) {
    assert.equal(patch.attributes.position, mesh.attributes.position);
    seen.push(...triangles(patch));
    for (const n of patch.index.array) {
      v.fromBufferAttribute(mesh.attributes.position, n);
      assert.ok(v.distanceTo(patch.boundingSphere.center) < patch.boundingSphere.radius + 1e-8);
    }
  }
  assert.deepEqual(seen.sort(), expected.sort());
});
