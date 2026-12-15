import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const { createCrew } = await import('../../../game/render/props/crew.ts');
const { jacketColor } = await import('../../../game/render/props/hiker-model.ts');
const { handRig } = await import('../../../game/render/props/hand-rig.ts');

test('a guest at the same bed clears the lens and shares the loaded bike without owning its resources', () => {
  const scene = new THREE.Scene(), root = new THREE.Group(), mesh = new THREE.Mesh();
  root.name = 'Bicycle'; root.add(mesh);
  const names = ['Bicycle front wheel', 'Bicycle rear wheel', 'Bicycle fork', 'Bicycle crank'];
  for (const name of names) { const g = new THREE.Group(); g.name = name; root.add(g); }
  let disposed = false;
  mesh.geometry.addEventListener('dispose', () => { disposed = true; });
  const crew = createCrew(scene, { loaded: true, root });
  const eye = new THREE.Vector3(0, 1.68, 0);
  const p = { x: 0, y: 0, z: 0, yaw: .65, pitch: -.34, crouch: false, bike: false };
  const poses = new Map([['guest', p]]), tick = () => crew.update(poses, ['local', 'guest'], .033, eye);
  tick(); assert.equal(scene.children.length, 1);
  assert.equal(scene.children[0].visible, false);
  p.z = -4; p.bike = true; p.riding = { heading: .5, slope: .2, lean: -.05, wheel: -1.5, crank: 2, steer: .58 };
  for (let i = 0; i < 30; i++) tick();
  assert.ok(scene.children[0].visible);
  const copy = scene.getObjectByName('Bicycle');
  assert.ok(copy.visible); assert.notEqual(copy, root);
  assert.equal(copy.children[0].geometry, mesh.geometry);
  assert.ok(Math.abs(copy.getObjectByName(names[0]).rotation.x + 1.5) < .001);
  const fork = copy.getObjectByName('Bicycle fork');
  assert.ok(Math.abs(fork.quaternion.angleTo(new THREE.Quaternion())-.58)<.001);
  assert.equal(root.getObjectByName(names[0]).rotation.x, 0);
  scene.updateMatrixWorld(true);
  scene.traverse(o => assert.ok(o.matrixWorld.elements.every(Number.isFinite)));
  p.bike = false; delete p.riding; tick(); assert.equal(copy.visible, false);
  poses.clear(); tick();
  assert.equal(scene.children.length, 0); assert.equal(disposed, false);
  crew.dispose(); mesh.geometry.dispose(); mesh.material.dispose();
});

test('a parked frame and can stay at the cabin when the hiker walks off, then leave with the rider',()=>{
  const root=new THREE.Group(),scene=new THREE.Scene();
  root.name='Bicycle';
  for(const name of ['Bicycle front wheel','Bicycle rear wheel','Bicycle fork','Bicycle crank']){
    const g=new THREE.Group();g.name=name;root.add(g);
  }
  const crew=createCrew(scene,{root,loaded:true});crew.identify(0);
  const eye=new THREE.Vector3(0,1.7,-3),p={x:0,y:0,z:0,pitch:0,yaw:0,slot:2,bike:false,parked:{x:1,y:.3,z:2,yaw:0,slope:.15,loaded:true}};
  const poses=new Map([['guest',p]]);
  const source=new THREE.Group(),original=new THREE.Mesh(new THREE.BoxGeometry(.35,.52,.18));
  source.name='Pickup fuel'; source.visible=false; original.name='Original can';source.add(original);scene.add(source);
  const state={items:{fuel:{kind:'jerry'}},carrying:{guest:'fuel'}};
  const step=()=>{crew.update(poses,['local','guest'],.033,eye,state);scene.updateMatrixWorld(true);};
  step();
  const bike=scene.getObjectByName('Bicycle'),own=root.getObjectByName('Hiker tape');
  assert.notEqual(bike.getObjectByName('Hiker tape').geometry,own.geometry);
  const straps=scene.getObjectByName('Rack straps'),can=bike.parent.getObjectByName('Original can');
  assert.ok(straps.visible);
  const before=can.getWorldPosition(new THREE.Vector3());
  p.z=-205;step();
  assert.equal(scene.getObjectByName('Hiker 3').visible,false);
  assert.equal(bike.visible,true);
  assert.ok(can.getWorldPosition(new THREE.Vector3()).distanceTo(before)<.0001);
  assert.ok(bike.getWorldPosition(new THREE.Vector3()).distanceTo(new THREE.Vector3(1,.3,2))<.0001);
  p.parked.loaded=false;step();assert.equal(straps.visible,false);
  p.bike=true;p.parked=undefined;p.riding={heading:0,lean:0,slope:0,wheel:0,crank:0};p.z=4;step();
  assert.equal(bike.parent.name,'Hiker 3');assert.equal(straps.visible,true);
  assert.ok(can.getWorldPosition(new THREE.Vector3()).distanceTo(before)>1);
  crew.dispose();assert.equal(root.getObjectByName('Hiker tape'),undefined);
  assert.equal(scene.children.length,1);original.geometry.dispose();original.material.dispose();
});

