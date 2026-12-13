import * as THREE from 'three';
import type { DownedPose } from '../../sim/player/downed-pose';
import type { Hiker } from './hiker-pose';
import { createCrewArm } from './crew-arm';

type Ground=(x:number,z:number,y:number)=>number;
type Patient=DownedPose & {jacket?:THREE.Mesh};
const v=()=>new THREE.Vector3(),q=()=>new THREE.Quaternion(),up=new THREE.Vector3(0,1,0);
const {clamp,smoothstep}=THREE.MathUtils;

/** A remote helper turns towards the fallen hiker, plants one knee, steadies
 * their jacket and reaches over with the other hand. Keep the network origin
 * untouched so ordinary walking resumes from the right place. */
export function createAidingHiker(rig:Hiker,ground?:Ground) {
  const {root,head,torso,sides}=rig,arm=createCrewArm();
  const chest=v(),across=v(),back=v(),hips=v(),at=v(),axis=v(),pole=v(),normal=v();
  const turn=q(),local=q(),next=q(),base=q(),baseArm=q(),baseElbow=q(),baseHand=q();
  const angle=new THREE.Euler(),basis=new THREE.Matrix4(),ray=new THREE.Raycaster();
  const palms=[v(),v()],skin=v(),world=v(),heel=v(),toe=v(),knee=v(),ankle=v();
  const x=v(),y=v(),z=v(),span=v(),fore=v(),bent=q(),sole=q();
  let active:Patient|undefined,amount=0,time=0,kneeSide=-1;

  // Test both knees against the patient's silhouette. A hand or boot
  // sticking out can otherwise end up underneath the helper's shin.
  function chooseStance(p:Patient) {
    const body:{x:number;z:number;radius:number}[]=[];
    p.jacket?.parent?.updateWorldMatrix(true,true);
    p.jacket?.parent?.traverseVisible(node=>{
      if(!(node instanceof THREE.Mesh))return;
      const shape=node.geometry;
      if(!shape.boundingSphere)shape.computeBoundingSphere();
      const sphere=shape.boundingSphere;
      if(!sphere)return;
      const {x,z}=at.copy(sphere.center).applyMatrix4(node.matrixWorld);
      body.push({x,z,radius:Math.min(.18,sphere.radius)});
    });
    let best=Infinity,rotation=0;
    for(const delta of [0,.3,-.3,.6,-.6,.9,-.9]) {
      axis.copy(back).applyAxisAngle(up,delta);
      across.crossVectors(up,axis).normalize();
      for(const s of [-1,1]) {
        let score=delta*delta*.047+(s>0?.003:0);
        for(const [dx,dz,r] of [[s*.157,-.206,.114],[-s*.316,-.357,.096],[-s*.345,-.505,.082]]) {
          at.copy(chest).addScaledVector(across,dx).addScaledVector(axis,.93+dz);
          for(const o of body) {
            const gap=r+o.radius-Math.hypot(at.x-o.x,at.z-o.z);
            if(gap>0)score+=gap*gap*6;
          }
        }
        if(score<best){best=score;rotation=delta;kneeSide=s;}
      }
    }
    back.applyAxisAngle(up,rotation);
    across.crossVectors(up,back).normalize();
    turn.setFromRotationMatrix(basis.makeBasis(across,up,back));
  }
  function fitGrade() {
    // Match the plane under the knee and the other boot. A projected
    // world-up shin would drive the toe through a steep bank.
    const slope=clamp((floor(.3,0)-floor(-.3,0))/.6,-.8,.8);
    const rise=clamp((floor(0,.3)-floor(0,-.3))/.6,-.8,.8);
    normal.copy(up).addScaledVector(across,-slope).addScaledVector(back,-rise).normalize();
    turn.premultiply(next.setFromUnitVectors(up,normal));
    hips.y=root.position.y+floor(0,0);
    hips.addScaledVector(normal,.444);
  }

  function acquire(p:Patient) {
    active=p;time=0;
    chest.set(p.x,p.y,p.z);
    if(p.joints) {
      next.fromArray(p.joints).normalize();
      axis.set(0,1,0).applyQuaternion(next);
      chest.addScaledVector(axis,.327);
    } else {
      axis.set(Math.cos(p.yaw??0),0,-Math.sin(p.yaw??0));
      chest.addScaledVector(axis,.34);chest.y+=.28;
    }
    back.subVectors(root.position,chest).setY(0);
    if(back.lengthSq()<.001)back.set(0,0,1).applyQuaternion(root.quaternion);
    back.normalize();
    // If approached from the head or boots, move round to the nearer side.
    across.crossVectors(up,axis).normalize();
    const along=Math.abs(back.dot(axis));
    back.addScaledVector(across,(back.dot(across)<0?-1:1)*smoothstep(along,.38,.96)).normalize();
    chooseStance(p);
    // Aim at the actual visible cloth, whether a throw left the hiker on
    // their chest, side or canvas pack. Only ray-test once on acquisition.
    for(const [i,{s}] of sides.entries()) {
      const touch=palms[i].copy(chest).addScaledVector(across,s*.092);
      normal.copy(back).multiplyScalar(.49).add(up).normalize();
      ray.set(world.copy(touch).addScaledVector(normal,1),axis.copy(normal).negate());
      const hit=p.jacket&&ray.intersectObject(p.jacket,true)[0];
      if(hit)touch.copy(hit.point);
      else touch.addScaledVector(normal,.18);
    }
    hips.copy(palms[0]).lerp(palms[1],.5).addScaledVector(back,.83);
    fitGrade();
  }

  function floor(dx:number,dz:number) {
    world.copy(hips).addScaledVector(across,dx).addScaledVector(back,dz);
    return (ground?.(world.x,world.z,root.position.y)??root.position.y)-root.position.y;
  }

  // Solve the thigh and shin at each stage of the descent. Interpolating
  // their rotations directly would push the soles through the ground.
  function plant(limb:Hiker['sides'][number],weight:number) {
    const {leg,calf,foot,s}=limb,down=s===kneeSide;
    bent.copy(leg.quaternion).multiply(calf.quaternion);
    sole.copy(bent).multiply(foot.quaternion);
    heel.copy(leg.position).add(span.copy(calf.position).applyQuaternion(leg.quaternion))
      .add(span.copy(foot.position).applyQuaternion(bent));
    at.set(s*.1,0,0).applyQuaternion(turn).add(hips);
    leg.position.lerp(at.sub(root.position).applyQuaternion(local),weight);
    const dx=s*(down?.188:.316),dz=down?.185:-.357;
    toe.set(dx,down?-.222:-.338,dz).applyQuaternion(turn).add(hips).sub(root.position);
    ankle.copy(heel).lerp(toe.applyQuaternion(local),weight);
    ankle.y+=.085*Math.sin(Math.PI*weight);
    span.subVectors(ankle,leg.position);
    const distance=clamp(span.length(),.073,.821);
    span.normalize();
    pole.set(s*(down?.056:.24),down?-.35:.13,-.31).applyQuaternion(turn).applyQuaternion(local);
    pole.lerp(y.copy(calf.position).applyQuaternion(leg.quaternion),1-weight);
    pole.addScaledVector(span,-pole.dot(span)).normalize();
    const a=calf.position.length(),b=foot.position.length();
    const run=(a*a+distance*distance-b*b)/(2*distance);
    knee.copy(span).multiplyScalar(run).addScaledVector(pole,Math.sqrt(Math.max(0,a*a-run*run)));
    fore.copy(span).multiplyScalar(distance).sub(knee).normalize();
    knee.normalize();
    x.crossVectors(fore,knee).normalize();y.copy(knee).negate();z.crossVectors(x,y);
    leg.quaternion.setFromRotationMatrix(basis.makeBasis(x,y,z));
    calf.rotation.set(-Math.acos(clamp(knee.dot(fore),-1,1)),0,0);
    next.setFromEuler(angle.set(down?-1.35:0,-.17*s,0,'YXZ')).premultiply(turn).premultiply(local);
    foot.quaternion.copy(leg.quaternion).multiply(calf.quaternion).invert().multiply(sole.slerp(next,weight));
  }

  function update(dt:number,target?:Patient,cancel=false) {
    if(cancel){amount=0;active=undefined;return false;}
    if(target&&(!active||active.x!==target.x||active.y!==target.y||active.z!==target.z||active.jacket!==target.jacket))acquire(target);
    amount=clamp(amount+dt*(target?1/.52:-1/.42),0,1);
    if(!active||amount<=0){active=undefined;return false;}
    time+=dt;
    const weight=smoothstep(amount,0,1),adjust=.5-.5*Math.cos(time*7.2);
    local.copy(root.quaternion).invert();

    torso.position.lerp(at.subVectors(hips,root.position).applyQuaternion(local),weight);
    next.setFromEuler(angle.set(-.84-.035*adjust,0,.033,'YXZ')).premultiply(turn).premultiply(local);
    torso.quaternion.slerp(next,weight);
    head.quaternion.slerp(next.setFromEuler(angle.set(-.27-.03*adjust,-.07+.06*Math.sin(time*2.7),.04,'YXZ')),weight);

    for(const [i,limb] of sides.entries()) {
      const {s,hold,wrist,elbow}=limb;
      plant(limb,weight);
      baseArm.copy(limb.arm.quaternion);baseElbow.copy(elbow.quaternion);baseHand.copy(wrist.quaternion);
      hold.open();
      at.copy(palms[i]).sub(root.position).applyQuaternion(local);
      at.y+=s>0?.004+.021*adjust:.006;
      skin.set(-s*.027,-.104,0);
      // The palm is the mirrored local -X face, the fingertips point down
      // local -Y. Place both pads on the cloth and let the elbows bend out.
      y.set(.14*s,.24,1).normalize();
      x.copy(up).addScaledVector(y,-y.y).normalize().multiplyScalar(s);
      z.crossVectors(x,y);
      base.setFromRotationMatrix(basis.makeBasis(x,y,z)).premultiply(turn).premultiply(local);
      pole.set(.64*s,.08,1).applyQuaternion(turn).applyQuaternion(local);
      arm.solve(torso,limb,wrist,at,skin,base,0,0,pole);
      limb.arm.quaternion.slerp(baseArm,1-weight);
      elbow.quaternion.slerp(baseElbow,1-weight);
      wrist.quaternion.slerp(baseHand,1-weight);
    }
    return true;
  }
  return {
    update,
    reset(){
      if(!active)return;
      // Regular walking writes pitch and roll, leaving these axes untouched.
      for(const {leg} of sides)leg.rotation.y=0;
      head.rotation.z=0;
    },
  };
}
