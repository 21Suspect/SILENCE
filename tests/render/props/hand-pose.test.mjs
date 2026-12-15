import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import '../../helpers/register-ts-hooks.mjs';

const { CARRY, createTorchHand, createCarryingHand } = await import('../../../game/render/props/hand-pose.ts');
const { fieldGloveGeometry, warmGloves } = await import('../../../game/render/props/field-glove.ts');
const { jacketColor } = await import('../../../game/render/props/hiker-model.ts');
const { UPPER_ARM } = await import('../../../game/render/props/crew-arm.ts');

const kit = () => {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(69, 1.6, .075, 20000);
  const pose = camera.userData.handPose = { phase:0, motion:0, running:0, landing:0, rack:false, reduced:false, slot:0,
    bodyYaw:0, height:1.69, mounted:false };
  const torch = createTorchHand(scene, camera), carry = createCarryingHand(scene, camera);
  const right = scene.getObjectByName('Right glove'), left = scene.getObjectByName('Left glove');
  return { scene, camera, pose, torch, carry, right, left, dispose() { torch.dispose(); carry.dispose(); } };
};
const local = (camera, mesh) => camera.worldToLocal(mesh.position.clone());
const contact = (anchor, model, glove) => assert.ok(model.localToWorld(anchor.clone()).distanceTo(glove.position) < 1e-8);

test('all grips have one indexed surface buffer with finite normals, including the bent ring seams', () => {
  for (const kind of Object.keys(CARRY)) {
    const g = fieldGloveGeometry(kind);
    assert.ok(g.index && g.index.count < 33000, kind);
    assert.equal(g.groups.length, 0);
    assert.equal(g.attributes.thumbPad.array.some(n=>n>0),kind==='torch');
    const {position, normal, uv, color} = g.attributes;
    for (const a of [position, normal, uv, color]) {
      assert.equal(a.count, position.count);
      assert.ok(a.array.every(Number.isFinite), kind);
    }
    const n = new THREE.Vector3();
    for (let i=0; i<normal.count; ++i) {
      if (Math.abs(n.fromBufferAttribute(normal, i).lengthSq()-1) > .0001) assert.fail(kind+' has an invalid normal');
    }
    g.dispose();
  }
});

test('both hands hold the model at its physical grip through lifting, running, a turn and a landing', () => {
  const h = kit(), lamp = new THREE.Group();
  for (const [kind, cfg] of Object.entries(CARRY)) {
    if (kind === 'torch') continue;
    const group = new THREE.Group();
    for (let i=0; i<=15; ++i) {
      const t = i*.05;
      h.camera.position.set(44 + t, 3.2, -126);
      h.camera.rotation.set(.48 * Math.sin(t*7), Math.PI-1+t*3, -.012, 'YXZ');
      h.pose.bodyYaw = Math.PI-1+t*3;
      h.pose.phase = i;
      h.pose.running = h.pose.motion = .93;
      h.pose.landing = i===7 ? .8 : 0;
      h.torch.update(lamp, t, Math.min(1,t*3));
      h.carry.update({group,kind},t);
      assert.ok(h.left.visible && h.right.visible);
      contact(cfg.anchor, group, h.left);
      contact(CARRY.torch.anchor, lamp, h.right);
    }
  }
  h.dispose();
});

