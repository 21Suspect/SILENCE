import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const { CAPTURE: T } = await import('../../../game/sim/player/capture.ts');
const { characterSupportAt, createCollisionWorld } = await import('../../../game/sim/world/collision.ts');
const { createAttackPose } = await import('../../../game/render/creature/attack-pose.ts');
const { createCaughtHiker } = await import('../../../game/render/props/caught-hiker.ts');
const { createCrew } = await import('../../../game/render/props/crew.ts');
const { isDownedPose } = await import('../../../game/sim/player/downed-pose.ts');
const { createRescueHikers } = await import('../../../game/render/props/rescue-hikers.ts');

const v = (...a) => new THREE.Vector3(...a);
const close = (a,b,epsilon=1e-6) => assert.ok(a.distanceTo(b)<epsilon,`${a.toArray()} ≠ ${b.toArray()}`);
const flat = () => 0;

function testScene({side=1,yaw=0,floor=flat,walls=[],local=false,y=0}={}) {
  const scene=new THREE.Scene(), world=createCollisionWorld(), target=v(Math.sin(yaw)*1.78,y,Math.cos(yaw)*1.78);
  world.replace('walls',walls);
  const pose={x:target.x,y:target.y,z:target.z,yaw:yaw-.8};
  const source={bitePoint(out){out.copy(target).add(v(0,1.58,-.61));},headForward(out){out.set(0,0,1);}};
  const attack=createAttackPose(new THREE.Group(),source);
  const support=walls.length ? (x,z,reference)=>characterSupportAt(x,z,reference,floor,world,.05) : floor;
  const actor=createCaughtHiker(scene,support,world);
  actor.begin(0,pose,local,side);
  function frame(seconds) {
    const step={seconds,side,target};
    attack.stance(step,v(0,y,0),yaw,{anchor:v(),forward:v(),ride:0});
    attack.jacket(step);
    const state=actor.update(seconds,attack.contacts);
    scene.updateMatrixWorld(true);
    return state;
  }
  return {actor,scene,root:scene.getObjectByName('Caught hiker'),goal:attack.contacts,pose,frame};
}

test('the same jacket, hand geometry and rig serve multiple catches without leaking a spare hiker',()=>{
  const scene=new THREE.Scene(), crew=createCrew(scene);
  const actor=createCaughtHiker(scene,flat,createCollisionWorld(),crew.hands);
  actor.prepare(2);
  const root=scene.getObjectByName('Caught hiker');
  assert.equal(root.visible,false);
  actor.prepare(2);
  actor.begin(2,{x:1,y:0,z:2,yaw:0},false);
  assert.equal(scene.getObjectByName('Caught hiker'),root);
  const glove=root.getObjectByName('Glove').geometry;
  let disposed=0;
  glove.addEventListener('dispose',()=>disposed++);
  actor.hide();assert.equal(root.visible,false);
  actor.prepare(1);
  assert.equal(root.parent,null);
  assert.equal(scene.getObjectByName('Caught hiker').getObjectByName('Glove').geometry,glove);
  actor.dispose();assert.equal(disposed,0);
  assert.equal(scene.getObjectByName('Caught hiker'),undefined);
  crew.dispose();assert.equal(disposed,1);
});

test('both shoulders follow the real attack sockets and the hood tilts away from the bite',()=>{
  for(const side of [-1,1]) {
    const {root,goal,frame,actor}=testScene({side,yaw:1.02});
    for(const seconds of [T.clutch,T.hoist,T.gape,T.bite,T.unlock,T.cast,T.release]){
      const body=frame(seconds);
      close(body.left,goal.left);close(body.right,goal.right);close(body.neck,goal.neck);
      close(body.head,root.getObjectByName('Hood').getWorldPosition(v()));
      assert.ok(Math.abs(body.head.distanceTo(body.neck)-Math.hypot(.109,.018))<1e-6);
      if(seconds===T.bite)assert.ok(body.head.distanceTo(goal.bite)>.26);
    }
    actor.dispose();
  }
});

