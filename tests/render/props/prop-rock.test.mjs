import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
const { dressProp } = await import('../../../game/render/props/prop-materials.ts');

async function dressed(userData) {
  const material = new THREE.MeshStandardMaterial();
  Object.assign(material.userData, userData);
  await dressProp(new THREE.Mesh(new THREE.BufferGeometry(), material));
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader, {});
  return { material, shader };
}

test('a sculpted rock is laid from three axes: every surface chunk it replaces is still there to replace', async () => {
  const { material, shader } = await dressed({ lib: 'cliff', tri: 1, metres: 2.4, lichen: 'rock', lichenMetres: 1.2, lichenTint: [2, 2, 2], soil: 1 });
  for (const chunk of ['map_fragment', 'roughnessmap_fragment', 'metalnessmap_fragment', 'normal_fragment_maps', 'aomap_fragment'])
    assert.ok(!shader.fragmentShader.includes(`#include <${chunk}>`), chunk);
  assert.match(shader.fragmentShader, /vec3 rockTri\(/);
  assert.match(shader.vertexShader, /vRockPos = rockWorld - rockOrigin/);
  assert.equal(shader.uniforms.uRockLichen.value, material.lichenMap);
  assert.ok(material.lichenMap instanceof THREE.Texture, 'the warm-up finds the second scan on the material');
  assert.equal(material.metalnessMap, null);
  assert.equal(shader.uniforms.uRockScale.value.x, 1 / 2.4);
});

test('a sculpted rock reads its macro data from vertex colours, never as a tint', async () => {
  const { material, shader } = await dressed({ lib: 'cliff', tri: 1, vmacro: 1, lichen: 'rock' });
  assert.equal(material.vertexColors, true);
  assert.ok(!shader.fragmentShader.includes('#include <color_fragment>'));
  assert.ok(!shader.fragmentShader.includes('#include <aomap_fragment>'));
  assert.match(shader.fragmentShader, /vec4 propMacro = vColor;/);
});

test('the shipped outcrops carry four-part vertex data and no textures of their own', () => {
  for (const name of ['rock_a', 'rock_b', 'rock_c', 'rock_d', 'minerock', 'tunnelrock']) {
    const b = readFileSync(new URL(`../../../public/world/${name}.glb`, import.meta.url));
    const gltf = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)));
    assert.equal(gltf.images, undefined, name);
    for (const primitive of gltf.meshes.flatMap(m => m.primitives)) {
      const extras = gltf.materials[primitive.material].extras;
      assert.ok(extras.tri && extras.vmacro, name);
      // Three reads a three-part colour as another shader path, without the fourth (lichen) value.
      assert.equal(gltf.accessors[primitive.attributes.COLOR_0].type, 'VEC4', name);
    }
  }
});

test('rust stains only the materials that ask for it', async () => {
  const concrete = await dressed({ lib: 'concrete', stain: [.78, .5, .3] });
  assert.deepEqual(concrete.shader.uniforms.uPropStain.value.toArray(), [.78, .5, .3]);
  assert.match(concrete.shader.fragmentShader, /uPropStain, propMacro\.a/);
  const timber = await dressed({ lib: 'timber' });
  assert.deepEqual(timber.shader.uniforms.uPropStain.value.toArray(), [1, 1, 1]);
});
