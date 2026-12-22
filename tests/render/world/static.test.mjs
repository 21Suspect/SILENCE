import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import '../../helpers/register-ts-hooks.mjs';

const { freeze } = await import('../../../game/render/world/static.ts');

test('a frozen thing keeps the place it was given, and what is added under it later is still placed', () => {
  const scene = new THREE.Scene(), post = new THREE.Group(), lamp = new THREE.Mesh();
  post.position.set(3, 0, 4); lamp.position.set(0, 2, 0); post.add(lamp); scene.add(post);
  freeze(post);
  const at = new THREE.Vector3().setFromMatrixPosition(lamp.matrixWorld);
  assert.deepEqual(at.toArray(), [3, 2, 4]);
  lamp.position.set(9, 9, 9); scene.updateMatrixWorld();
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(lamp.matrixWorld).toArray(), [3, 2, 4], 'left alone from here on');
  const added = new THREE.Mesh(); added.position.set(1, 0, 0); post.add(added); scene.updateMatrixWorld();
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(added.matrixWorld).toArray(), [4, 0, 4]);
});
