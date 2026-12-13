import type { Object3D } from 'three';
import { ROTATION_SCALE, type DownedPose } from '../../sim/player/downed-pose';
import type { hikerModel } from './hiker-model';
import { HOOD_OFFSET, HOOD_PIVOT } from './hiker-fall';

export type Hiker=ReturnType<typeof hikerModel>;

// Keep the order independent of the scene hierarchy. Accessories and the
// optional headlamp can change without altering a saved landing pose.
export function hikerJoints(actor:Hiker):Object3D[] {
  return [actor.root,actor.head,...actor.sides.flatMap(({arm,elbow,wrist,leg,calf,foot})=>[arm,elbow,wrist,leg,calf,foot])];
}

export function recordLanding(actor:Hiker):DownedPose {
  const {x,y,z}=actor.root.position,joints:number[]=[];
  for(const joint of hikerJoints(actor)) {
    const q=joint.quaternion;
    for(const n of [q.x,q.y,q.z,q.w])joints.push(Math.round(n*ROTATION_SCALE));
  }
  return {x,y,z,joints};
}

export function restoreLanding(actor:Hiker,pose:DownedPose) {
  const {x,y,z,joints}=pose;
  if(!joints)return;
  actor.root.position.set(x,y,z);
  hikerJoints(actor).forEach((joint,i)=>joint.quaternion.fromArray(joints,i*4).normalize());
  actor.head.position.copy(HOOD_OFFSET).applyQuaternion(actor.head.quaternion).add(HOOD_PIVOT);
}