test('reduced motion steadies the beam and carried part through a glance across FOV limits', () => {
  const h = kit();
  h.pose.reduced = true;
  for (const fov of [55,95]) for (const aspect of [4/3,16/9,21/9]) {
    h.camera.fov = fov; h.camera.aspect = aspect; h.camera.updateProjectionMatrix();
    for (const kind of Object.keys(CARRY)) {
      const group = new THREE.Group(), hand = kind==='torch' ? h.right : h.left;
      const update = t => kind==='torch' ? h.torch.update(group,t,1) : h.carry.update({kind,group},t);
      h.camera.rotation.set(0,0,0,'YXZ');
      update(0);
      const at = local(h.camera,hand),ahead = hand.position.clone().project(h.camera);
      if(kind!=='torch') assert.ok(ahead.y < -1, kind+' below view at rest');
      else assert.ok(ahead.x<.85 && ahead.x>.25 && ahead.y<-.4 && ahead.y>-.9,'lamp clear of reticle');
      h.camera.position.set(22,4,-323); h.camera.rotation.set(-1.1,.62,-.027,'YXZ');
      Object.assign(h.pose,{phase:1.75, running:1, motion:1, landing:1});
      update(.05);
      const glance = local(h.camera,hand);
      const ndc = hand.position.clone().project(h.camera);
      if(kind==='torch') {
        const lamp=new THREE.Vector3(0,0,-1).applyQuaternion(group.quaternion);
        assert.ok(lamp.dot(h.camera.getWorldDirection(new THREE.Vector3()))>.999,'lens follows the gaze');
        Object.assign(h.pose,{phase:4.16,running:0,motion:0,landing:0});
        update(.10);
        assert.ok(local(h.camera,hand).distanceTo(glance)<1e-9);
      } else {
        assert.ok(hand.position.clone().sub(h.camera.position).distanceTo(at)<1e-9,kind);
        assert.ok(Math.abs(ndc.x)<1 && Math.abs(ndc.y)<1,kind+' visible when looking down to the left');
      }
    }
  }
  h.dispose();
});

test('the wheel, belt, cable, cord and patch hang below the grip and swing with the gait', () => {
  const h=kit();
  for(const kind of ['wheel','belt','cable','cord','patch']) {
    const group=new THREE.Group(), item={kind,group};
    h.pose.motion=0;
    for(let i=0;i<20;i++)h.carry.update(item,i*.05);
    const below=group.localToWorld(new THREE.Vector3(0,CARRY[kind].anchor.y,0)).sub(h.left.position).normalize();
    assert.ok(below.y<-.95,kind);
    const excursion=run=>{
      h.pose.motion=1;h.pose.running=run;
      let a=Infinity,b=-Infinity;
      for(let i=0;i<80;i++) {
        h.pose.phase=i*.18;
        h.carry.update(item,1+i*.025);
        contact(CARRY[kind].anchor,group,h.left);
        a=Math.min(a,h.left.position.z);b=Math.max(b,h.left.position.z);
      }
      return b-a;
    };
    const walk=excursion(0);
    assert.ok(walk>.07 && excursion(1)>walk*1.25,kind);
  }
  h.dispose();
});

test('the two sleeve bones meet at the elbow with grip and wrist fixed across standing and crouched poses', () => {
  const h=kit(), shader={...THREE.ShaderLib.standard,uniforms:{}};
  h.left.material.onBeforeCompile(shader,{});
  const fore=shader.uniforms.uFore.value,upper=shader.uniforms.uUpper.value;
  assert.match(shader.vertexShader,/mat3\(fore\)/);
  h.pose.reduced=true;
  for(const [kind,cfg] of Object.entries(CARRY))if(kind!=='torch') {
    const group=new THREE.Group();
    for(const height of [1.69,1.38,1.05]) {
      h.pose.height=height;
      h.carry.update({group,kind},0);
      assert.ok(cfg.wrist.clone().applyMatrix4(fore).distanceTo(cfg.wrist)<1e-8,kind);
      const e=cfg.elbow.clone().applyMatrix4(fore);
      assert.ok(e.distanceTo(cfg.elbow.clone().applyMatrix4(upper))<1e-8,kind);
      assert.ok(Math.abs(fore.determinant()-1)<1e-8 && Math.abs(upper.determinant()-1)<1e-8,kind);
      contact(cfg.anchor,group,h.left);
    }
  }
  h.dispose();
});

