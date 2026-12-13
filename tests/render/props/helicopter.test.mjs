import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import '../../helpers/register-ts-hooks.mjs';
const { createHelicopter } = await import('../../../game/render/props/helicopter.ts');
const { buildPassengerBay } = await import('../../../game/render/props/helicopter-cabin.ts');
const { createInteraction } = await import('../../../game/render/props/interaction.ts');
const { createCollisionWorld, solidContact, moveCharacter } = await import('../../../game/sim/world/collision.ts');
const { initialState, applyAction } = await import('../../../game/sim/objectives/objectives.ts');
const { guestAction } = await import('../../../game/sim/run/party.ts');
const { RUN } = await import('../../../game/sim/run/run.ts');

async function body() {
  const b = readFileSync(new URL('../../../public/world/helicopter.glb', import.meta.url));
  // Keep the shipped vertex data, indices, names and material bindings. Only
  // image decoding requires the browser in this prop's loader.
  const loader = new GLTFLoader().register(parser => {
    parser.loadTextureImage = async () => new THREE.Texture();
    return { name: 'placeholder images' };
  });
  return loader.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
}

function landing(yaw = .7, load = () => new Promise(()=>{})) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(69, 1.6, .075, 500);
  const el = { style: {}, setAttribute(){}, remove(){} };
  const collisions = createCollisionWorld();
  const ui = createInteraction({ ownerDocument:{ createElement:()=>el }, appendChild(){} }, camera, collisions);
  const pad = { x: 290, z: -33, top: 10.89, yaw };
  let s = { ...initialState(), phase: 'signalSent', signalBy: 'local',
    helicopter: { status:'landed', arrives:6, until:6.75, calls:1 } };
  const h = createHelicopter({ scene, pad, state:()=>s, interaction:ui, collisions, me:'local', load,
    dispatch:a=>{s=applyAction(s,a).state;} });
  const point = (x,y,z) => new THREE.Vector3(x,y,z).applyAxisAngle(new THREE.Vector3(0,1,0),yaw)
    .add(new THREE.Vector3(pad.x,pad.top,pad.z));
  const eye = (x,z,down,y=1.69) => {
    camera.position.copy(point(x,y,z));
    camera.lookAt(point(0,y-Math.abs(x)*Math.tan(down),z)); camera.updateMatrixWorld(true);
    ui.update();
  };
  return { h, pad, ui, scene, collisions, point, eye, camera, state:()=>s };
}

test('the door prompt covers the real side-on view and validates for either hiker on rotated pads',()=>{
  for (const yaw of [0,.5,-1.265,2.185,Math.PI]) for (const sign of [-1,1]) {
    const {h,ui,point,collisions,camera,eye,state}=landing(yaw);
    h.update(.016,0);
    const id = 'helicopter:'+(sign>0?'right':'left');
    const door=ui.position(id);
    assert.ok(door.distanceTo(point(sign*.76,1.35,1.35))<1e-6);
    // Reproduce the original missed prompt. The reticle was on the
    // cabin door but the interaction point was below the player's knees.
    for(const [x,z,pitch,y] of [[2.504,1.8,.30,1.69],[1.75,1.34,.08,1.69],[1.38,1.4,.33,1.69],[1.84,1.38,-.16,1.05]]) {
      eye(sign*x,z,pitch,y);
      assert.equal(ui.focused?.id,id);
      const feet = { ...camera.position, y: camera.position.y - y, crouch: y<1.38 };
      assert.equal(guestAction({type:'board'},'visitor',feet,a=>ui.position(a),Math.random)?.type,'board');
    }
    const p=point(0,1,3.54), q=point(sign*1.38,1.3,1.34);
    const hull=collisions.nearby(p.x,p.z,.4).find(c=>c.tag==='helicopter');
    assert.ok(hull && solidContact(hull,p.x,p.z,.27).depth>0);
    assert.ok(solidContact(hull,q.x,q.z,.27).depth<=0);
    eye(sign*4,1.35,.2);
    assert.equal(ui.focused,undefined);
    eye(sign*2.504,1.8,.3);
    assert.equal(ui.activate(true),true);
    assert.equal(state().repairs.exit,'helicopter');
    h.update(.05,1);
    assert.equal(h.phase,'depart');
    assert.equal(collisions.nearby(p.x,p.z,.4).filter(c=>c.tag==='helicopter').length,0);
    h.dispose();ui.dispose();
    assert.equal(ui.position(id),undefined);
  }
});

