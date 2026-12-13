import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import '../../helpers/register-ts-hooks.mjs';

const {createFirstAidHands}=await import('../../../game/render/props/first-aid-hands.ts');
const {createCarryingHand}=await import('../../../game/render/props/hand-pose.ts');
const {buildHand}=await import('../../../game/render/props/hand-model.ts');

function setup(){
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(69,1.6,.075,100);
  camera.position.set(6,1.05,-33);
  camera.rotation.set(-.83,0,0,'YXZ');
  camera.userData.handPose={bodyYaw:0};
  const aid=createFirstAidHands(scene,camera);
  const target=new THREE.Vector3(6,.17,-34);
  const glove=scene.getObjectByName('First aid glove'),pouch=scene.getObjectByName('First aid in hand');
  return {scene,camera,aid,target,glove,pouch};
}

test('the aid roll rises, reaches beside the patient and withdraws with a rigid grip',()=>{
  const {aid,target,camera,glove,pouch}=setup(),points=[];
  assert.ok(!glove.visible&&!pouch.visible);
  assert.equal(pouch.castShadow,false);
  const edge=new THREE.Vector3(.012,.001,.084),initial=target.clone();
  for(let i=0;i<=40;i++) {
    aid.update(i/40,target,3,false);
    assert.ok(glove.visible&&pouch.visible);
    assert.ok(pouch.localToWorld(edge.clone()).distanceTo(glove.position)<1e-8);
    points.push(glove.position.clone());
  }
  assert.ok(target.equals(initial),'the simulation owns the patient position');
  assert.ok(points[10].y>points[0].y+.19);
  assert.ok(points[27].y<points[10].y-.13);
  assert.ok(points[27].distanceTo(target)<points[10].distanceTo(target));
  assert.ok(points[40].distanceTo(points[0])<1e-8);
  camera.updateMatrixWorld();
  const peak=points[10].clone().project(camera);
  assert.ok(peak.x<-.2&&peak.x>-.95&&Math.abs(peak.y)<.65);
  aid.update(undefined,target,3,false);
  assert.ok(!glove.visible&&!pouch.visible);
  aid.dispose();
});

test('the thumb meets the piping and all four fingertips support the actual pouch throughout the press',()=>{
  const {aid,glove,pouch,target}=setup();
  aid.update(.46,target,2,false);
  const rig=buildHand('bulbs','close'),inverse=rig.quaternion.clone().invert();
  const p=pouch.geometry.attributes.position,index=pouch.geometry.index.array;
  const point=new THREE.Vector3(),closest=new THREE.Vector3(),t=new THREE.Triangle();
  for(const [a,b] of rig.ranges) {
    let count=0;
    for(let i=a;i<b&&count<4;i++) {
      point.fromBufferAttribute(rig.geometry.attributes.position,i).sub(rig.grip).applyQuaternion(inverse);
      pouch.worldToLocal(glove.localToWorld(point));
      for(let j=0;j<index.length;j+=3) {
        t.a.fromBufferAttribute(p,index[j]);t.b.fromBufferAttribute(p,index[j+1]);t.c.fromBufferAttribute(p,index[j+2]);
        if(t.closestPointToPoint(point,closest).distanceToSquared(point)<.002**2){count++;break;}
      }
    }
    assert.ok(count>=4);
  }
  rig.geometry.dispose();aid.dispose();
});

test('reduced motion holds still and interrupting care leaves the regular hand and shared textile intact',()=>{
  const {scene,aid,target,camera,glove,pouch}=setup(),hand=createCarryingHand(scene,camera);
  const regular=scene.getObjectByName('Left glove');
  assert.equal(regular.material,glove.material);
  let released=0;
  for(const resource of [pouch.geometry,pouch.material,glove.material])resource.addEventListener('dispose',()=>released++);
  aid.update(.11,target,0,true);
  const position=pouch.position.clone(),orientation=pouch.quaternion.clone();
  aid.update(.9,target,0,true);
  assert.ok(position.equals(pouch.position)&&orientation.equals(pouch.quaternion));
  aid.update(undefined,target,0,true);
  hand.update({kind:'wheel',group:new THREE.Group()},1);
  assert.ok(!glove.visible&&!pouch.visible&&regular.visible);
  aid.dispose();
  assert.equal(scene.children.length,1);assert.equal(released,2);
  hand.dispose();
  assert.equal(scene.children.length,0);assert.equal(released,3);
});
