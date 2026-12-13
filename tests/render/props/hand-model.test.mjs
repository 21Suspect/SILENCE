import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import '../../helpers/register-ts-hooks.mjs';

const { buildHand } = await import('../../../game/render/props/hand-model.ts');
const { handRig } = await import('../../../game/render/props/hand-rig.ts');
const { createCarryingHand } = await import('../../../game/render/props/hand-pose.ts');
const { salvageModel } = await import('../../../game/render/props/salvage-models.ts');
const { gearFallback } = await import('../../../game/render/props/gear-fallback.ts');
const poses=['open','idle','pinch','grip','handlebar','torch','fuse','jerry','cable','belt','wheel','cord','patch','bulbs'];
const digits=h=>[...h.digits,h.thumb];
const bones=d=>d.joints.slice(1).map((v,i)=>v.clone().sub(d.joints[i]));
const length=d=>bones(d).map(v=>v.length());

test('an open palm has a knuckle arc, four tapered reaches, and a full thumb rooted at the heel',()=>{
  const h=handRig('open'), [index,middle,ring,little,thumb]=digits(h);
  const reach=d=>-d.joints[3].y;
  assert.ok(reach(middle)>185 && reach(middle)<210);
  assert.ok(reach(little)<reach(index) && reach(index)<reach(ring) && reach(ring)<reach(middle));
  assert.ok(reach(little)/reach(middle)<.84);
  const breadth=little.joints[0].z-index.joints[0].z+index.radius+little.radius;
  assert.ok(breadth/reach(middle)>.41 && breadth/reach(middle)<.52);
  assert.ok(little.joints[0].y>ring.joints[0].y && ring.joints[0].y>middle.joints[0].y);
  assert.ok(index.joints[0].y>middle.joints[0].y);
  assert.ok(thumb.joints[0].length()<40);
  assert.ok(reach(thumb)>-index.joints[0].y && reach(thumb)<-index.joints[1].y);
  assert.ok(thumb.joints[3].z<index.joints[3].z-15);
  assert.ok(length(thumb).reduce((a,b)=>a+b)>95);
});

test('each curl preserves every phalanx and shares flexion across the joints',()=>{
  const open=digits(handRig('open')).map(length);
  for(const name of poses)digits(handRig(name)).forEach((d,i)=>{
    const b=bones(d);
    for(let k=0;k<3;k++)assert.ok(Math.abs(b[k].length()-open[i][k])<1e-8,name);
    const angle=(a,b)=>THREE.MathUtils.radToDeg(a.angleTo(b));
    if(i<4)assert.ok(angle(new THREE.Vector3(0,-1,0),b[0])<96,name);
    assert.ok(angle(b[0],b[1])<(i===4?72:113),name);
    assert.ok(angle(b[1],b[2])<82,name);
  });
});

test('the wrist, webs, palm and all five digits form one closed indexed surface at both detail levels',()=>{
  for(const detail of ['remote','close'])for(const name of poses){
    const g=buildHand(name,detail).geometry;
    assert.ok(g.index.count/3<(detail==='remote'?3500:6000));
    const edges=new Map(),index=g.index.array;
    for(let i=0;i<index.length;i+=3)for(let k=0;k<3;k++){
      const a=index[i+k],b=index[i+(k+1)%3],key=Math.max(a,b)*65536+Math.min(a,b);
      const e=edges.get(key)??{count:0,direction:0};
      e.count++;e.direction+=a>b?1:-1;edges.set(key,e);
    }
    for(const e of edges.values())if(e.count!==2||e.direction!==0)assert.fail(name+' has an open or inverted edge');
    assert.equal(g.attributes.position.count-edges.size+index.length/3,2,name);
    g.dispose();
  }
});

// Read only these pickups' embedded position and triangle buffers. The scans
// are in metres with no node transforms and need no DOM or texture decoding.
function loadScan(file){
  const data=readFileSync(new URL('../../../public/'+file+'.glb',import.meta.url));
  const end=20+data.readUInt32LE(12),doc=JSON.parse(data.toString('utf8',20,end));
  const primitive=doc.meshes[0].primitives[0];
  const attribute=id=>{
    const a=doc.accessors[id],v=doc.bufferViews[a.bufferView],n=a.type==='VEC3'?3:1;
    const Type={5126:Float32Array,5123:Uint16Array,5125:Uint32Array}[a.componentType];
    return new THREE.BufferAttribute(new Type(data.buffer,data.byteOffset+end+8+(v.byteOffset??0)+(a.byteOffset??0),a.count*n),n);
  };
  return new THREE.BufferGeometry().setAttribute('position',attribute(primitive.attributes.POSITION)).setIndex(attribute(primitive.indices));
}