function hiker() {
  const scene=new THREE.Scene(),crew=createCrew(scene),eye=new THREE.Vector3(0,1.66,4);
  const pose={x:0,y:0,z:0,yaw:0,pitch:0,crouch:false,torch:false,bike:false,slot:2};
  const poses=new Map([['guest',pose]]);
  const update=(dt=1/60,state)=>{crew.update(poses,['local','guest'],dt,eye,state);scene.updateMatrixWorld(true);};
  update();
  const actor=scene.getObjectByName('Hiker 3');
  const meshes=[];
  actor.traverse(o=>{if(o.isMesh)meshes.push(o);});
  return {scene,actor,meshes,update,pose,crew};
}

test('a mine or helicopter departure never leaves a duplicate hiker at the exit',()=>{
  const {actor,update,crew}=hiker();
  for(const exit of ['mine','helicopter']){
    assert.ok(actor.visible);
    update(.016,{phase:'escaped',repairs:{exit}});
    assert.equal(actor.visible,false);
    update();
  }
  crew.dispose();
});

test('a coat stays recognisable, a crouch lowers the hood and both boots stay planted', () => {
  const {actor,meshes,update,pose,crew}=hiker();
  assert.equal(new Set([0,1,2,3].map(jacketColor)).size,4);
  assert.equal(meshes.filter(m=>m.visible).length,14);
  assert.equal(meshes.filter(m=>m.name==='Glove').length,2);
  const bounds=()=>new THREE.Box3().setFromObject(actor,true);
  const standing=bounds();
  assert.ok(standing.max.y>1.73&&standing.max.y<1.88);
  assert.ok(Math.abs(standing.min.y)<.005);
  pose.crouch=true;pose.torch=true;
  for(let i=0;i<60;i++)update();
  assert.ok(actor.getObjectByName('Headlamp').visible);
  const down=bounds();
  assert.ok(down.max.y<1.4&&down.max.y>1.18);
  assert.ok(Math.abs(down.min.y)<.005);
  for(const mesh of meshes)for(const attr of Object.values(mesh.geometry.attributes))assert.ok(attr.array.every(Number.isFinite));
  crew.dispose();
});

test('a packet step is spread across the interval, stops at the last pose and snaps past teleports',()=>{
  const {actor,update,pose,crew}=hiker();
  pose.z=-.144;
  const samples=[];
  for(let i=0;i<10;i++){update(.008);samples.push(actor.position.z);}
  assert.ok(samples.every((z,i)=>Math.abs(z+.0144*(i+1))<.001));
  for(let i=0;i<7;i++)update(.016);
  assert.equal(actor.position.z,pose.z,'do not extrapolate into a wall');
  pose.z=23;update();
  assert.equal(actor.position.z,23);
  crew.dispose();
});

