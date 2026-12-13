import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const {hikerModel}=await import('../../../game/render/props/hiker-model.ts');
const {createCrew}=await import('../../../game/render/props/crew.ts');
const {handRig}=await import('../../../game/render/props/hand-rig.ts');
const {UPPER_ARM,FOREARM}=await import('../../../game/render/props/crew-arm.ts');

const position=o=>o.getWorldPosition(new THREE.Vector3());
const down=o=>new THREE.Vector3(0,-1,0).transformDirection(o.matrixWorld);
const nearly=(a,b)=>assert.ok(Math.abs(a-b)<.00001,a+' != '+b);

function checkArm(side,kind,item){
  const {arm,elbow,wrist,glove}=side;
  nearly(position(arm).distanceTo(position(elbow)),UPPER_ARM);
  nearly(position(elbow).distanceTo(position(wrist)),FOREARM);
  nearly(position(wrist).distanceTo(position(glove)),0);
  assert.ok(down(glove).angleTo(down(elbow))<.55,kind+' bends the wrist too far');
  if(item){
    const rig=handRig(kind),anchor=rig.anchor;
    const contact=glove.localToWorld(rig.grip);
    nearly(contact.distanceTo(item.localToWorld(anchor)),0);
  }
}

test('forearms meet both wrists, every hand-held object and the bench poses',()=>{
  const rig=hikerModel(0),[left,right]=rig.sides,part=new THREE.Group(),lamp=new THREE.Group();
  for(const low of [0,.5,1]){
    rig.torso.position.set(0,.904-.416*low,.075*low);
    rig.torso.rotation.set(-.035-.3*low,0,0,'YXZ');
    for(const side of rig.sides){
      side.hold.free(-.18+low*.28,.14*side.s,.4+.5*low);rig.root.updateMatrixWorld(true);
      checkArm(side,'idle');
    }
    for (const kind of ['jerry','fuse','bulbs','patch','belt','wheel','cord','cable']){
      for(const stride of [-1,0,1]){
        left.hold.carry(kind,part,low,stride);rig.root.updateMatrixWorld(true);
        checkArm(left,kind,part);
        if(kind==='jerry'){
          const bounds=new THREE.Box3(new THREE.Vector3(-.175,.007,-.093),new THREE.Vector3(.175,.533,.093)).applyMatrix4(part.matrixWorld);
          assert.ok(bounds.min.y>.035,'can clears the ground');
        }
      }
    }
    for(const pitch of [-1.25,0,1.3])for(const yaw of [-.35,0,.35]){
      right.hold.torch(lamp,pitch,yaw);rig.root.updateMatrixWorld(true);
      checkArm(right,'torch',lamp);
      const beam=new THREE.Vector3(0,0,-1).transformDirection(lamp.matrixWorld);
      const aim=new THREE.Vector3(0,0,-1).applyEuler(new THREE.Euler(pitch,yaw,0,'YXZ'));
      nearly(beam.distanceTo(aim),0);
      const thumb=new THREE.Vector3(0,0,-1).transformDirection(right.glove.matrixWorld);
      assert.ok(thumb.dot(beam)<-.99,'torch points away from the thumb');
      if(pitch===0){
        const palm=new THREE.Vector3(-1,0,0).transformDirection(right.glove.matrixWorld);
        assert.ok(palm.y<-.8,'palm faces down');
        assert.ok(position(right.arm).y-position(right.elbow).y>.17);
      }
    }
  }
  rig.torso.position.set(0,.458,0);rig.torso.rotation.set(-.158,0,0);
  for(const side of rig.sides){
    side.hold.rest(.61);rig.root.updateMatrixWorld(true);checkArm(side,'seated');
  }
  rig.dispose();
});

