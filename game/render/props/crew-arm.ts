import * as THREE from 'three';

export const UPPER_ARM=.316, FOREARM=.254;

/** Match both cameras to the same swept grips. Sit tall on the straight and
 * bring the outside shoulder forward as it reaches the turning bar. */
export function positionRider(torso:THREE.Object3D,hipY:number,hipZ:number,steer:number) {
  torso.position.set(.035*steer,hipY,hipZ-.031*steer*steer);
  torso.rotation.set(-.177-.285*steer*steer,.532*steer,.063*steer,'YXZ');
}
const along=new THREE.Vector3(0,0,1);
const {clamp}=THREE.MathUtils;
const delta=(a:number,b:number)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
type Side={s:number;arm:THREE.Object3D;elbow:THREE.Object3D};

/**
 * The sleeve is authored down -Y. A natural elbow bends toward -Z, so X
 * is its hinge. Work in the actor frame, keeping the wrist and object in
 * the same frame even when the shoulders turn independently of the hips.
 */
export function createCrewArm() {
  const basis=new THREE.Matrix4(),rotation=new THREE.Quaternion(),hinge=new THREE.Quaternion();
  const shoulder=new THREE.Vector3(),wrist=new THREE.Vector3(),axis=new THREE.Vector3(),span=new THREE.Vector3();
  const v=new THREE.Vector3(),b=new THREE.Vector3(),n=new THREE.Vector3(),d=new THREE.Vector3(),pole=new THREE.Vector3();
  const x=new THREE.Vector3(),y=new THREE.Vector3(),z=new THREE.Vector3(),upper=new THREE.Vector3(),fore=new THREE.Vector3();

  function begin(torso:THREE.Object3D,side:Side) {
    return shoulder.copy(side.arm.position).applyQuaternion(torso.quaternion).add(torso.position);
  }

  /** For a round handle the hand can roll about its grip. The elbow then runs
   * on a circle around the handle. Intersect this circle with the sphere of
   * upper-arm reach and choose the outboard solution closest to neutral. */
  function roll(contact:THREE.Vector3,grip:THREE.Vector3,neutral:THREE.Quaternion,wanted:number,limit:number) {
    axis.copy(along).applyQuaternion(neutral);
    b.subVectors(contact,shoulder).addScaledVector(axis,-grip.z);
    v.set(grip.x,grip.y-FOREARM,0).applyQuaternion(neutral);
    const planeLength=b.lengthSq()-b.dot(axis)**2;
    const denominator=2*Math.sqrt(Math.max(0,planeLength*v.lengthSq()));
    if(denominator<1e-6)return wanted;
    const center=Math.atan2(n.crossVectors(v,b).dot(axis),v.dot(b));
    const offset=Math.acos(clamp((b.lengthSq()+v.lengthSq()-UPPER_ARM**2)/denominator,-1,1));
    const a=delta(wanted,center+offset),c=delta(wanted,center-offset);
    return wanted+clamp(Math.abs(a)<Math.abs(c)?a:c,-limit,limit);
  }

  function solve(torso:THREE.Object3D,side:Side,hand:THREE.Object3D,contact:THREE.Vector3,
    grip:THREE.Vector3,neutral:THREE.Quaternion,wanted=0,limit=0,preference?:THREE.Vector3) {
    begin(torso,side);
    const twist=limit>0 ? roll(contact,grip,neutral,wanted,limit) : wanted;
    hand.quaternion.copy(neutral).multiply(rotation.setFromAxisAngle(along,twist));
    wrist.copy(contact).sub(v.copy(grip).applyQuaternion(hand.quaternion));
    span.subVectors(wrist,shoulder);
    const distance=span.length(),reach=clamp(distance,UPPER_ARM-FOREARM+.0001,UPPER_ARM+FOREARM-.0001);
    if(distance>.00001)d.copy(span).multiplyScalar(1/distance);
    else d.set(0,-1,0);
    // Project the preferred straight wrist onto the elbow's plane of motion.
    if(preference)pole.copy(preference);
    else pole.set(0,1,0).applyQuaternion(hand.quaternion);
    pole.addScaledVector(d,-pole.dot(d));
    if(pole.lengthSq()<.00001){
      pole.set(side.s*.52,-.23,1);pole.addScaledVector(d,-pole.dot(d));
    }
    const length=(UPPER_ARM**2-FOREARM**2+reach**2)/(2*reach);
    upper.copy(d).multiplyScalar(length).addScaledVector(pole.normalize(),Math.sqrt(Math.max(0,UPPER_ARM**2-length**2)));
    fore.copy(d).multiplyScalar(reach).sub(upper);
    place(torso,side,hand,upper,fore,hand.quaternion);
    return twist;
  }

  /** A free object follows the arm. Set the sleeve directions first instead of
   * reaching for a fixed point and lifting the elbow to meet it. */
  function place(torso:THREE.Object3D,side:Side,hand:THREE.Object3D,first:THREE.Vector3,second:THREE.Vector3,q:THREE.Quaternion) {
    upper.copy(first).normalize();fore.copy(second).normalize();
    x.crossVectors(upper,fore).normalize();y.copy(upper).negate();z.crossVectors(x,y);
    hinge.setFromRotationMatrix(basis.makeBasis(x,y,z));
    side.arm.quaternion.copy(torso.quaternion).invert().multiply(hinge);
    side.elbow.rotation.set(Math.acos(clamp(upper.dot(fore),-1,1)),0,0);
    hand.position.set(0,-FOREARM,0);
    hand.quaternion.copy(q).premultiply(hinge.multiply(side.elbow.quaternion).invert());
  }

  /** Free hands swing with the forearm. Keep the elbow a single hinge. */
  function swing(side:Side,hand:THREE.Object3D,pitch:number,out:number,bend:number) {
    side.arm.rotation.set(pitch,0,out,'ZXY');
    side.elbow.rotation.set(bend,0,0);
    hand.position.set(0,-FOREARM,0);hand.quaternion.identity();
  }
  return {begin,solve,place,swing};
}