test('both sleeves meet the moving shoulder seams independently while raising and aiming the lamp',()=>{
  const h=kit(),lamp=new THREE.Group(),item={kind:'wheel',group:new THREE.Group()};
  const shader={...THREE.ShaderLib.standard,uniforms:{}};
  h.left.material.onBeforeCompile(shader,{});
  const {uFore,uRightFore,uUpper,uRightUpper}=shader.uniforms;
  assert.notEqual(uFore.value,uRightFore.value);
  assert.notEqual(uUpper.value,uRightUpper.value);
  const up=new THREE.Vector3(0,1,0);
  for(let i=0;i<75;i++){
    const yaw=2.61+i*.035,tilt=Math.sin(i*.14),glance=.83*Math.cos(i*.23);
    h.camera.position.set(12+i*.02,2.1,43);
    h.camera.rotation.set(tilt,yaw+glance,0,'YXZ');
    h.pose.bodyYaw=yaw;
    for(const sign of [-1,1]) {
      const shoulder=new THREE.Vector3(sign*.219,-.26-.052*Math.sin(i*.3),.115-.068*tilt);
      h.pose[sign===1?'rightShoulder':'leftShoulder']=shoulder.applyAxisAngle(up,yaw).add(h.camera.position);
    }
    h.carry.update(item,i*.032);h.torch.update(lamp,i*.032,Math.min(1,i*.043));
    assert.ok(h.pose.leftBusy&&h.pose.rightBusy);
    for(const [glove,cfg,fore,upper,seam] of [
      [h.left,CARRY.wheel,uFore.value,uUpper.value,h.pose.leftShoulder],
      [h.right,CARRY.torch,uRightFore.value,uRightUpper.value,h.pose.rightShoulder],
    ]) {
      const shoulder=cfg.elbow.clone().addScaledVector(cfg.up,UPPER_ARM).applyMatrix4(upper);
      assert.ok(glove.geometry.boundingSphere.containsPoint(shoulder));
      assert.ok(glove.localToWorld(shoulder).distanceTo(seam)<1e-7,glove.name);
      assert.ok(cfg.elbow.clone().applyMatrix4(fore).distanceTo(cfg.elbow.clone().applyMatrix4(upper))<1e-7);
    }
    const bend=new THREE.Quaternion().setFromRotationMatrix(uRightFore.value).angleTo(new THREE.Quaternion());
    assert.ok(bend<.66,'the wrist stays in range at the limits of a glance');
    contact(CARRY.torch.anchor,lamp,h.right);
  }
  h.pose.mounted=true;
  h.carry.update(item,3);h.torch.update(undefined,3,1);
  assert.ok(!h.pose.leftBusy&&!h.pose.rightBusy&&!item.group.visible);
  h.pose.rack=true;
  const can={kind:'jerry',group:new THREE.Group()};
  h.carry.update(can,3.01);
  assert.ok(can.group.visible&&!h.pose.leftBusy,'a rack load stays on the bicycle');
  h.dispose();
});

test('with the lamp lowered both grips counter the legs and reverse together when backing up',()=>{
  const h=kit(),lamp=new THREE.Group(),item={kind:'cord',group:new THREE.Group()};
  const sample=(along,t)=>{
    Object.assign(h.pose,{phase:0,along,motion:1});
    h.carry.update(item,t);h.torch.update(lamp,t,0);
    return [h.left.position.z,h.right.position.z];
  };
  const forward=sample(1,0),side=sample(0,1),back=sample(-1,2);
  assert.ok(forward[0]>side[0]+.04&&forward[1]<side[1]-.04);
  assert.ok(back[0]<side[0]-.04&&back[1]>side[1]+.04);
  h.dispose();
});

test('the wrist settles across a wrapped yaw and reduced motion steadies the grip', () => {
  const h = kit(), model = new THREE.Group();
  const move = i => {
    h.camera.rotation.set(0,i===0 ? Math.PI-.001 : -Math.PI+.001,0,'YXZ');
    h.pose.bodyYaw=h.camera.rotation.y;
    h.torch.update(model,i*.016,1);
    return local(h.camera,h.right);
  };
  const initial=move(0),base=move(1);
  assert.ok(initial.distanceTo(base) < .001);
  h.pose.motion = h.pose.running = 1; h.pose.phase = Math.PI/2;
  const moving = move(2).distanceTo(base);
  h.pose.reduced = true;
  assert.ok(moving>.01 && move(3).distanceTo(base) < moving*.3);
  h.dispose();
});