test('on a bicycle each ankle follows its own pedal and stays on the correct side',()=>{
  const {meshes,update,pose,crew}=hiker();
  const feet=meshes.filter(m=>m.name==='Boot');
  pose.bike=true;
  for(const crank of [0,.5,1.4,2.5,Math.PI,-Math.PI/2]){
    pose.riding={heading:0,lean:0,slope:0,wheel:crank,crank};
    for(let i=0;i<50;i++)update();
    feet.forEach((foot,i)=>{
      const s=i===0?-1:1;
      const ankle=foot.getWorldPosition(new THREE.Vector3());
      assert.ok(Math.abs(ankle.y-(.418+s*.17*Math.cos(crank)))<.003);
      assert.ok(Math.abs(ankle.z-(.17-s*.17*Math.sin(crank)))<.003);
      assert.ok(Math.abs(ankle.x-s*.145)<.003);
    });
  }
  crew.dispose();
});

test('both hands stay on the swept grips through a full turn',()=>{
  const {meshes,update,pose,crew}=hiker();
  const gloves=meshes.filter(m=>m.name==='Glove'), column=new THREE.Vector3(0,.72,.375);
  assert.equal(gloves.length,2);
  pose.bike=true;
  for(const steer of [0,.61,-.61,.14,-.27,.28,.46,-.53,.1]){
    pose.riding={heading:0,lean:0,slope:0,wheel:0,crank:0,steer};
    for(let i=0;i<50;i++)update();
    gloves.forEach((g,i)=>{
      const hand=g.localToWorld(handRig('handlebar').grip);
      const grip=new THREE.Vector3(i===0?.279:-.279,1.02,.084).sub(column)
        .applyAxisAngle(new THREE.Vector3(0,.18,-.06).normalize(),steer).add(column);
      grip.x*=-1;grip.z*=-1;
      assert.ok(hand.distanceTo(grip)<.002,'glove is centred on the moving grip');
      const forearm=g.parent.parent;
      const bones=new THREE.Vector3(0,-1,0).transformDirection(forearm.matrixWorld);
      const fingers=new THREE.Vector3(0,-1,0).transformDirection(g.matrixWorld);
      const axis=new THREE.Vector3(0,0,1).transformDirection(g.matrixWorld);
      // A swept-back grip sits at an angle to the forearm. Check the fold
      // across the grip separately from the natural tilt along its length.
      assert.ok(bones.angleTo(fingers)<.68);
      assert.ok(bones.projectOnPlane(axis).angleTo(fingers)<.32,'bar never forces a folded wrist');
      const elbow=forearm.getWorldPosition(new THREE.Vector3());
      const shoulder=forearm.parent.getWorldPosition(new THREE.Vector3());
      const wrist=g.getWorldPosition(new THREE.Vector3());
      assert.ok(Math.abs(elbow.x)<.33&&shoulder.y-elbow.y>.22,'low elbows near the ribs');
      assert.ok(elbow.z-wrist.z>.112,'elbows trail the wrists, never folded forward');
    });
  }
  crew.dispose();
});

test('an owned lamp rests at the hip and moves to the hood on a bike so both hands can steer',()=>{
  const {scene,actor,update,pose,crew}=hiker();
  const glass=new THREE.MeshStandardMaterial({emissiveIntensity:0});
  glass.name='small_plastic_torch_glass';
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(.04,.04,.16),glass);
  const source=new THREE.Group();source.name='Small Plastic Torch';source.add(mesh);scene.add(source);
  pose.torchOwned=true;update();
  const lamp=actor.getObjectByName('Hiker torch'),head=actor.getObjectByName('Headlamp');
  const lens=lamp.getObjectByName('Torch shell').children[0].material;
  assert.ok(lamp.visible&&!head.visible);
  assert.notEqual(lens,glass);assert.equal(lens.emissiveIntensity,0);
  assert.ok(lamp.getWorldPosition(new THREE.Vector3()).y<.93);
  pose.torch=true;
  for(let i=0;i<20;i++)update();
  assert.ok(lamp.getWorldPosition(new THREE.Vector3()).y>1.25);
  assert.ok(lens.emissiveIntensity>0);assert.equal(glass.emissiveIntensity,0);
  pose.bike=true;
  pose.riding={heading:0,lean:0,slope:0,wheel:0,crank:0,steer:.38};
  for(let i=0;i<20;i++)update();
  assert.ok(!lamp.visible&&head.visible);
  for(const name of ['Left wrist','Right wrist']){
    const glove=actor.getObjectByName(name).getObjectByName('Glove');
    assert.equal(glove.geometry,crew.hands.get('handlebar',1).geometry);
  }
  pose.torch=false;update();
  assert.ok(!lamp.visible&&!head.visible);
  pose.bike=false;pose.riding=undefined;update();
  assert.ok(lamp.visible&&!head.visible);
  assert.equal(lens.emissiveIntensity,0);
  crew.dispose();mesh.geometry.dispose();glass.dispose();
});

