import { validPoint } from '../run/party';

/** A saved fall stores the world hip position and fourteen quantised local
 * rotations (the root is world-space). A gentle set-down only needs the spot
 * on the ground and heading. Neither case streams a skeleton every tick. */
export type DownedPose = { x:number; y:number; z:number; joints?:number[]; yaw?:number };
export const HIKER_JOINTS=14;
export const ROTATION_SCALE=32767;

export function isDownedPose(value:unknown):value is DownedPose {
  if(!value||typeof value!=='object')return false;
  const {x,y,z,joints,yaw}=value as DownedPose;
  if(!validPoint({x,z})||!Number.isFinite(y)||Math.abs(y)>1000)return false;
  if(yaw!==undefined&&!Number.isFinite(yaw))return false;
  if(joints===undefined)return true;
  if(!Array.isArray(joints)||joints.length!==HIKER_JOINTS*4)return false;
  for(let i=0;i<joints.length;i+=4) {
    let length=0;
    for(let k=i;k<i+4;k++) {
      const n=joints[k];
      if(!Number.isInteger(n)||Math.abs(n)>ROTATION_SCALE)return false;
      length+=n*n;
    }
    // Rounding at most half a unit in each component changes the length
    // of a unit quaternion by at most one unit at this scale.
    if(Math.abs(Math.sqrt(length)-ROTATION_SCALE)>1.001)return false;
  }
  return true;
}
