import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const { patchInterior, doorLeafMaterial } = await import('../../../game/render/props/prop-materials.ts');

function check(material) {
  const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
  material.onBeforeCompile(shader,{});
  for(const source of [shader.vertexShader,shader.fragmentShader]) {
    assert.equal(source.match(/varying vec3 vPropWorld;/g)?.length,1);
    assert.equal(source.match(/varying float vLeafSide;/g)?.length,1);
  }
  assert.equal(shader.fragmentShader.match(/uniform mat4 uRoomToLocal;/g)?.length,1);
  assert.ok(shader.uniforms.uRoomToLocal);
}

test('sharing a cabin material across meshes installs one room shader and a clone gets its own',()=>{
  const material=new THREE.MeshStandardMaterial();
  patchInterior(material);
  const key=material.customProgramCacheKey();
  patchInterior(material);
  assert.equal(material.customProgramCacheKey(),key);
  check(material);
  const copy=material.clone();
  patchInterior(copy);
  check(copy);
});

test('a dressed library material already includes the room shader when the chest pass reaches it',()=>{
  const base=new THREE.MeshStandardMaterial();
  base.userData.lib='iron_black';
  const material=doorLeafMaterial(base,1,false);
  const key=material.customProgramCacheKey();
  patchInterior(material);
  assert.equal(material.customProgramCacheKey(),key);
  check(material);
});
