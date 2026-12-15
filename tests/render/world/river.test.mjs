import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import '../../helpers/register-ts-hooks.mjs';

globalThis.location={search:'?seed=7741'};
const { createRiver }=await import('../../../game/render/world/river.ts');
const { SKIFF }=await import('../../../game/sim/world/field-sites.ts');
const { SEA_LEVEL,coastZ,coastDistance }=await import('../../../game/sim/world/coastal-geography.ts');
const { riverX,heightAt }=await import('../../../game/sim/world/world.ts');

test('the launch wake follows the moving hull and disappears on reset without a second water draw',t=>{
  t.mock.method(THREE.TextureLoader.prototype,'load',()=>new THREE.Texture());
  const scene=new THREE.Scene(),water=createRiver(scene,riverX,heightAt);
  const player=new THREE.Vector3(SKIFF.x,SEA_LEVEL+1.6,SKIFF.z+7);
  const sea=scene.getObjectByName('Open sea — coastal horizon'),strip=scene.getObjectByName('Wrack line');
  const wake=sea.material.uniforms.uSkiff.value;
  assert.equal(scene.getObjectByName('Sea pixel count').geometry,sea.geometry);
  assert.equal(scene.getObjectByName('River surface').material,sea.material);
  assert.ok(scene.getObjectByName('Southern skerries').layers.isEnabled(3));
  scene.userData.skiffPosition=new THREE.Vector3(SKIFF.x,SEA_LEVEL,SKIFF.z);
  water.update(0,player,0);
  assert.deepEqual(wake.toArray(),[SKIFF.x,SKIFF.z,0,0]);
  assert.ok(strip.visible&&strip.position.y===0);
  const camera=new THREE.PerspectiveCamera(69,1.6,.05,16000);
  camera.position.copy(player);camera.lookAt(SKIFF.x,SEA_LEVEL,SKIFF.z);
  const probe=scene.getObjectByName('Sea pixel count');
  let ms=1000;
  t.mock.method(performance,'now',()=>ms);
  water.prepare(camera);
  assert.equal(probe.visible,true);
  probe.onAfterRender();
  ms+=16;water.prepare(camera);
  assert.equal(probe.visible,false,'the shore needs no visibility query every frame');
  ms+=200;water.prepare(camera);
  assert.equal(probe.visible,true,'the probe periodically refreshes before leaving the beach');
  probe.onAfterRender();
  // The inlet moved inland. A point within 30 m of the water still uses the
  // shore's mandatory reflection and would never exercise the inland query.
  const x = -120, z = coastZ(x) + 100;
  assert.ok(coastDistance(x,z)>30);
  camera.position.set(x,heightAt(x,z)+1.6,z);camera.lookAt(SKIFF.x,SEA_LEVEL,SKIFF.z);
  ms+=16;water.update(1,camera.position,0);water.prepare(camera);
  assert.equal(probe.visible,true,'the first inland view can query the sea immediately');
  scene.userData.skiffRunning=true;scene.userData.skiffSpeed=3;
  scene.userData.skiffPosition.z-=12;
  water.update(5,player,0);
  assert.deepEqual(wake.toArray(),[SKIFF.x,SKIFF.z-12,1,1]);
  delete scene.userData.skiffPosition;delete scene.userData.skiffRunning;delete scene.userData.skiffSpeed;
  player.set(0,6,-35);
  water.update(10,player,0);
  assert.deepEqual(wake.toArray(),[0,0,0,0]);
  assert.equal(strip.visible,false);
  water.dispose();
  assert.equal(scene.children.length,0);
  assert.equal(scene.userData.waterRing,undefined);
});
