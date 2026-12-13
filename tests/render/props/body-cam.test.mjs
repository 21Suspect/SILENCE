import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const {createBodyCam}=await import('../../../game/render/props/body-cam.ts');
const {FOREARM,UPPER_ARM}=await import('../../../game/render/props/crew-arm.ts');
const {createFootfalls}=await import('../../../game/sim/noise/noise-scale.ts');
const V=(...a)=>new THREE.Vector3(...a);
function setup(floor=()=>0){
  const scene=new THREE.Scene(),cam=new THREE.PerspectiveCamera(69,16/10,.02,100);
  const rig=createBodyCam(scene,floor);
  const step={phase:0,motion:0,running:0,height:1.69,bodyYaw:0,slot:0};
  cam.position.set(0,1.69,0);cam.rotation.set(-1.18,0,0,'YXZ');
  function feet(){
    const out=[];
    rig.root.traverse(m=>{if(m.name==='Boot')out.push(m.localToWorld(V(0,-.105,-.051)));});
    return out;
  }
  return {scene,cam,rig,step,feet};
}

test('looking down shows the same two boots resting on the deck, level gaze and a capture cost no draws',()=>{
  let samples=0;
  const {scene,cam,rig,step,feet}=setup(()=>{samples++;return 3;});
  const p=V(0,3,0);
  rig.update(p,cam,V(),step,true,false);
  assert.ok(rig.root.visible);
  const soles=feet();
  assert.equal(soles.length,2);
  assert.ok(soles.every(v=>Math.abs(v.y-3)<1e-5));
  assert.ok(soles[0].x<0&&soles[1].x>0);
  cam.rotation.x=-.08;samples=0;
  rig.update(p,cam,V(),step,true,false);
  assert.equal(samples,0);
  assert.ok(!rig.root.getObjectByName('Boot').parent.parent.visible);
  cam.rotation.x=-1.24;rig.update(p,cam,V(),step,false,false);
  assert.ok(scene.children.every(n=>!n.visible));
  rig.dispose();assert.equal(scene.children.length,0);
});

test('each strike of a level walk lands on the surface, and raising a knee leaves the other leg in stance',()=>{
  const {cam,rig,step,feet}=setup();
  let lifted=0;
  const f=createFootfalls();
  step.motion=1;
  for(let i=0;i<240;i++){
    const landed=f.advance(1/60,1.8,false);
    step.phase=f.phase;
    rig.update(V(0,0,-1.8*i/60),cam,V(0,0,-1.8),step,true,false);
    const y=feet().map(v=>v.y);
    assert.ok(Math.abs(Math.min(...y))<.003);
    if(landed)assert.ok(Math.max(...y)<.034);
    if(Math.max(...y)>.067)lifted++;
  }
  assert.ok(lifted>90);rig.dispose();
});

test('both ankles follow the pedals over one full turn, with the rig following bicycle lean',()=>{
  const {cam,rig,step}=setup();
  const bike={root:new THREE.Group(),crankAngle:0,steer:0};
  bike.root.position.set(-5,3,8);bike.root.rotation.set(.11,Math.PI,-.14,'YXZ');
  for(let i=0;i<=80;i++){
    bike.crankAngle=i*Math.PI/40;
    rig.update(V(-5,3,8),cam,V(),step,true,false,bike);
    rig.root.children[0].children.filter(m=>m.name==='Thigh').forEach((leg,j)=>{
      const s=j===0?-1:1, ankle=rig.root.worldToLocal(leg.getObjectByName('Boot').getWorldPosition(V()));
      assert.ok(Math.abs(ankle.y-(.418+s*.17*Math.cos(bike.crankAngle)))<.001);
      assert.ok(Math.abs(ankle.z-(.17-s*.17*Math.sin(bike.crankAngle)))<.001);
    });
  }
  rig.dispose();
});

test('one continuous sleeve follows the exact wrist, elbow and shoulder in all free and steering poses',()=>{
  const {scene,cam,rig,step}=setup();
  const bike={root:new THREE.Group(),crankAngle:0,steer:0};
  bike.root.position.set(-5,3,8);bike.root.rotation.set(.11,Math.PI,-.14,'YXZ');
  const shirt=rig.root.getObjectByName('Left jacket sleeve').material;
  const shader={...THREE.ShaderLib.standard,uniforms:{}};
  shirt.onBeforeCompile(shader,{});
  for(let i=0;i<32;i++){
    step.phase=i*.2;step.slot=Math.floor(i/8);step.bodyYaw=i*.09;
    const passenger=i%4===0,riding=i%4===1||i%4===3;
    bike.steer=.46*Math.sin(step.phase);bike.crankAngle=step.phase;
    rig.update(V(12,1,7),cam,V(.2,0,-1),step,true,false,riding?bike:undefined);
    rig.arms(false,false,passenger);
    rig.root.updateMatrixWorld(true);
    const drawn=[];
    rig.root.traverseVisible(o=>{if(o.isMesh&&/Shoulder|Forearm|Glove|sleeve/.test(o.name))drawn.push(o);});
    assert.equal(drawn.length,2);
    for(const side of ['Left','Right']) {
      const m=rig.root.getObjectByName(side+' jacket sleeve'),w=rig.root.getObjectByName(side+' wrist');
      const right=side==='Right',f=shader.uniforms[right?'uRightFore':'uFore'].value;
      const u=shader.uniforms[right?'uRightUpper':'uUpper'].value;
      assert.equal(m.material,shirt);
      assert.equal(m.receiveShadow,true);assert.equal(m.castShadow,false);
      assert.ok(m.geometry.index.count<33000);
      const fingertip=V(.025,-.103,-.026);
      const expected=w.localToWorld(fingertip.clone().setX(right?.025:-.025));
      assert.ok(m.localToWorld(fingertip).distanceTo(expected)<1e-8);
      const elbow=m.localToWorld(V(0,FOREARM,0).applyMatrix4(f));
      const shoulder=m.localToWorld(V(0,FOREARM+UPPER_ARM,0).applyMatrix4(u));
      assert.ok(elbow.distanceTo(w.parent.getWorldPosition(V()))<1e-8);
      assert.ok(shoulder.distanceTo(w.parent.parent.getWorldPosition(V()))<1e-8);
    }
  }
  rig.arms(true,false,false);
  assert.ok(!rig.root.getObjectByName('Left jacket sleeve').visible&&rig.root.getObjectByName('Right jacket sleeve').visible);
  rig.arms(false,true,false);
  assert.ok(rig.root.getObjectByName('Left jacket sleeve').visible&&!rig.root.getObjectByName('Right jacket sleeve').visible);
  rig.dispose();assert.equal(scene.children.length,0);
});