test('salvage hangs at the hip with the weight below the hand, and lifts clear through the entire crouch',()=>{
  const rig=hikerModel(0),left=rig.sides[0],item=new THREE.Group();
  for(const kind of ['jerry','cable','belt','wheel','cord','patch','fuse','bulbs']){
    const grip=handRig(kind).grip;
    for(let i=0;i<=40;i++)for(const stride of [0,-1,1]){
      const low=i/40;
      rig.torso.position.set(0,.904-.416*low-(stride?.067:0),.075*low);
      rig.torso.rotation.set(-.035-.3*low,0,0,'YXZ');
      left.hold.carry(kind,item,low,stride);rig.root.updateMatrixWorld(true);
      checkArm(left,kind,item);
      const contact=left.glove.localToWorld(grip.clone());
      if(i===0){
        const height=contact.y-rig.torso.position.y;
        assert.ok(contact.x<-.27&&height<(kind==='bulbs'?.16:.02),kind+' beside the hip');
        assert.ok(position(left.elbow).x>-.36,kind+' elbow tucked');
        if(['cable','wheel','belt','patch'].includes(kind)){
          const toCentre=new THREE.Vector3(1,0,0).transformDirection(item.matrixWorld);
          assert.ok(toCentre.y<-.9,kind+' hangs from the upper rim');
        }
      }
      if(kind==='cable')assert.ok(contact.y>.655,'61.6 cm cable tail stays off the ground');
      if(kind==='jerry')assert.ok(contact.y>.61,'can stays above ground');
    }
  }
  rig.dispose();
});

test('raising a torch keeps the wrist straight even while looking up and down mid-turn',()=>{
  const rig=hikerModel(0),right=rig.sides[1],lamp=new THREE.Group();
  const q=new THREE.Quaternion(),old=new THREE.Quaternion();
  rig.torso.position.y=.904;
  for(const lift of [.2,.45,.6,.75])for(const yaw of [-.45,0,.45]){
    for(let i=-40;i<=40;i++){
      right.hold.torch(lamp,i*.033,yaw,lift,0,1);
      rig.root.updateMatrixWorld(true);
      right.glove.parent.getWorldQuaternion(q);
      if(i>-40)assert.ok(q.angleTo(old)<.09,'an aim change cannot flip the lowered grip');
      old.copy(q);
      assert.ok(down(right.glove).angleTo(down(right.elbow))<.55);
    }
  }
  rig.dispose();
});

test('a moving load swings with the stride and comes to rest after the hiker stops',()=>{
  const scene=new THREE.Scene(),crew=createCrew(scene),eye=new THREE.Vector3(0,1.66,4);
  const source=new THREE.Group(),original=new THREE.Mesh(new THREE.BoxGeometry(.36,.03,.36));
  source.name='Pickup rim';source.visible=false;original.name='Wheel';source.add(original);scene.add(source);
  const state={items:{rim:{kind:'wheel'}},carrying:{b:'rim'}};
  const pose={x:0,y:0,z:0,slot:1,yaw:0,pitch:0,crouch:false,torch:false,bike:false};
  const poses=new Map([['b',pose]]);
  const tick=()=>{
    crew.update(poses,['a','b'],1/60,eye,state);scene.updateMatrixWorld(true);
    const actor=scene.getObjectByName('Hiker 2'),wheel=actor.getObjectByName('Wheel');
    return actor.worldToLocal(position(wheel)).z;
  };
  const start=tick(),samples=[];
  for(let i=0;i<120;i++){if(!(i%5))pose.z-=.18;samples.push(tick());}
  const stop=Array.from({length:80},tick);
  assert.ok(Math.max(...samples)-Math.min(...samples)>.12);
  assert.ok(Math.abs(stop[0]-samples.at(-1))<.04,'no jump at the last packet');
  assert.ok(Math.abs(stop.at(-1)-start)<.003,'the load settles at rest');
  crew.dispose();original.geometry.dispose();original.material.dispose();
});

test('one carrier per fallen hiker, with a matching first-person support frame and a smooth lift',()=>{
  const scene=new THREE.Scene(),crew=createCrew(scene);
  const pose=(slot)=>({x:slot*2,y:0,z:-2,slot,yaw:.45,pitch:0,crouch:false,torch:true,bike:false});
  const poses=new Map([['b',pose(1)],['c',pose(2)],['d',pose(3)]]);
  const local=pose(0), eye=new THREE.Vector3(0,1.51,-2);
  const tick=()=>{crew.update(poses,['a','b','c','d'],1/60,eye);scene.updateMatrixWorld(true);};
  tick();
  assert.equal(crew.torso('a'),undefined);
  const jacket=crew.torso('b');
  assert.equal(jacket.geometry.drawRange.count,Infinity);
  crew.carry(new Set(['a','b']));crew.down(new Set(['c','d']));
  crew.local('a',local);tick();
  const still=position(crew.torso('a'));
  assert.ok(Math.abs(still.y-.91)<.001);
  assert.ok(crew.torso('a').parent.parent===null,'the local jacket adds no draws');
  for(const name of ['c','d'])assert.equal(crew.torso(name).parent.visible,false);
  let dip=1;
  for(let i=0;i<36;i++){tick();dip=Math.min(dip,jacket.position.y);}
  assert.ok(dip<.62&&jacket.position.y>.85);
  assert.ok(jacket.geometry.drawRange.count<jacket.geometry.index.count);
  assert.ok(jacket.rotation.x<-.45);
  for(const side of [-1,1]){
    const glove=jacket.getObjectByName(side<0?'Left wrist':'Right wrist').getObjectByName('Glove');
    const contact=jacket.worldToLocal(glove.localToWorld(new THREE.Vector3(-.018,-.119,0)));
    nearly(contact.distanceTo(new THREE.Vector3(side*.281,-.019,-.034)),0);
  }
  crew.carry(new Set());for(let i=0;i<43;i++)tick();
  assert.equal(crew.torso('a'),undefined);assert.equal(jacket.geometry.drawRange.count,Infinity);
  assert.equal(crew.torso('d').parent.visible,false);
  crew.down(new Set(['c']));tick();
  assert.equal(crew.torso('d').parent.visible,true);
  assert.equal(crew.torso('c').parent.visible,false);
  crew.dispose();
});

