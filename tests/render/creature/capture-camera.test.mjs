import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const { createCaptureCamera,throwSide } = await import('../../../game/render/creature/capture-camera.ts');
const { createCollisionWorld } = await import('../../../game/sim/world/collision.ts');
const { CAPTURE:C } = await import('../../../game/sim/player/capture.ts');

const p = (x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const stamp = {seconds:0,side:1,slot:0,x:0,y:0,z:0,yaw:0,bike:false,crouch:false};
const floor = ()=>0;

test('the host checks both throws against trunks and avoids a steep drop',()=>{
  const solids=createCollisionWorld();
  const trunk={kind:'capsule',ax:1.75,az:1.96,bx:1.75,bz:1.96,radius:.4,minY:-1,maxY:6};
  assert.equal(throwSide(stamp,0,solids,floor),1);
  solids.replace('woods',[trunk]);
  assert.equal(throwSide(stamp,0,solids,floor),-1);
  solids.replace('woods',[{...trunk,tag:'creature foot'}]);
  assert.equal(throwSide(stamp,0,solids,floor),1);
  assert.equal(throwSide(stamp,0,solids,x=>x>1?-2:0),-1);
});

function trial(hz,reduced=false,side=1) {
  const shot=createCaptureCamera(createCollisionWorld(),floor);
  const c=new THREE.PerspectiveCamera(69,1.6,.075,2000);
  c.position.set(0,1.69,1.4);c.lookAt(0,1,5);
  shot.begin(c,{...stamp,side});
  const body={head:p(0,1.7,1),chest:p(0,1.4,.9),landed:false};
  const frame={forward:p(0,0,1),up:p(0,1,0),bite:p(0,1.7,0),neck:p(.13,1.8,.18)};
  const skull=p(0,1.95,-.2),end=p();
  for(let i=0;i<C.black*hz;i++){
    const t=i/hz;
    body.chest.set(side*Math.max(0,t-C.release)*2,.39,1+Math.max(0,t-C.release)*2);
    shot.update(c,t,skull,frame,body,reduced);
    assert.ok(c.position.toArray().every(Number.isFinite));
    assert.ok(Math.abs(c.quaternion.length()-1)<1e-5);
    assert.ok(c.position.y>.22);
    assert.equal(shot.detached,t>=C.release);
    if(t<C.release)assert.equal(shot.hitFloor,false);
    if(t>=C.gape&&t<=C.lunge){
      const xy=frame.bite.clone().project(c);
      assert.ok(Math.abs(xy.x)<.45&&Math.abs(xy.y)<.6,'the mouth is inside frame at full gape');
    }
    end.copy(c.position);
  }
  assert.ok(shot.hitFloor);
  shot.begin(c,stamp);
  assert.equal(shot.detached,false);assert.equal(shot.hitFloor,false);
  return end;
}

test('the released lens drops clear of the hiker at 25–144 Hz and rests on the same side',()=>{
  const ref=trial(60);
  assert.ok(ref.x<0&&ref.y<.3);
  assert.ok(trial(25).distanceTo(ref)<.08);
  assert.ok(trial(144).distanceTo(ref)<.08);
  assert.ok(trial(60,false,-1).x>0);
});
test('reduced motion maintains a level, higher view',()=>{
  assert.ok(trial(30,true).y>.7);
});
