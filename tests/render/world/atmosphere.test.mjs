import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import '../../helpers/register-ts-hooks.mjs';

const { createAtmosphere } = await import('../../../game/render/world/atmosphere.ts');
const { SEA_LEVEL } = await import('../../../game/sim/world/coastal-geography.ts');

test('the helicopter can see real water inside the sky depth band at the horizon', t => {
  // At 1440 × 900 the rescue view saw a dark line through pixel (390,312).
  // Before the lens pass the centre of that strip is on row 316.
  const camera = new THREE.PerspectiveCamera(69, 1440 / 900, .075, 20000);
  camera.position.set(288.44, 68.09 + 1.69, -31.85);
  camera.rotation.set(-.205, -2.836065097847699, 0, 'YXZ');
  camera.updateMatrixWorld();
  const ray = new THREE.Vector3(2 * 390.5 / 1440 - 1, 1 - 2 * 316.5 / 900, 0).unproject(camera).sub(camera.position);
  const point = camera.position.clone().addScaledVector(ray, (SEA_LEVEL - camera.position.y) / ray.y);
  assert.ok(Math.max(Math.abs(point.x), Math.abs(point.z)) < 16000, 'the ray hits the sea mesh');
  const depth = Math.fround(point.project(camera).z * .5 + .5);
  assert.ok(depth >= .999999 && depth < 1, `water depth ${depth}`);

  // Check both generated programs without a GPU. The separate water pass already
  // resolved occlusion, so it must override the far-depth sky heuristic.
  const material = t.mock.method(THREE.ShaderMaterial.prototype, 'setValues');
  const atmosphere = createAtmosphere({ capabilities: { maxSamples: 4 } }, new THREE.Scene(), camera, { bind() {} }, new THREE.DirectionalLight());
  atmosphere.dispose();
  const programs = material.mock.calls.map(c => c.arguments[0]?.fragmentShader).filter(s => s?.includes('bool waterVisible'));
  assert.equal(programs.length, 2);
  for (const program of programs) {
    const guard = program.match(/if\s*\(([^()]+)\)\s*\{\s*float reach=length\(view\)/);
    assert.ok(guard, 'found the aerial perspective branch');
    assert.match(guard[1], /waterVisible\s*\|\|/, 'keep the visible sea in haze all the way to the sky');
  }
});