test('giving aid frees both gloves and restores the same gear when treatment stops',()=>{
  const scene=new THREE.Scene(),crew=createCrew(scene),eye=new THREE.Vector3(0,1.66,4);
  const source=new THREE.Group(),original=new THREE.Mesh(new THREE.BoxGeometry(.36,.03,.36));
  source.name='Pickup rim';source.visible=false;original.name='Wheel';source.add(original);scene.add(source);
  const state={items:{rim:{kind:'wheel'}},carrying:{b:'rim'}};
  const pose={x:0,y:0,z:0,slot:1,yaw:0,pitch:0,crouch:false,torch:false,bike:false};
  const poses=new Map([['b',pose]]);
  const tick=()=>{crew.update(poses,['a','b'],1/60,eye,state);scene.updateMatrixWorld(true);};
  tick();
  const coat=crew.torso('b'),held=coat.getObjectByName('Wheel');
  const wrist=coat.getObjectByName('Left wrist').getObjectByName('Glove');
  const initial=wrist.geometry;
  assert.ok(held.visible&&coat.position.y>.88);
  crew.aid(new Map([['b',{x:.15,y:0,z:-1.3,yaw:.52}]]));
  for(let i=0;i<36;i++)tick();
  assert.equal(held.visible,false);
  assert.equal(wrist.geometry,crew.hands.get('open',-1).geometry);
  assert.ok(coat.position.y<.56);
  assert.ok(position(wrist).y<.8);
  crew.aid(new Map());tick();
  assert.equal(held.visible,false,'remain free while getting to the feet');
  for(let i=0;i<30;i++)tick();
  assert.equal(held.visible,true);assert.equal(wrist.geometry,initial);
  assert.ok(coat.position.y>.88);
  assert.equal(held,coat.getObjectByName('Wheel'));
  crew.dispose();original.geometry.dispose();original.material.dispose();
});

test('regular and captured hikers borrow one hand skin without disposing it twice',()=>{
  const scene=new THREE.Scene(),crew=createCrew(scene);
  const a=hikerModel(0,crew.hands),b=hikerModel(1,crew.hands);
  const shared=a.sides[0].glove.geometry;
  assert.equal(shared,b.sides[1].glove.geometry);
  assert.equal(a.sides[0].glove.scale.x,-1);assert.equal(b.sides[1].glove.scale.x,1);
  let disposal=0;shared.addEventListener('dispose',()=>disposal++);
  a.dispose();b.dispose();assert.equal(disposal,0);crew.dispose();assert.equal(disposal,1);
});

test('hood and gaiter keep their scale while all four lens silhouettes differ',()=>{
  const signatures=new Set();
  for(let i=0;i<4;i++){
    const actor=hikerModel(i),g=actor.head.geometry,vertices=g.attributes.position;
    const points=[];
    for(let n=0;n<vertices.count;n++){
      const x=vertices.getX(n),y=vertices.getY(n),z=vertices.getZ(n);
      if(z<-.193&&y<.059&&Math.abs(x)>.02)points.push(Math.round(1000*y));
    }
    assert.ok(points.length>130);signatures.add(points.join(','));
    g.computeBoundingBox();
    assert.ok(g.boundingBox.min.z>-.25 && g.boundingBox.max.y<.18);
    actor.dispose();
  }
  assert.equal(signatures.size,4);
});
