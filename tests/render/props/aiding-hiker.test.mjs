import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const {createCollisionWorld}=await import('../../../game/sim/world/collision');
const {createCrew}=await import('../../../game/render/props/crew');
const {createRescueHikers}=await import('../../../game/render/props/rescue-hikers');

const v=(...p)=>new THREE.Vector3(...p);
const flat=()=>0;
function rig(yaw=0,floor=flat) {
  const scene=new THREE.Scene(),crew=createCrew(scene,undefined,undefined,floor);
  const rescue=createRescueHikers(scene,floor,createCollisionWorld(),crew.hands);
  const h={x:Math.sin(yaw)*1.05,y:0,z:Math.cos(yaw)*1.05,yaw,pitch:-.5,slot:0};
  h.y=floor(h.x,h.z);
  const pose={x:0,y:floor(0,0),z:0,yaw:0};
  rescue.update(0,[{id:'p',slot:1,pose}]);
  const patient=rescue.patient('p'), targets=new Map([['h',patient]]);
  const poses=new Map([['h',h]]), ids=['h','p'];
  const frame=(count,help=true)=>{
    crew.aid(help?targets:new Map());
    for(let i=0;i<count;i++)crew.update(poses,ids,1/60,v(3,3,7));
    scene.updateMatrixWorld(true);
  };
  frame(2,false);
  const jacket=crew.torso('h'),root=jacket.parent;
  const named=name=>{
    const nodes=[];
    root.traverse(m=>{if(m.name===name)nodes.push(m);});
    return nodes;
  };
  return {h,crew,rescue,root,jacket,frame,patient,named,dispose(){rescue.dispose();crew.dispose();}};
}

test('holding for aid lowers a remote helper to one knee, leaves the network pose intact and restores their idle grip',()=>{
  const f=rig(),origin=f.root.position.clone(),glove=f.named('Glove')[0];
  const idle=glove.geometry;
  assert.ok(f.jacket.position.y>.89);
  f.frame(14);
  assert.ok(f.jacket.position.y>.60&&f.jacket.position.y<.81);
  f.frame(25);
  assert.ok(f.root.position.distanceTo(origin)<1e-8);
  assert.ok(f.jacket.position.y>.4&&f.jacket.position.y<.48);
  const knees=f.named('Gaiter').map(o=>o.getWorldPosition(v()).y).sort();
  assert.ok(knees[0]>.06&&knees[0]<.13&&knees[1]>.40);
  assert.equal(glove.geometry,f.crew.hands.get('open',-1).geometry);
  const wrist=f.named('Right wrist')[0],first=wrist.getWorldPosition(v());
  f.frame(16);
  assert.ok(wrist.getWorldPosition(v()).distanceTo(first)>.006);
  f.frame(12,false);
  assert.ok(f.jacket.position.y>.54&&f.jacket.position.y<.82);
  f.frame(26,false);
  assert.equal(glove.geometry,idle);
  assert.ok(f.jacket.position.y>.89);
  assert.ok(Math.abs(f.named('Hood')[0].rotation.z)<1e-7);
  for(const leg of f.named('Thigh'))assert.ok(Math.abs(leg.rotation.y)<1e-7);
  f.dispose();
});

test('both hands reach the visible jacket instead of reaching towards the floor beneath it',()=>{
  const f=rig(),ray=new THREE.Raycaster(),down=v(0,-1,0);
  f.frame(50);
  for(const s of [-1,1]) {
    const wrist=f.named(s<0?'Left wrist':'Right wrist')[0];
    const pad=wrist.localToWorld(v(-s*.027,-.104,0));
    ray.set(pad.clone().addScaledVector(down,-.2),down);
    const hit=ray.intersectObject(f.patient.jacket,true)[0];
    assert.ok(hit&&hit.point.distanceTo(pad)<.036);
  }
  f.dispose();
});

test('on a bank the grounded knee and both boots follow the grade from either approach direction',()=>{
  const point=v();
  for(const yaw of [0,Math.PI/2,Math.PI,Math.PI*1.5]) {
    const floor=(x,z)=>1.2+x*.35-z*.23;
    const f=rig(yaw,floor);
    f.frame(45);
    for(const boot of f.named('Boot')) {
      const attr=boot.geometry.attributes.position;
      let min=Infinity;
      for(let j=0;j<attr.count;j++) {
        point.fromBufferAttribute(attr,j).applyMatrix4(boot.matrixWorld);
        min=Math.min(min,point.y-floor(point.x,point.z));
      }
      assert.ok(min>-.006&&min<.028,'sole height '+min);
    }
    const heights=f.named('Gaiter').map(o=>{
      const p=o.getWorldPosition(point);return p.y-floor(p.x,p.z);
    });
    assert.ok(Math.min(...heights)>.07&&Math.min(...heights)<.15);
    f.dispose();
  }
});

test('taking the helper out of play immediately cancels the gesture and frees the target',()=>{
  const f=rig();
  f.frame(41);f.crew.down(new Set(['h','p']));f.frame(1);
  assert.ok(f.jacket.position.y>.89&&!f.root.visible);
  f.rescue.update(.01,[]);
  assert.equal(f.rescue.patient('p'),undefined);
  f.dispose();
});
