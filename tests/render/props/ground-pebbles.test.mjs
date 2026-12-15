import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

globalThis.location = { search: '?seed=7741' };
const { createGroundPebbles } = await import('../../../game/render/props/ground-pebbles.ts');
const { createInteraction } = await import('../../../game/render/props/interaction.ts');
const { pebbleSites } = await import('../../../game/sim/world/pebble-sites.ts');
const [first, second] = pebbleSites(), key = 'pebble:' + first.id;

function setup(t) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const element = { style: {}, remove() {}, setAttribute() {} };
  const container = { ownerDocument: { createElement: () => element }, appendChild() {} };
  const interaction = createInteraction(container, camera, { nearby: () => [] }, { touch: false });
  const taken = new Set(), calls = [];
  let pocket = 0;
  const stones = createGroundPebbles({
    scene, interaction, taken: id => taken.has(id), count: () => pocket,
    heightAt(x, z) { calls.push([x, z]); return x * .2; },
    collect(id) { taken.add(id); pocket++; },
  });
  const player = { x: first.x, z: first.z + 1 };
  camera.position.set(player.x, player.x * .2 + 1.69, player.z);
  stones.update(player);
  camera.lookAt(interaction.position(key)); camera.updateMatrixWorld();
  interaction.update();
  t.after(() => { stones.dispose(); interaction.dispose(); });
  return { scene, camera, stones, interaction, mesh: scene.children[0], taken, calls, player, setCount(n) { pocket = n; } };
}

test('a glance down finds a stone from a walking stride away without interrupting a level view', t => {
  const { camera, interaction, setCount } = setup(t);
  const at = interaction.position(key);
  camera.position.copy(at).add(new THREE.Vector3(0, 1.65, 1.7));
  camera.rotation.set(0,0,0);
  interaction.update();
  assert.equal(interaction.focused, undefined);
  camera.rotation.x = -.3;
  interaction.update();
  assert.equal(interaction.focused?.id, key);
  setCount(3);
  interaction.update();
  assert.equal(interaction.focused, undefined, 'full pockets need a deliberate look');
});

test('looking at a loose pebble pockets only that stone and remote changes work without walking', t => {
  const { stones, interaction, mesh, taken, player } = setup(t);
  const count = mesh.count;
  assert.equal(interaction.focused?.id, key);
  assert.equal(interaction.text, 'Left click to pocket pebble');
  assert.equal(interaction.activate(), true);
  assert.deepEqual([...taken], [first.id]);
  assert.notEqual(interaction.focused?.id, key);
  stones.update(player);
  assert.equal(interaction.position(key), undefined);
  assert.equal(mesh.count, count - 1);
  taken.add(second.id);
  stones.update(player);
  assert.equal(mesh.count, count - 2);
  taken.clear();
  stones.update(player);
  assert.equal(mesh.count, count);
  assert.ok(interaction.position(key));
});

test('a full pocket leaves the stone in place and the nearby case wins a shared aim', t => {
  const { interaction, taken, setCount } = setup(t);
  setCount(3); interaction.update();
  assert.equal(interaction.text, 'Pebbles full · 3/3');
  interaction.activate();
  assert.equal(taken.size, 0);
  setCount(0);
  interaction.register({
    id: 'case:well', position: interaction.position(key).clone(), range: 2.45,
    enabled: () => true, activate() {}, label: 'Search tool case', work: () => ({ seconds: 1.1, verb: 'search tool case' }),
  });
  interaction.update(true, .2, true);
  assert.equal(interaction.focused?.id, 'case:well');
  assert.ok(interaction.progress > 0);
  setCount(3); interaction.update(true, .2, false);
  assert.equal(interaction.focused?.id, 'case:well');
});

test('one local batch follows the slope, caches seating, and releases registrations and GPU resources', t => {
  const { scene, stones, interaction, mesh, calls, player } = setup(t);
  assert.ok(mesh.isInstancedMesh && mesh.material.map.isDataTexture);
  assert.ok(calls.length > 0 && calls.every(([x, z]) => Math.hypot(x - player.x, z - player.z) < 23));
  assert.ok(interaction.entries().length < 8);
  const m = new THREE.Matrix4(); mesh.getMatrixAt(0, m);
  const up = new THREE.Vector3().setFromMatrixColumn(m, 1).normalize();
  assert.ok(up.distanceTo(new THREE.Vector3(-.2, 1, 0).normalize()) < 1e-5);
  const samples = calls.length;
  stones.update(player);
  assert.equal(calls.length, samples);
  stones.update({ x: 700, z: 700 });
  assert.equal(interaction.entries().length, 0);
  assert.equal(mesh.count, 0);
  stones.update(player);
  let disposals = 0;
  for (const resource of [mesh, mesh.geometry, mesh.material, mesh.material.map]) resource.addEventListener('dispose', () => disposals++);
  stones.dispose(); stones.update(player);
  assert.equal(disposals, 4);
  assert.equal(scene.children.length, 0);
  assert.equal(interaction.entries().length, 0);
});
