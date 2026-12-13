import * as THREE from 'three';
import { createCrewArm } from './crew-arm';
import { HOOD_OFFSET, HOOD_PIVOT } from './hiker-fall';
import type { Hiker } from './hiker-pose';

export type CarryFrame = {
  x:number; y:number; z:number; yaw:number; speed?:number; local?:boolean;
  /** Carrier's actual jacket, including bob, turn and lean. */
  root?:THREE.Object3D;
};
const v=()=>new THREE.Vector3(),q=()=>new THREE.Quaternion();
const {clamp}=THREE.MathUtils;

export function createCarriedHiker(rig:Hiker) {
  const grip=createCrewArm(), hand=q(), slight=new THREE.Euler(), jacket=q(), inverse=q();
  const x=v(),y=v(),z=v(),basis=new THREE.Matrix4(),target=v(),zero=v();
  const position=v(),previous=v(),velocity=v(),accel=v(),step=v(),sway=v(),rate=v();
  let active=false;

  // Damped pendulums in the moving jacket's frame. Acceleration drives the
  // free legs after turns and abrupt stops, even without a walk animation.
  function motion(dt:number) {
    if(!active||position.distanceToSquared(previous)>1||dt>.15) {
      previous.copy(position);velocity.setScalar(0);rate.setScalar(0);sway.setScalar(0);
      active=true;
    }
    if(dt<=0)return;
    const h=clamp(dt,1/240,.06);
    step.subVectors(position,previous).multiplyScalar(1/h);
    previous.copy(position);
    accel.subVectors(step,velocity).multiplyScalar(1/h).clampLength(0,15);
    // Spread a stop across several steps instead of discarding the impulse
    // above the acceleration cap at a high rendering frame rate.
    velocity.addScaledVector(accel,h);
    accel.applyQuaternion(inverse).multiplyScalar(-1/.36);
    rate.addScaledVector(accel,h).addScaledVector(sway,-9.81/.36*h).multiplyScalar(Math.exp(-4.8*h));
    sway.addScaledVector(rate,h).clampScalar(-.5,.5);
  }

  function pose(dt:number,carrier:CarryFrame) {
    if(carrier.root) {
      carrier.root.getWorldPosition(position);
      carrier.root.getWorldQuaternion(jacket);
    } else {
      const back=carrier.local?.19:.065;
      position.set(carrier.x+back*Math.sin(carrier.yaw),carrier.y+(carrier.local?.91:.87),carrier.z+back*Math.cos(carrier.yaw));
      jacket.setFromEuler(slight.set(-.47,carrier.yaw,0,'YXZ'));
    }
    inverse.copy(jacket).invert();
    motion(dt);
    const {root,head}=rig;
    // The carrier holds under both knees. Keep the pelvis stable between
    // those supports and let the hood fall to one side of the collar.
    root.position.set(0,.133,.291);
    root.rotation.set(.018+.041*sway.z,.04*sway.x,-.109-.095*sway.x,'ZXY');
    head.rotation.set(-.36+.145*sway.z,-.89,-.58-.21*sway.x,'ZYX');
    head.position.copy(HOOD_OFFSET).applyQuaternion(head.quaternion).add(HOOD_PIVOT);
    for(const limb of rig.sides) {
      const {s,leg,calf,foot,wrist}=limb;
      // Wrap over the near shoulder and let the glove hang down the chest.
      target.set(s*.158,.491+.008*s,-.202);
      hand.setFromEuler(slight.set(-.07+.18*sway.z,-s*.05,-s*.94+.10*sway.x,'ZYX'));
      grip.solve(root,limb,wrist,target,zero,hand);
      // Let the elbow reach around the hood without making the fingers
      // follow that wide angle. Both hands hang loose over the straps.
      wrist.rotateZ(s*.6);wrist.rotateX(.13);

      target.copy(leg.position).applyQuaternion(root.quaternion).add(root.position);
      y.set(s*.308,.068,-.061).sub(target).normalize();
      target.set(.14*s+.31*sway.x,-.92,-.37+.65*sway.z+.05*s).normalize();
      const bend=Math.acos(clamp(y.dot(target),-1,1));
      x.crossVectors(target,y).normalize();y.negate();z.crossVectors(x,y);
      leg.quaternion.copy(root.quaternion).invert().multiply(hand.setFromRotationMatrix(basis.makeBasis(x,y,z)));
      calf.rotation.set(-bend,0,0);
      foot.rotation.set(-.33+.25*sway.z,-.12*s,.10*s+.22*sway.x);
    }
    root.position.applyQuaternion(jacket).add(position);
    root.quaternion.premultiply(jacket);
  }
  return {pose,reset(){active=false;}};
}