test('a carried item moves to the rack and back without claiming or disposing the pickup asset',()=>{
  const {scene,actor,update,pose,crew}=hiker();
  // jerrycan.glb's origin is below the base. Its handgrip uses this same frame.
  const source=new THREE.Group(),original=new THREE.Mesh(new THREE.BoxGeometry(.35,.526,.18).translate(0,.27,0));
  source.name='Pickup fuel'; source.visible=false; original.name='Original can';source.add(original);scene.add(source);
  let disposed=false;original.geometry.addEventListener('dispose',()=>{disposed=true;});
  const state={items:{fuel:{kind:'jerry'}},carrying:{guest:'fuel'}};
  update(.016,state);
  const copy=actor.getObjectByName('Original can');
  assert.notEqual(copy,original);assert.equal(copy.geometry,original.geometry);
  assert.ok(new THREE.Box3().setFromObject(copy,true).min.y>.1);
  const glove=copy.parent;
  pose.bike=true;update(.016,state);
  assert.notEqual(copy.parent,glove);
  const bounds=new THREE.Box3().setFromObject(copy,true);
  assert.ok(Math.abs(bounds.min.y-.8)<.001);
  assert.ok(bounds.min.z>.64 && bounds.max.z<.85,'can clears the pack and stays on the deck');
  pose.bike=false;update(.016,state);
  assert.equal(copy.parent,glove);
  update();
  assert.equal(actor.getObjectByName('Original can'),undefined);
  crew.dispose();
  assert.equal(disposed,false);
  original.geometry.dispose();original.material.dispose();
});

test('three peer beams aim separately and clear on switch-off, rescue, disconnect and exit', () => {
  const scene=new THREE.Scene(),crew=createCrew(scene),eye=new THREE.Vector3(0,1.69,5);
  const beams=()=>scene.children.filter(o=>o.isSpotLight);
  assert.equal(beams().length,0,'no peer lights in solo');
  crew.identify(0);
  const pool=beams(),ids=['local','a','b','c'];
  assert.equal(pool.length,3);
  const poses=new Map(ids.slice(1).map((id,i)=>[id,{x:2*i,y:0,z:0,pitch:-.3,yaw:i*Math.PI/2,torch:true,bike:false,crouch:false}]));
  const tick=state=>crew.update(poses,ids,1/30,eye,state);
  tick();
  const rays=pool.map(l=>l.target.position.clone().sub(l.position).normalize());
  assert.ok(pool.every(l=>l.intensity>0 && l.target.parent===scene));
  assert.ok(rays.every(v=>v.y<-.2));
  assert.ok(rays[0].z<-.9 && rays[1].x<-.9 && rays[2].z>.9);
  poses.get('a').torch=false;crew.down(new Set(['b']));tick();
  assert.deepEqual(pool.map(l=>l.intensity>0),[false,true,false]);
  poses.delete('c');tick();assert.ok(pool.every(l=>l.intensity===0));
  poses.get('a').torch=true;tick();assert.ok(pool[0].intensity>0);
  tick({phase:'escaped',repairs:{exit:'mine'}});
  assert.ok(pool.every(l=>l.intensity===0));
  assert.ok(beams().every((l,i)=>l===pool[i]));
  crew.dispose();
  assert.ok(pool.every(l=>!l.parent&&!l.target.parent));
});
