import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const THREE = await import('three');
const { buildImpostors, createImpostorAtlas, impostorMaterial, impostorCasterMaterial } = await import('../../../game/render/world/impostors.ts');
const { rangeShadowMoved } = await import('../../../game/render/world/far-forest.ts');

const item = x => ({ x, y: 0, z: 0, yaw: 0, height: 1, width: 1, model: 0 });

test('only extra mountain trees lose their island-wide shadow as their image disappears', () => {
  const atlas = { count: 16, frames: [], albedo: {} }, sun = { value: new THREE.Vector3(0, 1, 0) };
  const eye = new THREE.Vector3(-185, 21, 397), band = [110, 160];
  const island = impostorCasterMaterial(atlas, sun), range = impostorCasterMaterial(atlas, sun, { eye, band });
  assert.equal(island.vertexShader, range.vertexShader, 'same compiled shadow program');
  assert.equal(island.uniforms.uCasterBand.value.y, 0, 'real streamed trees still cast close to the eye');
  assert.equal(range.uniforms.uCasterEye.value, eye);
  assert.deepEqual(range.uniforms.uCasterBand.value.toArray(), [110 ** 2, 160 ** 2]);
  assert.match(range.vertexShader, /smoothstep\(uCasterBand\.x,uCasterBand\.y,dot\(offset,offset\)\)/);
  assert.match(range.fragmentShader, /if\(cover\*vPresence<\.3\)discard/);
  island.dispose();
  range.dispose();
});

test('mine shadows refresh on entering and leaving the range, never for turns, small moves or a vertical lift', () => {
  // These two trees once threw broken shadows onto the mine wall from 36 m away, while fully hidden.
  const stand = Float32Array.of(-195.48,35.48,430.68,21.65, -198.54,35.2,430.42,18.73);
  const last = new THREE.Vector3(0, 0, 0);
  const changed = (x, y, z) => rangeShadowMoved(stand, new THREE.Vector3(x, y, z), last);
  assert.equal(changed(40, 20, 40), false, 'still far from the stand');
  assert.equal(changed(-185, 21, 397), true, 'teleport to the mine');
  assert.equal(changed(-185, 21, 397), false);
  assert.equal(changed(-185, 96, 397), false);
  assert.equal(changed(-185, 21, 370), false, 'both trees still hidden');
  assert.equal(changed(-185, 21, 300), true, 'enter the fade band');
  assert.equal(changed(-185, 21, 295), false, 'short walk');
  assert.equal(changed(-185, 21, 289), true, 'cumulative movement across the fade band');
  assert.equal(changed(40, 20, 40), true, 'the distant stand is fully visible again');
  assert.equal(changed(325, 20, 40), false);
});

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

test('distant trees stagger coverage by stable model and yaw while keeping the same LOD handover', () => {
  const atlas = { count: 16, frames: [], albedo: {}, normals: {} };
  const scene = new THREE.Scene(), eye = { value: new THREE.Vector3() };
  function program(key) {
    const material = impostorMaterial(atlas, scene, eye, { fadeIn: [83,98] }, undefined, key);
    const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
    const shader = { uniforms: {}, vertexShader, fragmentShader };
    material.onBeforeCompile(shader, {});
    material.dispose();
    return shader.fragmentShader;
  }
  const trees = program('tree'), stones = program('scatter');
  assert.match(trees, /float seed=fract\(vYaw.*vRow/);
  assert.doesNotMatch(stones, /float seed=fract\(vYaw/);
  for (const shader of [trees, stones]) {
    const fade = 'lodFadeDiscard(vFade.x,vFade.y)';
    assert.equal(shader.indexOf(fade), shader.lastIndexOf(fade));
    assert.ok(shader.indexOf(fade) > shader.indexOf('dFdx(vAtlasA)'));
    assert.ok(shader.indexOf(fade) < shader.indexOf('uvA=ffView('));
  }
});

test('a frame may be taller than it is wide: the atlas is eight views across and a row a model', () => {
  const renderer = {}, model = { parts: [{ geometry: new THREE.BoxGeometry(2, 8, 2), material: new THREE.MeshStandardMaterial() }] };
  const tall = createImpostorAtlas(renderer, [model, model], { frame: [224, 384] });
  assert.deepEqual([tall.width, tall.height], [224 * 8, 384 * 2]);
  assert.deepEqual([tall.albedo.width, tall.albedo.height, tall.normals.width, tall.normals.height], [1792, 768, 896, 384]);
  const square = createImpostorAtlas(renderer, [model], { frame: 128 });
  assert.deepEqual([square.width, square.height], [1024, 128]);
  tall.dispose(); square.dispose();
});
