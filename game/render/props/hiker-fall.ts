import * as THREE from 'three';
import { solidContact, type SolidCollider, type createCollisionWorld } from '../../sim/world/collision';
import type { hikerModel } from './hiker-model';
import { UPPER_ARM, FOREARM } from './crew-arm';

const v=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const q=()=>new THREE.Quaternion();
const { clamp }=THREE.MathUtils;
type V=THREE.Vector3;
type Q=THREE.Quaternion;
type Range=[min:number,max:number];
type Limits=[bend:Range, twist:Range, spread:Range];
type Point={
  offset:V; radius:number; local:V; previous:V;
  floor:number; sample:V; wall:V; plane:number; tag?:string;
};
type Bone={
  pivot:THREE.Object3D; centre:V; mass:number; inertia:number;
  p:V; prev:V; rotation:Q; before:Q; velocity:V; spin:V;
  points:Point[];
};
type Joint={
  parent:Bone; child:Bone; from:V; to:V; limits:Limits; swing:V;
};
type World=Pick<ReturnType<typeof createCollisionWorld>,'nearby'>;
type Floor=(x:number,z:number,y:number)=>number;
const contactRecord=()=>({time:Infinity,speed:0,at:v(),tag:undefined as string|undefined});
export const HOOD_PIVOT=v(0,.613,0), HOOD_OFFSET=v(0,.109,-.018);
const HZ=120, STEP=1/HZ, up=v(0,1,0), locked:Range=[0,0];
const signed=(s:number,lo:number,hi:number):Range=>s>0?[lo,hi]:[-hi,-lo];

/** A single short-lived, articulated visual body. Body frames are world-space
 * centre-of-mass transforms. The draw hierarchy always receives local joint
 * rotations, so even after a hard landing the sleeves stay stitched together. */
