import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const { createRescueCamera }=await import('../../../game/render/props/rescue-view.ts');
const v=(...a)=>new THREE.Vector3(...a);
const flat=()=>0;

test('a moving skull cannot swallow the passenger lens, even during interpolation',()=>{
  const rig=createRescueCamera(),eye=v(),aim=v(0,1.08,0),head=v();
  const world={nearby:()=>[]};
  const go=(block,t)=>rig.place(eye,aim,0,-.18,2.92,0,world,flat,block,t);
  go(undefined,1);
  assert.ok(Math.abs(eye.distanceTo(aim)-2.92)<1e-5);
  for(let i=0;i<180;i++){
    head.set(1.59-i*.018,1.51,2.35);
    go(head,.18);
    assert.ok(eye.distanceTo(head)>.55);
    assert.ok(eye.distanceTo(aim)>1.49);
  }
  for(let i=0;i<60;i++)go(undefined,.18);
  assert.ok(eye.z>2.86&&Math.abs(eye.x)<.001);
});

test('the first shoulder angle inside a wall finds daylight and uses a single collision query',()=>{
  let reads=0;
  const wall={kind:'box',x:0,z:.83,halfX:3,halfZ:.2,yaw:0,minY:0,maxY:4};
  const rig=createRescueCamera(),eye=v(),aim=v(0,1.2,0);
  rig.place(eye,aim,0,-.17,2.92,0,{nearby:()=>{reads++;return [wall];}},flat,undefined,1);
  assert.equal(reads,1);
  assert.ok(eye.z<.52&&eye.distanceTo(aim)>1.18);
});

test('the lens passes below a raised limb, stops in front of one in its path and respects a full orbit',()=>{
  const rig=createRescueCamera(),eye=v(),aim=v(0,1,0);
  const c={kind:'capsule',ax:-1,bx:1,az:2,bz:2,radius:.1,minY:0,maxY:4,heightAt:()=>3};
  const go=yaw=>rig.place(eye,aim,yaw,0,2.92,0,{nearby:()=>[c]},flat,undefined,1);
  go(0);assert.ok(eye.z>2.91);
  c.heightAt=()=>1;
  go(0);assert.ok(eye.z<1.8&&eye.z>1.6);
  go(Math.PI/2);assert.ok(eye.x>2.91);
  go(Math.PI);assert.ok(eye.z< -2.91);
});
