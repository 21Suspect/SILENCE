import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const THREE = await import('three');
const { buildImpostors } = await import('../../../game/render/world/impostors.ts');

const item = x => ({ x, y: 0, z: 0, yaw: 0, height: 1, width: 1, model: 0 });

test('a set of impostors is one draw: the chunks that can show, nearest first, and every instance in the island-wide shadow', () => {
  const scene = new THREE.Scene(), material = new THREE.MeshBasicMaterial(), casterMaterial = new THREE.MeshBasicMaterial();
  const farShadow = { casters: new THREE.Scene(), invalidated: 0, invalidate() { this.invalidated++; } };
  // Three 128 m chunks along x; the nearest wholly inside the 50 m where the streamed models stand in.
  const built = buildImpostors(scene, [item(600), item(10), item(300), item(610)], undefined, material, 'Distant test', { caster: casterMaterial, farShadow });
  assert.equal(built.meshes.length, 1);
  const [mesh] = built.meshes, geometry = mesh.geometry, x = i => geometry.getAttribute('iPos').array[i * 3];
  built.cull(new THREE.Vector3(0, 0, 0), 50);
  assert.equal(geometry.instanceCount, 3);
  assert.deepEqual([x(0), x(1), x(2)].sort((a, b) => a - b), [300, 600, 610]);
  assert.equal(x(0), 300, 'nearest chunk first');
  assert.ok(mesh.visible);
  // From the far end of the island the order turns round and the chunk at 10 m is back.
  built.cull(new THREE.Vector3(650, 0, 0), 50);
  assert.equal(geometry.instanceCount, 4);
  assert.equal(x(3), 10, 'farthest chunk last');
  // One static caster with every instance, whatever is in view.
  assert.equal(built.casters.length, 1);
  assert.equal(built.casters[0].geometry.instanceCount, 4);
  assert.equal(farShadow.invalidated, 1);
  built.dispose();
  assert.equal(scene.children.length, 0);
  assert.equal(farShadow.casters.children.length, 0);
});