test('the wearer can see the sleeves without looking through the hood, then the whole actor when the camera drops',()=>{
  const {root,actor,frame,pose}=testScene({local:true});
  frame(T.clutch);
  const head=root.getObjectByName('Hood'),jacket=root.getObjectByName('Field jacket');
  assert.equal(head.visible,false);assert.equal(jacket.layers.isEnabled(0),false);
  assert.equal(root.getObjectByName('Shoulder').layers.isEnabled(0),true);
  const first=frame(T.release).chest.clone();
  actor.detach();
  assert.ok(head.visible&&jacket.layers.isEnabled(0));close(first,frame(T.release).chest);
  assert.ok(frame(T.black).landed);
  actor.hide();actor.begin(0,{...pose,crouch:true},true);
  const next=frame(0);
  assert.ok(!next.released&&!next.landed&&!next.settled&&next.impact===0);
  assert.ok(next.head.y<1.28);
  actor.dispose();
});

test('a late observer, a 30 Hz guest and a 144 Hz host agree on the landing and release direction',()=>{
  for(const side of [1,-1]) {
    let last;
    for(const fps of [30,144,0]) {
      const {frame,actor}=testScene({side});
      if(fps)for(let i=0;i/fps<T.black;i++)frame(i/fps);
      const b=frame(T.black);
      assert.ok(b.released&&b.landed&&b.settled);
      assert.ok(b.impact>2&&b.impact<11);
      assert.ok(b.hip.x*side>1.1&&b.hip.z>2.65);
      assert.ok(b.head.y>.1&&b.head.y<.59);
      if(last)close(last,b.head);
      last=b.head.clone();close(last,frame(T.black+.2).head);
      actor.dispose();
    }
  }
});

test('one shadow batch follows the folded body and disappears on pickup, reset and disposal',()=>{
  const {actor,scene,frame}=testScene();
  const shade=scene.children.find(mesh=>mesh.isInstancedMesh);
  frame(0);
  assert.ok(shade.visible&&shade.count===2);
  frame(T.hoist);
  assert.equal(shade.visible,false);
  const b=frame(T.black);
  assert.ok(shade.visible&&shade.count>=3);
  const m=new THREE.Matrix4();
  for(let i=0;i<shade.count;i++) {
    shade.getMatrixAt(i,m);
    const p=v().setFromMatrixPosition(m);
    assert.ok(p.y>=0&&p.y<.03&&p.distanceTo(b.hip)<1.2);
  }
  actor.hide();assert.equal(shade.visible,false);
  actor.dispose();assert.equal(shade.parent,null);
});

test('joint centres remain connected through the fall, with a timed impact and independent limb swing',()=>{
  const {frame,root,actor}=testScene();
  const arm=root.getObjectByName('Shoulder'), elbow=root.getObjectByName('Forearm');
  const foot=root.getObjectByName('Boot'), shin=root.getObjectByName('Gaiter');
  let hit=0, highest=-Infinity, first;
  for(let i=0;i<190;i++) {
    const t=T.release+i/120,b=frame(t);
    const length=(a,b)=>a.getWorldPosition(v()).distanceTo(b.getWorldPosition(v()));
    assert.ok(Math.abs(length(arm,elbow)-.316)<1e-6);
    assert.ok(Math.abs(length(shin,foot)-.411)<1e-6);
    assert.ok(Math.abs(b.orientation.lengthSq()-1)<1e-6);
    assert.ok(Math.abs(b.headOrientation.lengthSq()-1)<1e-6);
    if(!i)first=arm.quaternion.clone();
    if(i===51)assert.ok(first.angleTo(arm.quaternion)>.22);
    if(b.landed&&!hit)hit=t;
    highest=Math.max(highest,b.hip.y);
  }
  assert.ok(highest>1.39&&hit>T.release+.4&&hit<T.release+1);
  actor.dispose();
});

