import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const { createCollisionWorld } = await import('../../../game/sim/world/collision');
const { createCrew } = await import('../../../game/render/props/crew');
const { createRescueHikers } = await import('../../../game/render/props/rescue-hikers');

const v=(...p)=>new THREE.Vector3(...p);
const origin={x:0,y:0,z:0};
const pad=(id,slot,x)=>({id,slot,pose:{x,y:0,z:0,yaw:.7}});
function sceneWithFloor(support=()=>0) {
  const scene=new THREE.Scene(),crew=createCrew(scene);
  const rescue=createRescueHikers(scene,support,createCollisionWorld(),crew.hands);
  const root=(slot=0)=>scene.getObjectByName('Downed hiker '+(slot+1));
  function step(people,dt=1/60) {rescue.update(dt,people);scene.updateMatrixWorld(true);}
  return {scene,crew,rescue,root,step,close(){rescue.dispose();crew.dispose();}};
}

test('multiple fallen hikers stay in their own jackets and require no simulation while resting',()=>{
  let reads=0;
  const f=sceneWithFloor(()=>{reads++;return 0;});
  const first=pad('first',0,1.3),other=pad('other',2,-1.7);
  f.step([first,other]);
  const a=f.root(),b=f.root(2),n=reads;
  assert.ok(a&&b&&n>0);
  assert.ok(Math.abs(a.position.x-1.3)<.18&&Math.abs(b.position.x+1.7)<.18);
  for(let i=0;i<80;i++)f.step(structuredClone([other,first]));
  assert.equal(reads,n);
  f.step([other]);assert.equal(a.parent,null);assert.equal(f.root(2),b);
  f.step([{...other,slot:1}]);assert.equal(b.parent,null);assert.ok(f.root(1));
  f.step([]);assert.equal(f.root(1),undefined);
  assert.equal(f.scene.children.filter(node=>node.isInstancedMesh).length,0);
  f.close();
});

test('set-down supports both directions of a bank, without kicking the passenger into the air',()=>{
  for(const grade of [-.47,.35,.64]) {
    const height=(x,z)=>2.7+grade*(x*.92+z*.38), f=sceneWithFloor(height);
    for(const yaw of [0,.9,1.9,3.1]) {
      const pose={x:0,y:2.7,z:0,yaw};
      f.step([{id:'b',slot:0,pose}]);
      const p=f.root().position;
      assert.ok(Math.hypot(p.x,p.z)<.2);
      assert.ok(p.y-height(p.x,p.z)>.1&&p.y-height(p.x,p.z)<.5);
      const head=f.root().getObjectByName('Hood').getWorldPosition(v());
      assert.ok(head.y-height(head.x,head.z)>.1&&head.y-height(head.x,head.z)<.48);
    }
    f.close();
  }
});

test('shoulders, loose hands and knee supports follow the actual moving carrier jacket',()=>{
  const f=sceneWithFloor(),person=pad('down',0,0),helper={...origin,yaw:1.04,pitch:0};
  const poses=new Map([['helper',helper]]);
  f.crew.carry(new Set(['helper']));f.crew.down(new Set(['down']));
  for(let i=0;i<70;i++) {
    helper.z=-.022*i;
    f.crew.update(poses,['helper','down'],1/60,v(2,2,6));
    const torso=f.crew.torso('helper');
    person.carrier={...helper,root:torso};
    f.step([person]);
    const inJacket=m=>torso.worldToLocal(m.getWorldPosition(v()));
    const hip=inJacket(f.root());
    assert.ok(hip.distanceTo(v(0,.133,.291))<1e-5);
    for(const [name,target] of [['Gaiter',v(.308,.068,-.061)],['Glove',v(.158,.491,-.202)]]) {
      let count=0;
      f.root().traverse(m=>{
        if(m.name!==name)return;
        const p=inJacket(m);p.x=Math.abs(p.x);
        assert.ok(p.distanceTo(target)<.023);
        count++;
      });
      assert.equal(count,2);
    }
  }
  f.close();
});

test('the load swings after a stop, then damps without moving the carrier attachment',()=>{
  const f=sceneWithFloor(),person=pad('p',0,0);
  person.carrier={...origin,yaw:0};
  f.step([person]);
  const foot=f.root().getObjectByName('Boot'),hip=f.root().position;
  const atRest=foot.getWorldPosition(v()).sub(hip),pos=()=>foot.getWorldPosition(v()).sub(hip);
  for(let i=0;i<60;i++) {
    person.carrier.z-=1.6/60;
    f.step([person]);
  }
  for(let i=0;i<8;i++)f.step([person]);
  assert.ok(pos().distanceTo(atRest)>.025);
  for(let i=0;i<180;i++)f.step([person]);
  assert.ok(pos().distanceTo(atRest)<.003);
  f.close();
});

test('the helper sees sleeves without a hood through the lens and lowers the same hiker gently',()=>{
  const f=sceneWithFloor(),person=pad('p',0,0);
  person.pose.z=-1.05;
  f.step([person]);
  const root=f.root(),floor=root.position.clone();
  const head=root.getObjectByName('Hood'),coat=root.getObjectByName('Field jacket');
  let previous=floor.clone(),side=0;
  for(const carrying of [true,false]) {
    person.carrier=carrying?{...origin,yaw:0,local:true}:undefined;
    for(let i=0;i<55;i++){
      f.step([person]);
      assert.equal(f.root(),root);
      assert.ok(root.position.distanceTo(previous)<.18);
      assert.ok(root.position.y>.16&&root.position.y<1.46);
      previous.copy(root.position);
      side=Math.max(side,Math.abs(root.position.x));
    }
    assert.equal(head.visible,!carrying);
    assert.equal(coat.layers.isEnabled(0),!carrying);
    assert.ok(root.getObjectByName('Glove').layers.isEnabled(0));
  }
  assert.ok(side>.42);
  assert.ok(root.position.distanceTo(floor)<1e-5);
  f.close();
});