test('both passenger doors slide out of the way, without holes when shut or a camera looking into sheet metal',async()=>{
  const {scene}=await body();
  const fit=buildPassengerBay(scene);
  let frame=fit.next();
  while(!frame.done) frame=fit.next();
  const doors=frame.value;
  assert.ok(doors?.children.length>=2);
  const ray = new THREE.Raycaster();
  function visible(origin,direction){
    ray.set(origin,direction.normalize());
    return ray.intersectObject(scene,true).filter(h=>h.distance<2.1);
  }
  for(const s of [-1,1]) {
    const origin=new THREE.Vector3(s*1.74,1.41,1.34), inwards=new THREE.Vector3(-s,0,0);
    doors.position.z=0;scene.updateMatrixWorld(true);
    assert.ok(visible(origin,inwards).some(hit=>hit.object.parent===doors),'closed skin blocks passage');
    doors.position.z=-.93;scene.updateMatrixWorld(true);
    assert.equal(visible(origin,inwards).length,0,'open doorway');
    for(let i=0;i<=10;i++) {
      const t=i*.1, camera=new THREE.Vector3(s*(.18+.14*t),1.54,1.35);
      for(const azimuth of [-.4,0,.4]) {
        const direction=new THREE.Vector3(s,-(3.1+6.5*t)/13,azimuth);
        assert.equal(visible(camera,direction).length,0,'centre of the departing view');
      }
    }
  }
  const fitted=scene.getObjectByName('Rescue cabin');
  assert.ok(Math.abs(new THREE.Box3().setFromObject(fitted,true).min.y)<.001,'four skid shoes rest on the slab');
  for (const [at,axis] of [[[1.51,1.687,2.185],[-1,0,0]],[[.275,1.692,4.27],[0,0,-1]]]) {
    const hits=visible(new THREE.Vector3(...at),new THREE.Vector3(...axis));
    assert.equal(hits[0].object.name,'helicopter_glass','the actual pane remains on the hull');
    assert.equal(hits.find(hit=>hit.object!==hits[0].object)?.object,fitted,'the pilot can be seen through the glazing');
  }
  scene.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose();}});
});

test('one lazily fetched hull is warmed before replacing the proxy and releasing the shared parts once',async()=>{
  const g=await body(), calls=[], warm=[];
  const {h,scene}=landing(0,async path=>{calls.push(path);return g;});
  scene.userData.gpuWarmup={ add:job=>warm.push(job) };
  assert.deepEqual(calls,[]);
  h.update(.016,0);
  await new Promise(resolve=>setImmediate(resolve));
  for (let i=0;i<32;i++) h.update(.016,.016*i);
  assert.deepEqual(calls,['/world/helicopter.glb']);
  assert.equal(warm.length,1);
  assert.equal(warm[0].urgent(),true);
  assert.equal(scene.getObjectByName('Rescue cabin'),undefined);
  warm[0].onDone();h.update(.016,1);
  assert.equal(scene.getObjectByName('Rescue doors').position.z,-.93);
  assert.ok(scene.getObjectByName('Skid contact').visible);
  const gust=scene.getObjectByName('Rotor wash');
  assert.ok(gust.visible);
  const p=gust.geometry.attributes.position, v=new THREE.Vector3();
  for(let i=0;i<p.count;i++){
    v.fromBufferAttribute(p,i);
    assert.ok(Math.hypot(v.x,v.z)<6 && v.y>=0 && v.y<1.2,'litter stays over the slab and below eye height');
  }
  let draws=0,released=0;
  scene.traverseVisible(o=>{if(o.isMesh||o.isSprite)draws++});
  assert.ok(draws<=12,draws+' draws');
  const paint=scene.getObjectByName('helicopter').material;
  paint.addEventListener('dispose',()=>{released++});
  h.dispose();
  assert.equal(released,1);
  assert.equal(scene.children.length,0);
  assert.equal(warm[0].cancelled(),true);
});