test('a wall interrupts the flight, a deck catches the body and creature colliders provide no support',()=>{
  const wall={kind:'box',x:0,z:3.2,halfX:7,halfZ:.2,yaw:0,minY:0,maxY:4,tag:'wall'};
  const wallScene=testScene({walls:[wall]});
  const stop=wallScene.frame(2.24);
  assert.ok(stop.landed&&stop.head.z<3);
  assert.ok(wallScene.frame(T.black).chest.z<3);
  const {wall:hit,ground}=wallScene.actor.impacts();
  assert.equal(hit.tag,'wall');
  assert.ok(Math.abs(hit.at.z-3)<.001);
  assert.ok(Math.abs(ground.at.y)<.001);
  assert.ok(hit.speed>1.75&&ground.speed>1.3);
  assert.ok(hit.time+.18<ground.time);
  wallScene.actor.begin(0,wallScene.pose,false);
  assert.equal(wallScene.actor.impacts(),undefined);
  wallScene.actor.dispose();
  const deck={...wall,z:2,halfZ:8,minY:1.7,maxY:2,tag:'floor'};
  const deckScene=testScene({y:2,walls:[deck,{...wall,tag:'creature legs'}]});
  const b=deckScene.frame(T.black);
  assert.ok(b.head.y>2.1&&b.head.y<2.6&&b.head.z>3.5);
  assert.ok(b.landed);
  assert.equal(deckScene.actor.impacts().wall.time,Infinity);
  assert.equal(deckScene.actor.impacts().ground.at.y,2);
  deckScene.actor.dispose();
});

test('uphill and downhill throws settle at the actual grade, and the launch travels farther downhill',()=>{
  const times=[];
  for(const slope of [.27,-.23]) {
    const floor=(_x,z)=>(z-1.6)*slope;
    const {frame,actor}=testScene({floor});
    for(let i=0;i<120;i++) {
      const t=T.release+i/90, b=frame(t);
      if(b.landed){times.push(t);break;}
    }
    const b=frame(T.black);
    assert.ok(b.landed);
    assert.ok(b.head.y>floor(b.head.x,b.head.z)+.09);
    assert.ok(b.hip.y<floor(b.hip.x,b.hip.z)+.6);
    actor.dispose();
  }
  assert.equal(times.length,2);
  assert.ok(times[0]+.1<times[1]);
});

test('a new witness restores all landing joints at sub-millimetre precision from the host snapshot',()=>{
  const {root,frame,actor}=testScene({side:-1,yaw:1.2});
  frame(T.clutch);assert.equal(actor.record(),undefined);
  const b=frame(T.black),pose=JSON.parse(JSON.stringify(actor.record()));
  assert.ok(isDownedPose(pose));close(b.hip,v().copy(pose));
  const scene=new THREE.Scene(),rescue=createRescueHikers(scene,flat,createCollisionWorld());
  rescue.update(0,[{id:'p',slot:0,pose}]);
  const after=scene.getObjectByName('Downed hiker 1');
  const meshes=o=>{
    const result=[];
    o.traverse(child=>{if(child.isMesh)result.push(child);});
    return result;
  };
  const before=meshes(root),restored=meshes(after);
  assert.equal(restored.length,before.length);
  before.forEach((m,i)=>{
    const other=restored[i];
    assert.equal(other.name,m.name);
    close(m.getWorldPosition(v()),other.getWorldPosition(v()),.0002);
    const angle=m.getWorldQuaternion(new THREE.Quaternion()).angleTo(other.getWorldQuaternion(new THREE.Quaternion()));
    assert.ok(angle<.0004);
  });
  actor.dispose();rescue.dispose();
});

test('a roll onto the pack keeps the forearms and gloves outside the hood',()=>{
  const point=v();
  for(const slope of [0,-.25]) {
    const {root,frame,actor}=testScene({floor:(_x,z)=>(z-1.6)*slope});
    const sleeves=[];
    root.traverse(m=>{if(['Shoulder','Forearm','Glove'].includes(m.name))sleeves.push(m);});
    let nearest=Infinity;
    for(let i=0;i<42;i++) {
      const {head}=frame(2.4+i/36);
      for(const m of sleeves) {
        const attr=m.geometry.attributes.position;
        for(let j=0;j<attr.count;j++) {
          point.fromBufferAttribute(attr,j).applyMatrix4(m.matrixWorld);
          nearest=Math.min(nearest,head.distanceTo(point));
        }
      }
    }
    assert.ok(nearest>.125,'closest sleeve was '+nearest+' m from hood centre');
    actor.dispose();
  }
});
