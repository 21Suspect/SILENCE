import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const {createCrew}=await import('../../../game/render/props/crew.ts');

test('boot and tyre contacts share one draw, stop in the air and follow a sloped deck',()=>{
  const scene=new THREE.Scene(),eye=new THREE.Vector3(0,1.65,-4);
  let queries=0;
  const crew=createCrew(scene,undefined,undefined,(x,z)=>{queries++;return x*.12-z*.08;});
  const p={x:0,y:0,z:0,pitch:0,yaw:0},poses=new Map([['h',p]]);
  const step=()=>crew.update(poses,['local','h'],.016,eye);
  step();
  const shadows=scene.getObjectByName('Boot and wheel contact');
  assert.equal(shadows.count,2);assert.equal(queries,3);
  const matrix=new THREE.Matrix4();
  for(let i=0;i<2;i++){
    shadows.getMatrixAt(i,matrix);
    const [x,y,z]=new THREE.Vector3().setFromMatrixPosition(matrix).toArray();
    assert.ok(Math.abs(y-(x*.12-z*.08+.012))<.0001);
  }
  step();assert.equal(queries,3,'no resampling while still');
  crew.hide('h');step();assert.equal(shadows.count,0);
  crew.hide();step();assert.equal(shadows.count,2);
  p.y=1.5;for(let i=0;i<8;i++)step();assert.equal(shadows.visible,false);
  crew.dispose();assert.equal(scene.children.length,0);
});

test('three other passengers ride the hull, keep their seats through disconnection and leave the boat untouched',()=>{
  const scene=new THREE.Scene(),boat=new THREE.Group(),eye=new THREE.Vector3(0,1.28,1.12);
  scene.add(boat);
  const crew=createCrew(scene,undefined,boat,()=>0);
  const poses=new Map([1,2,3].map(slot=>['g'+slot,{x:1,y:0,z:1,yaw:0,pitch:0,slot}]));
  const state={phase:'gather',repairs:{exit:null},carrying:{}};
  const tick=()=>{crew.update(poses,['local',...poses.keys()],1/60,eye,state);scene.updateMatrixWorld(true);};
  tick();assert.equal(scene.getObjectByName('Returning crew'),undefined);
  state.phase='escaped';state.repairs.exit='boat';tick();
  const group=scene.getObjectByName('Returning crew');
  assert.equal(group.children.length,3);assert.equal(boat.children.length,0);
  const seats=group.children.map(actor=>actor.position.clone());
  assert.ok(seats[0].x>.3&&seats[1].x<0&&seats[2].z< -1);
  const palms=group.children.map(a=>a.getObjectByName('Left wrist'));
  assert.ok(palms.every(Boolean));
  poses.clear();boat.position.set(0,.39,-14);boat.rotation.set(.043,0,.016);tick();
  assert.equal(group.children.length,3);
  assert.ok(group.matrixWorld.equals(boat.matrixWorld));
  group.children.forEach((a,i)=>assert.ok(a.position.equals(seats[i])));
  assert.equal(scene.getObjectByName('Boot and wheel contact').count,3);
  crew.dispose();assert.deepEqual(scene.children,[boat]);
});