export function createHikerFall(rig:ReturnType<typeof hikerModel>,support:Floor,world:World) {
  const bones:Bone[]=[], joints:Joint[]=[], sleeves:Bone[]=[];
  // Approximate inertia by the segment's radius of gyration. The elbows and
  // knees are hinges, the other joints have bounded flexion, twist and reach.
  function segment(pivot:THREE.Object3D,mass:number,gyration:number,centre:V,balls:number[][]){
    const points=balls.map(([x,y,z,radius])=>({
      offset:v(x,y,z).sub(centre),radius,local:v(),previous:v(),floor:-Infinity,sample:v(),wall:v(),plane:-Infinity,
    }));
    const bone={pivot,centre,points,mass:1/mass,inertia:1/(mass*gyration*gyration),
      p:v(),prev:v(),rotation:q(),before:q(),velocity:v(),spin:v()};
    bones.push(bone);
    return bone;
  }
  function hinge(parent:Bone,child:Bone,at:V,limits:Limits,swing=v()) {
    joints.push({parent,child,from:at.clone().sub(parent.centre),to:child.centre.clone().negate(),limits,swing});
    return child;
  }
  const main=segment(rig.root,39,.249,v(0,.305,.066),[
    [0,.063,.01,.169],[0,.32,-.02,.16],[0,.52,0,.15],
    [-.194,.494,0,.102],[.194,.494,0,.102],
    [0,.208,.216,.148],[0,.471,.205,.135],[-.103,.224,.27,.11],[.103,.224,.27,.11],
    [-.103,.299,.303,.082],[.103,.299,.303,.082],[0,-.015,-.089,.079],
    [-.113,.459,.228,.106],[.113,.459,.228,.106],[-.126,.04,0,.114],[.126,.04,0,.114],
  ]);
  const hood=hinge(main,segment(rig.head,5,.134,HOOD_OFFSET,[
    [0,.11,0,.169],[-.071,.11,-.159,.087],[.071,.11,-.159,.087]]),
    HOOD_PIVOT,[[-.62,.76],[-1.02,1.02],[-.50,.50]]);
  for(const {s,arm,elbow,wrist,leg,calf,foot} of rig.sides) {
    const upper=hinge(main,segment(arm,2.1,.116,v(0,-UPPER_ARM*.47,0),[
      [0,-.078,0,.094],[0,-.196,0,.083],[0,-.303,0,.084]]),arm.position,[[-.89,2.47],[-.95,.95],signed(s,.055,2.26)],v(s*.9,0,s*1.75));
    const lower=hinge(upper,segment(elbow,1.4,.109,v(0,-FOREARM*.47,0),[
      [0,-.028,0,.073],[0,-.212,0,.068]]),elbow.position,[[.045,2.43],locked,locked],v(.52));
    const hand=hinge(lower,segment(wrist,.54,.088,v(0,-.075,0),[[0,-.047,0,.053],[-s*.016,-.127,0,.055]]),
      wrist.position,[[-.54,.55],[-.87,.87],[-.65,.65]]);
    sleeves.push(upper,lower,hand);
    const thigh=hinge(main,segment(leg,7,.161,v(0,-.19,0),[
      [0,-.089,0,.111],[s*.093,-.206,0,.063],[0,-.266,0,.09],[0,-.399,-.012,.094]]),leg.position,[[-.38,1.92],[-.48,.48],signed(s,.011,.86)],v(s*.73));
    const shin=hinge(thigh,segment(calf,3.8,.149,v(0,-.177,0),[
      [0,-.074,0,.083],[0,-.26,0,.077]]),calf.position,[[-2.25,-.033],locked,locked],v(-.82));
    hinge(shin,segment(foot,1.5,.117,v(0,-.03,-.05),[
      [0,-.034,.022,.071],[0,-.057,-.138,.061],[-.033,-.064,.051,.052],[.033,-.064,.051,.052],
      [-.028,-.066,-.141,.053],[.028,-.066,-.141,.053]]),foot.position,[[-.63,.43],signed(s,-.46,.11),[-.33,.33]]);
  }

  const a=v(),b=v(),n=v(),d=v(),cross=v(),turn=v(),slip=v(),p=v(),old=v(),w=v();
  const rel=q(),want=q(),diff=q(),stepQ=q();
  const solids:SolidCollider[]=[];
  const angles=new THREE.Euler(0,0,0,'ZYX');
  const impacts={wall:contactRecord(),ground:contactRecord()};
  let hit=0, stopped=false, ticks=0, quiet=0, lowering=false;

  function release(velocity:V,side:number,thrown=true) {
    hit=ticks=quiet=0; stopped=false;lowering=!thrown;
    for(const c of [impacts.ground,impacts.wall]){c.time=Infinity;c.speed=0;c.tag=undefined;}
    for(const bone of bones)for(const point of bone.points)point.floor=-Infinity;
    main.rotation.copy(rig.root.quaternion);
    main.p.copy(main.centre).applyQuaternion(main.rotation).add(rig.root.position);
    for(const j of joints) {
      const {parent,child}=j;
      child.rotation.copy(parent.rotation).multiply(child.pivot.quaternion);
      child.p.copy(j.from).applyQuaternion(parent.rotation).add(parent.p)
        .sub(a.copy(j.to).applyQuaternion(child.rotation));
    }
    // A pull at the collar leads the hips into a backward roll. Carry the
    // inherited angular velocity into every wrist and boot at release.
    if(thrown)main.spin.set(2.26,2.24*side,.74*side).applyQuaternion(main.rotation);
    else main.spin.setScalar(0);
    main.velocity.copy(velocity);
    for(const {parent,child,from,to,swing} of joints) {
      child.spin.copy(swing);
      if(!thrown)child.spin.setScalar(0);
      if(parent===main)child.spin.x*=side;
      child.spin.applyQuaternion(parent.rotation).add(parent.spin);
      child.velocity.crossVectors(parent.spin,a.copy(from).applyQuaternion(parent.rotation)).add(parent.velocity)
        .sub(w.crossVectors(child.spin,b.copy(to).applyQuaternion(child.rotation)));
    }
  }

  // Free-body rotation increments are small at 120 Hz. The angular correction
  // is a world-space vector and therefore premultiplies the current frame.
  function rotate(target:Q,axis:V,amount:number) {
    const k=amount*.5;
    stepQ.set(axis.x*k,axis.y*k,axis.z*k,1);
    target.premultiply(stepQ).normalize();
  }
  function project(j:Joint) {
    const {parent:l,child:r,limits}=j;
    a.copy(j.from).applyQuaternion(l.rotation);
    b.copy(j.to).applyQuaternion(r.rotation);
    n.subVectors(r.p,l.p).add(b).sub(a);
    const len=n.length();
    if (len>1e-6) {
      n.multiplyScalar(1/len);
      cross.crossVectors(a,n);turn.crossVectors(b,n);
      const impulse=len/(l.mass+r.mass+l.inertia*cross.lengthSq()+r.inertia*turn.lengthSq());
      l.p.addScaledVector(n,l.mass*impulse);r.p.addScaledVector(n,-r.mass*impulse);
      rotate(l.rotation,cross,l.inertia*impulse); rotate(r.rotation,turn,-r.inertia*impulse);
    }
    rel.copy(l.rotation).invert().multiply(r.rotation);
    angles.setFromQuaternion(rel,'ZYX');
    const x=clamp(angles.x,...limits[0]),y=clamp(angles.y,...limits[1]),z=clamp(angles.z,...limits[2]);
    if(x===angles.x&&y===angles.y&&z===angles.z)return;
    want.setFromEuler(angles.set(x,y,z));
    diff.copy(want).multiply(rel.invert());
    d.set(diff.x,diff.y,diff.z).applyQuaternion(l.rotation);
    const share=(diff.w<0?-2:2)/(l.inertia+r.inertia);
    rotate(l.rotation,d,-share*l.inertia);
    rotate(r.rotation,d,share*r.inertia);
  }

  // Cache each sphere's plane for this integration step. The support query
  // respects the current storey, including elevated planks and underpasses.
  function planes(bone:Bone,solids:SolidCollider[]) {
    for(const point of bone.points) {
      const {offset,radius,previous,wall,sample}=point;
      previous.copy(offset).applyQuaternion(bone.before).add(bone.prev);
      p.copy(offset).applyQuaternion(bone.rotation).add(bone.p);
      // Reusing a support sample while settling avoids querying the whole
      // collision grid thousands of times to lower a hiker a few centimetres.
      // Look again on layer changes and at each new contact in flight.
      const ref=previous.y-radius-.14;
      const reach=lowering?.013:clamp((ref-point.floor)*.13,.002,.095);
      const dx=p.x-sample.x,dz=p.z-sample.z;
      if(point.floor===-Infinity||dx*dx+dz*dz>reach*reach||Math.abs(sample.y-ref)>.06) {
        sample.set(p.x,ref,p.z);
        point.floor=support(p.x,p.z,ref);
      }
      point.plane=-Infinity;
      let deepest=0;
      for(const c of solids) {
        if(c.minY>=p.y+radius||c.maxY<=p.y-radius)continue;
        const test=solidContact(c,p.x,p.z,radius);
        if (test.depth<=deepest) continue;
        const top=c.surfaceHeight?c.surfaceHeight(p.x,p.z):c.maxY;
        if(top===undefined||top<=point.floor+.01||top<=previous.y-radius+.1)continue;
        const cy=c.heightAt?.(p.x,p.z);
        if(cy!==undefined && c.kind==='capsule'&&Math.abs(cy-p.y)>c.radius+radius)continue;
        deepest=test.depth;
        point.tag=c.tag;
        wall.set(test.nx,0,test.nz);
        point.plane=wall.dot(p)+test.depth;
      }
    }
  }

  function displace(bone:Bone,offset:V,normal:V,amount:number) {
    cross.crossVectors(offset,normal);
    const impulse=amount/(bone.mass+bone.inertia*cross.lengthSq());
    bone.p.addScaledVector(normal,bone.mass*impulse);
    rotate(bone.rotation,cross,bone.inertia*impulse);
  }

  function press(bone:Bone,point:Point,normal:V,depth:number,friction:number) {
    // Sample the incoming velocity before the solver cancels it. A glancing
    // boot or the same shoulder pressed into a tree for ten solver passes
    // must not produce ten landings.
    const floor=normal===up, event=floor?impacts.ground:impacts.wall;
    if((!hit||!event.speed) && (bone===main||bone===hood)) {
      const speed=-d.crossVectors(bone.spin,point.local).add(bone.velocity).dot(normal);
      if(speed>1.3&&!hit)hit=speed;
      if(!lowering && !event.speed && speed>(floor?1.3:1.75)){
        event.time=(ticks+1)*STEP;
        event.speed=speed;event.tag=floor?undefined:point.tag;
        event.at.copy(p).addScaledVector(normal,depth-point.radius);
        if(floor)event.at.y=point.floor;
      }
    }
    // A rough landing resists tangential motion up to the Coulomb limit.
    // Use the same point on the glove or tread, including the body's turn.
    const delta=Math.min(.09,depth);
    displace(bone,point.local,normal,delta);
    slip.subVectors(point.previous,p).addScaledVector(normal,-slip.dot(normal));
    const length=slip.length();
    if(length>1e-6)displace(bone,point.local,slip.multiplyScalar(1/length),Math.min(length,friction*delta));
  }

  function contact(bone:Bone) {
    for(const point of bone.points) {
      const {wall,plane,local,radius,floor}=point;
      local.copy(point.offset).applyQuaternion(bone.rotation);
      p.addVectors(local,bone.p);
      if(plane!==-Infinity&&plane>wall.dot(p))press(bone,point,wall,plane-wall.dot(p),.41);
      if(p.y<floor+radius)press(bone,point,up,floor+radius-p.y,.78);
    }
  }

  // A roll can trap one sleeve between the ground and the hood. This is
  // the one self-contact that needs solving along with the floor planes.
  function clearHood() {
    for(const bone of sleeves)for(const point of bone.points) {
      a.copy(point.offset).applyQuaternion(bone.rotation);
      n.subVectors(bone.p,hood.p).add(a);
      const gap=point.radius+.159;
      if(n.lengthSq()>=gap*gap)continue;
      const length=n.length();
      if(length<.00001)continue;
      n.multiplyScalar(1/length);
      cross.crossVectors(a,n);
      const impulse=(gap-length)/(bone.mass+hood.mass+bone.inertia*cross.lengthSq());
      bone.p.addScaledVector(n,bone.mass*impulse);
      hood.p.addScaledVector(n,-hood.mass*impulse);
      rotate(bone.rotation,cross,bone.inertia*impulse);
    }
  }

  function integrate() {
    // The grid returns entire eight-metre cells. One coarse rejection per
    // solid saves repeating that work for every bone and boot contact.
    solids.length=0;
    for(const c of world.nearby(main.p.x,main.p.z,1.55)) {
      if(c.tag?.startsWith('creature')||solidContact(c,main.p.x,main.p.z,1.55).depth<=0)continue;
      solids.push(c);
    }
    for(const bone of bones) {
      bone.prev.copy(bone.p);bone.before.copy(bone.rotation);
      bone.velocity.y-=9.81*STEP;
      bone.p.addScaledVector(bone.velocity,STEP);
      rotate(bone.rotation,bone.spin,STEP);
      planes(bone,solids);
    }
    const passes=hit&&!lowering?10:7;
    for(let i=0;i<passes;i++) {
      for(const j of joints)project(j);
      clearHood();
      for(const bone of bones)contact(bone);
    }
    let energy=0;
    // A trunk removes horizontal momentum at the contact. Applying the
    // stronger resting drag there would also slow the fall to the ground.
    const grounded=impacts.ground.speed>0;
    for(const bone of bones) {
      // When a person is laid down, a boot or bag may start inside a ledge.
      // Resolve penetration without turning that correction into a launch.
      bone.velocity.subVectors(bone.p,bone.prev).multiplyScalar(HZ*(lowering?.89:grounded?.977:.9994));
      bone.velocity.clampLength(0,lowering?.8:14);
      if(lowering)bone.velocity.y=Math.min(0,bone.velocity.y);
      diff.copy(bone.rotation).multiply(want.copy(bone.before).invert());
      bone.spin.set(diff.x,diff.y,diff.z).multiplyScalar(2*HZ*(diff.w<0?-1:1)*(lowering?.87:grounded?.964:.992));
      bone.spin.clampLength(0,lowering?3.5:16);
      energy+=bone.velocity.lengthSq()+bone.spin.lengthSq()*.005;
    }
    quiet=(hit||lowering) && energy<bones.length*.104 && main.velocity.lengthSq()<.0625 ? quiet+1 : 0;
    if(quiet>=9)stopped=true;
  }

  function pose() {
    rig.root.position.copy(main.p).sub(old.copy(main.centre).applyQuaternion(main.rotation));
    rig.root.quaternion.copy(main.rotation);
    for(const {parent,child,limits} of joints) {
      rel.copy(parent.rotation).invert().multiply(child.rotation);
      angles.setFromQuaternion(rel,'ZYX');
      angles.set(clamp(angles.x,...limits[0]),clamp(angles.y,...limits[1]),clamp(angles.z,...limits[2]));
      child.pivot.quaternion.setFromEuler(angles);
    }
    rig.head.position.copy(HOOD_OFFSET).applyQuaternion(rig.head.quaternion).add(HOOD_PIVOT);
  }

  return {
    release,impacts,
    advance(seconds:number) {
      const goal=Math.min(3*HZ,Math.floor(seconds*HZ+1e-6));
      while(ticks<goal&&!stopped){integrate();ticks++;}
      pose();
    },
    get landed(){return hit>0;},
    get impact(){return hit;},
    get settled(){return stopped;},
  };
}