test('the approach holds over the crowns and a boarded aircraft clears them before turning',()=>{
  for (const dt of [.01, .04, .1]) {
    const {h,pad,scene,ui,eye,state}=landing(-1.265);
    state().helicopter.status='inbound';
    state().clock=5.8;
    for (let t=0;t<12;t+=dt) h.update(dt,t);
    state().helicopter.status='landed';
    const distance=()=>Math.hypot(h.position.x-pad.x,h.position.z-pad.z);
    let flight=0;
    while (h.phase!=='landed' && flight<20) {
      h.update(dt,flight);
      flight+=dt;
      if (distance()>6) assert.ok(h.position.y>pad.top+40);
    }
    assert.ok(flight>15 && flight<17.5, 'at least 27.5 seconds of the 45 second window after touchdown');
    eye(2.48,1.35,.27);
    assert.ok(ui.activate(true));
    for(let t=0;t<7.15;t+=dt) {
      h.update(dt,t);
      assert.ok(distance()<.01,'stay in the clearing during the passenger shot');
      if(t>3.6)assert.ok(h.position.y>pad.top+41,'the horizon is in sight before the fade');
    }
    const mast=scene.getObjectByName('Main rotor');
    assert.ok(mast.geometry.attributes.position.count>0 && mast.material.transparent);
    assert.equal(scene.getObjectByName('Skid contact').visible,false);
    assert.equal(scene.getObjectByName('Rotor wash').visible,false);
    h.dispose();ui.dispose();
  }
});

test('a late call still gives a partner on the lit pad time to board at the last dawn',()=>{
  const dawn=(RUN.days-1)*24+RUN.dawnHour;
  for (const lead of [.1,1,3,6,9,12]) {
    const {h,pad,ui,state,eye}=landing(.45);
    const s=state(), dt=.025;
    s.clock=dawn-lead/60;
    s.helicopter={status:'inbound',arrives:dawn,until:null,calls:2};
    s.pad={bulbs:true,cable:true,fuel:1.5,lit:true};
    for(let i=0;i<Math.round(lead/dt);i++)h.update(dt,i*dt);
    Object.assign(s,applyAction(s,{type:'time',hours:dawn}).state);
    let flight=0;
    while (h.phase!=='landed' && flight<45) {
      h.update(dt,flight);
      flight+=dt;
      if(Math.hypot(h.position.x-pad.x,h.position.z-pad.z)>6) assert.ok(h.position.y>pad.top+40);
    }
    assert.ok(flight>14 && flight<17.5,`called ${lead}s before dawn, touchdown ${flight.toFixed(2)}s after`);
    Object.assign(s,applyAction(s,{type:'time',hours:dawn+flight/60}).state);
    eye(2.48,1.35,.27);
    assert.ok(ui.activate(true));
    assert.equal(state().repairs.exit,'helicopter');
    h.dispose();ui.dispose();
  }
});

test('waiting in the centre of the pad moves you clear of the cabin before it reaches your eyes',()=>{
  const {h,pad,ui,state,point,collisions}=landing(.85);
  h.force('orbit');
  let p=point(0,0,2), shifted=false;
  for(let i=0;i<500 && h.phase!=='landed';i++){
    h.update(.04,i*.04);
    const q=moveCharacter(p,0,0,1.69,()=>pad.top,collisions);
    assert.ok(Math.hypot(p.x-q.x,p.z-q.z)<.28,'no full metre jump on touchdown');
    const collider=collisions.nearby(q.x,q.z).find(c=>c.tag==='helicopter');
    if(h.position.y<pad.top+1.7) {
      assert.equal(collider.halfX,.94);
      assert.ok(solidContact(collider,q.x,q.z,.24).depth<=0);
      shifted=true;
    }
    if(h.phase!=='landed')assert.equal(ui.entries().some(e=>e.enabled),false,'wait for touchdown');
    p=q;
  }
  assert.ok(shifted);
  state().helicopter.status='gone';
  h.update(.04,20);
  assert.equal(collisions.stats().solids,0);
  h.dispose();ui.dispose();
});