test('putting down, hiding or strapping gear releases the left hand and leaves its model alone', () => {
  const h = kit(), group = new THREE.Group(), item = {kind:'jerry',group};
  h.carry.update(item,0);
  assert.ok(h.left.visible);
  h.pose.rack = true;
  group.position.set(100,50,5);
  h.carry.update(item,.01);
  assert.ok(!h.left.visible);
  assert.deepEqual(group.position.toArray(),[100,50,5]);
  h.pose.rack = false;
  h.carry.update(item,.02);
  assert.ok(h.left.visible);
  group.visible=false;
  h.carry.update(item,.03);
  assert.ok(!h.left.visible);
  group.visible=true;
  h.carry.update({group,kind:'backpack'},.04);
  assert.ok(!h.left.visible);
  h.carry.update({group,kind:'fuse'},.05);
  assert.ok(h.left.visible);
  h.carry.update(undefined,.06);
  assert.ok(!h.left.visible);
  h.dispose();
});

test('warm-up primes both grips in view, then restores hidden grips without moving a visible hand', () => {
  const h = kit();
  h.camera.position.set(123,1.56,633);
  h.camera.rotation.set(-.35,2.1,0,'YXZ');
  h.pose.bodyYaw=h.camera.rotation.y;
  h.camera.updateMatrixWorld();
  const state = m => [m.visible,m.position.toArray(),m.quaternion.toArray(),m.geometry.uuid];
  for (const lit of [false,true]) {
    if (lit) h.torch.update(new THREE.Group(),1,1);
    const right = state(h.right), left = state(h.left);
    const restore = warmGloves(h.scene,h.camera);
    assert.ok(h.right.visible && h.left.visible);
    assert.notEqual(h.right.geometry,h.left.geometry);
    if(lit) assert.deepEqual(state(h.right),right);
    for (const grip of [h.left,h.right]) assert.ok(grip.position.clone().project(h.camera).toArray().every(n=>Math.abs(n)<1));
    restore();
    assert.deepEqual(state(h.right),right);
    assert.deepEqual(state(h.left),left);
  }
  h.dispose();
});

test('picking up another part reuses the shared textile shader and cached grip, retinting for the connected slot', () => {
  const h = kit(), lamp = new THREE.Group(), item = {kind:'wheel', group:new THREE.Group()};
  h.torch.update(lamp,0,1); h.carry.update(item,0);
  const shell = h.left.geometry, {material} = h.right;
  assert.equal(material,h.left.material);
  assert.equal(h.scene.children.length,2);
  const sample = () => new THREE.Color().fromBufferAttribute(shell.attributes.color, shell.userData.shell[0]);
  const before = sample();
  h.carry.update({kind:'fuse',group:new THREE.Group()},.04);
  h.pose.slot = 1;
  h.torch.update(lamp,.05,1); h.carry.update(item,.05);
  assert.equal(h.left.geometry,shell);
  assert.ok(!before.equals(sample()));
  const expected = new THREE.Color(jacketColor(1));
  assert.ok(Math.abs(expected.r/expected.g-sample().r/sample().g) < .00001);
  const shader = {...THREE.ShaderLib.standard, uniforms:{}};
  material.onBeforeCompile(shader,{});
  assert.equal(shader.uniforms.uHandSpill.value,0);
  h.scene.userData.flashlight = new THREE.SpotLight();
  h.torch.update(lamp,.06,1);
  assert.equal(shader.uniforms.uHandSpill.value,1);
  let disposed=0;
  for (const asset of [shell,material,material.map,material.normalMap]) asset.addEventListener('dispose',()=>disposed++);
  h.torch.dispose();
  assert.equal(disposed,0);
  h.carry.dispose();
  assert.equal(disposed,4);
  assert.equal(h.scene.children.length,0);
});
