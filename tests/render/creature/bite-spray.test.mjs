import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const { createBiteSpray }=await import('../../../game/render/creature/bite-spray.ts');
const { CAPTURE:C }=await import('../../../game/sim/player/capture.ts');
const v=(...args)=>new THREE.Vector3(...args);
function mock() {
  const grip={bite:v(286,11,-338),left:v(-1,0,0),right:v(1,0,0),up:v(0,1,0),forward:v(0,0,1)};
  const scene=new THREE.Scene(),spray=createBiteSpray(scene);
  const pts=()=>Array.from({length:spray.mesh.count},(_,i)=>{
    const m=new THREE.Matrix4();spray.mesh.getMatrixAt(i,m);
    return v().setFromMatrixPosition(m).add(spray.mesh.position);
  });
  return {scene,grip,spray,pts};
}

test('the first drops are at the biting side, then separate as the head lifts away',()=>{
  for(const side of [-1,1]){
    const {scene,grip,spray,pts}=mock(),base=grip.bite.clone();
    spray.update(C.bite-.0001,grip,side,false);assert.equal(spray.mesh.visible,false);
    spray.update(C.bite,grip,side,false);
    assert.ok(pts().length&&pts().every(p=>p.distanceTo(base)<.022));
    grip.bite.y+=2;
    spray.update(C.bite+.09,grip,side,false);
    const flight=pts();
    assert.ok(flight.length>20);
    assert.ok(flight.every(p=>(p.x-base.x)*side>0&&p.distanceTo(base)<.5));
    spray.update(C.release,grip,side,false);
    assert.ok(!spray.mesh.visible);
    spray.dispose();assert.equal(scene.children.length,0);
  }
});

test('frame rate cannot advance or replay a spray and reduced motion hides it',()=>{
  const {spray,grip,pts}=mock();
  spray.update(C.bite+.16,grip,1,false);assert.equal(spray.mesh.visible,false);
  spray.reset();
  spray.update(C.bite,grip,1,false);
  spray.update(C.bite+.13,grip,1,false);
  const jumped=pts();assert.ok(jumped.length);
  spray.reset();
  for(let i=0;i<=13;i++)spray.update(C.bite+i*.01,grip,1,false);
  assert.deepEqual(pts(),jumped);
  spray.update(C.bite+.131,grip,1,true);assert.ok(!spray.mesh.visible);
  spray.reset();assert.equal(spray.mesh.count,0);
  spray.dispose();
});