// Query only fingertips and pads that lie within two millimetres of a triangle's
// bounds. A fingertip hovering in silhouette alone will not pass this check.
function touches(points,shape) {
  const box=new THREE.Box3().setFromPoints(points).expandByScalar(.002);
  const pos=shape.attributes.position, indices=shape.index.array;
  const t=new THREE.Triangle(),near=new THREE.Vector3(),bounds=new THREE.Box3();
  for(let i=0;i<indices.length;i+=3){
    t.a.fromBufferAttribute(pos,indices[i]);t.b.fromBufferAttribute(pos,indices[i+1]);t.c.fromBufferAttribute(pos,indices[i+2]);
    bounds.makeEmpty().expandByPoint(t.a).expandByPoint(t.b).expandByPoint(t.c);
    if(!box.intersectsBox(bounds))continue;
    bounds.expandByScalar(.002);
    for(const p of points)if(bounds.containsPoint(p)&&t.closestPointToPoint(p,near).distanceToSquared(p)<.002**2)return true;
  }
  return false;
}

test('streamed replacements keep the same footprint and silhouette including the cable tail and carton flaps',()=>{
  for(const [kind,file] of [['cable','world/cable_coil'],['jerry','world/jerrycan'],['bulbs','world/bulbs'],['fuse','world/fuse']]) {
    const scan=loadScan(file),standin=gearFallback(kind);
    scan.computeBoundingBox();standin.geometry.computeBoundingBox();
    for(const edge of ['min','max']) {
      const gap=scan.boundingBox[edge].distanceTo(standin.geometry.boundingBox[edge]);
      assert.ok(gap<.012,kind+' differs by '+Math.round(gap*1000)+' mm');
    }
    scan.dispose();standin.geometry.dispose();standin.material.dispose();
  }
});

test('the dangling cable plug and the tank both clear level ground during a crouch',()=>{
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(69,1.6,.075,100);
  const pose=camera.userData.handPose={bodyYaw:0,height:1.69,motion:1,running:1,phase:0,slot:0};
  const hand=createCarryingHand(scene,camera),bounds=new THREE.Box3();
  for(const [kind,file] of [['cable','world/cable_coil'],['jerry','world/jerrycan']]) {
    const scan=new THREE.Mesh(loadScan(file));
    for(const group of [scan,gearFallback(kind)]) {
      for(let i=0;i<70;i++){
        pose.phase=i*.31;
        pose.height=camera.position.y=1.69-.64*Math.min(i/40,1);
        hand.update({kind,group},i*.03);
        assert.ok(bounds.setFromObject(group,true).min.y>.035,kind+' at '+pose.height);
      }
      group.geometry.dispose();group.material.dispose();
    }
  }
  hand.dispose();
});

test('the torch sits below the palm, lens forward and thumb at the rear under the index',()=>{
  const hand=handRig('torch'), inverse=hand.quaternion.clone().invert();
  const local=(joint)=>joint.clone().multiplyScalar(.001).sub(hand.grip).applyQuaternion(inverse).add(hand.anchor);
  assert.ok(hand.palm.clone().applyQuaternion(inverse).y<-.8,'overhand');
  const thumb=local(hand.thumb.joints[3]),index=local(hand.digits[0].joints[3]);
  assert.ok(thumb.z>index.z && thumb.z>.06,'thumb nearest the player');
  assert.ok(thumb.y<0 && local(hand.digits[1].joints[0]).y>0,'fingers curl over the housing');
  assert.ok(local(hand.digits[3].joints[0]).z<index.z,'little finger toward the lamp head');
});

for(const detail of ['close','remote'])test(detail+' finger pads meet scans, fallbacks, salvage and bicycle bars',()=>{
  const files={torch:'torch/small-plastic-torch',fuse:'world/fuse',cable:'world/cable_coil',jerry:'world/jerrycan',bulbs:'world/bulbs'};
  for(const id of [...Object.keys(files),'wheel','cord','patch','belt','handlebar','fuse-copy','bulbs-copy','cable-copy','jerry-copy']) {
    const [name,copy]=id.split('-'),hand=buildHand(name,detail);
    const salvage=copy?gearFallback(name):files[name]||name==='handlebar'?undefined:salvageModel(name);
    const shape=salvage?.geometry??(files[name]?loadScan(files[name]):new THREE.CylinderGeometry(.0165,.0165,.24,24).rotateX(Math.PI/2));
    if(name==='torch')shape.rotateY(Math.PI);
    const turn=hand.quaternion.clone().invert();
    const samples=hand.ranges.map(([a,b])=>{
      const points=[];
      for(let i=a;i<b;i++){
        const p=new THREE.Vector3().fromBufferAttribute(hand.geometry.attributes.position,i).sub(hand.grip).applyQuaternion(turn);
        if(name!=='torch')p.x=-p.x;
        points.push(p.add(hand.anchor));
      }
      return points;
    });
    for(let i=0;i<5;i++){
      if(name==='jerry'&&i===4) {
        // On this thin bail the thumb locks over the index and middle fingers.
        assert.ok(samples[4].some(p=>samples[0].some(q=>q.distanceToSquared(p)<.003**2)||samples[1].some(q=>q.distanceToSquared(p)<.003**2)));
      } else assert.ok(touches(samples[i],shape),id+' digit '+i);
    }
    shape.dispose();salvage?.material.dispose();hand.geometry.dispose();
  }
});
