import * as THREE from 'three';
import type { ItemKind } from '../../sim/objectives/objectives';

export type Grip = 'torch' | Exclude<ItemKind,'backpack'>;
export type HandPose = Grip | 'open' | 'idle' | 'handlebar' | 'grip' | 'pinch';
type XYZ = [number,number,number];
export type Digit = { joints: THREE.Vector3[]; radius:number; spread:number };
type Fit = {
  centre: [number,number]; anchor: XYZ; roll:number;
  flex: [XYZ,XYZ,XYZ,XYZ]; pad:XYZ; direction:XYZ;
};

// Wrist-local millimetres. Base of each metacarpal head, then lengths to PIP,
// DIP and the *end* of the gloved fingertip. A flexed digit keeps those lengths.
const fingers:[number,number,number,number,number,number,number][] = [
  [1,-94,-33,41,25,22,11.45], [4,-99,-10.5,45,28,24,11.6],
  [2,-95,11.3,42,27,23,10.85], [-1.2,-85,31.7,33,20,19,9.4],
];
const bar: Fit = {
  centre:[-30,-77], anchor:[0,0,0],roll:66,
  flex:[[76,68,44],[82,68,46],[78,68,50],[60,60,42]],
  pad:[-43,-58,7],direction:[-.12,-.56,.86],
};
const bottle: Fit = {
  // Carry the weight under the middle bail. The can's centre of mass is
  // slightly nearer the spout, so its body tips back towards the handle.
  centre:[-23,-80],anchor:[-55,515,0],roll:10.6,
  flex:[[82,98,52],[86,96,57],[84,104,56],[59,94,50]],
  pad:[-48,-65,-13],direction:[-.11,-.68,.74],
};
const pinch: Fit = {
  centre:[-30,-73],anchor:[-150,19,16],roll:90,
  flex:[[2,1,1],[5,0,1],[3,1,1],[0,2,2]],
  pad:[-56,-91,-20],direction:[-.17,-.96,.21],
};
// Joint angles in degrees, fitted once against the cross section at each
// attachment. A narrow wire handle closes much more than a thick rubber rim.
const fit: Record<HandPose,Fit> = {
  open:{...bar,roll:0,flex:[[1,0,0],[0,0,0],[2,1,0],[4,2,1]],pad:[-21,-101,-69],direction:[.01,-.96,-.3]},
  idle:{...bar,roll:0,flex:[[13,19,9],[17,25,14],[21,30,17],[24,34,19]],pad:[-36,-103,-45],direction:[-.05,-.96,.27]},
  grip:bar,pinch,jerry:bottle,
  handlebar:{...bar,centre:[-30,-74],pad:[-44,-52,7],flex:[[76,64,40],[84,62,44],[78,66,40],[60,60,34]]},
  torch:{
    centre:[-34,-71],anchor:[0,0,21],roll:62,
    flex:[[76,52,36],[82,52,38],[76,56,36],[62,46,34]],
    pad:[-64,-72,-58],direction:[.075,-1,-.575],
  },
  fuse:{
    centre:[-32,-71],anchor:[0,20.5,-16],roll:77,
    flex:[[78,58,36],[84,58,36],[80,58,40],[64,52,34]],
    pad:[-51,-51,-24], direction:[-.28,-.71,.66],
  },
  wheel:{
    centre:[-33,-77],anchor:[-154,19,0],roll:75,
    flex:[[60,52,36],[76,57,42],[70,59,40],[45,41,36]],
    pad:[-55,-59,-23], direction:[-.45,-.65,.66],
  },
  belt:{
    centre:[-38,-71],anchor:[-134,25,0],roll:90,
    flex:[[71,30,34],[82,35,38],[77,39,32],[40,57,16]],
    pad:[-56,-48,-15],direction:[-.15,-.20,.69],
  },
  cable:{
    centre:[-46,-67],anchor:[-169,34,0],roll:90,
    flex:[[67,36,22],[79,32,25],[81,29,32],[50,50,12]],
    pad:[-61,-39,-15],direction:[-.48,-.48,.72],
  },
  cord:{
    centre:[-29,-68],anchor:[-25,7,79],roll:90,
    flex:[[53,82,56],[66,86,48],[51,82,46],[32,48,48]],
    pad:[-45,-59,-14],direction:[-.09,-.66,.75],
  },
  patch:pinch,
  bulbs:{
    centre:[-12,-77],anchor:[-118,0,7],roll:90,
    flex:[[2,1,6],[4.3,1,0],[3,2,1.3],[2,2.7,2]],
    pad:[-64,-67,-24],direction:[-.68,-.46,.57],
  },
};
const rad=THREE.MathUtils.degToRad;
const fuseTurn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(.59),-Math.sin(.59),0),Math.PI);
const zAxis = new THREE.Vector3(0,0,1);
export const CORD_TURN=Math.PI/2-.3;
export const handAnchor = (pose:HandPose) => new THREE.Vector3(...fit[pose].anchor).multiplyScalar(.001);

// Width, depth, corner radius and (for loops) radius of the coiled material.
// The grip frame is already rolled up against the fingers here.
const sections:Partial<Record<HandPose,[number,number,number,number?]>>={
  torch:[20,20,20],grip:[14,14,14],handlebar:[16.5,16.5,16.5],fuse:[18,18,18],
  jerry:[6.5,6.5,6.5],wheel:[19,19,19,154],belt:[25,14,3,134],
  cord:[7.5,31,6,83],cable:[31,21,17,169],
};

/** Fit the soft lining into the space between the bones and the object.
 * The shallow overlap at the contact patch keeps the folded inside of the
 * glove seated even where the low-detail mesh spans a knuckle in one face. */
export function seatPads(pose:HandPose,positions:number[]){
  const section=sections[pose];
  if(!section)return;
  const [w,h,r,curve]=section,{centre,roll}=fit[pose];
  const cos=Math.cos(rad(roll)),sin=Math.sin(rad(roll));
  for(let i=0;i<positions.length;i+=3){
    const z=positions[i+2],bend=curve?z*z/(2*curve):0;
    const x=positions[i]-centre[0]+bend*cos,y=positions[i+1]-centre[1]+bend*sin;
    const dx=Math.max(0,Math.abs(x)-w+r),dy=Math.max(0,Math.abs(y)-h+r);
    const n=Math.sqrt(dx*dx+dy*dy),gap=n-r;
    if(gap<=-1.6||gap>=12||!n)continue;
    const pressure=Math.min(4.7,(gap+1.6)*.85)*(1-THREE.MathUtils.smoothstep(gap,5.5,12))/n;
    positions[i]-=Math.sign(x)*dx*pressure;
    positions[i+1]-=Math.sign(y)*dy*pressure;
  }
}

/** Let both thumb joints share the curl. A 15 mm lever from the interphalangeal
 * joint puts the fleshy pad on the target, with another 10 mm of rounded tip.
 * The bend plane rotates with opposition at the base of the metacarpal. */
function thumbOf(f: Fit): Digit {
  const base=f===fit.open||f===fit.idle||f===pinch ? new THREE.Vector3(-10,-23,-24) : new THREE.Vector3(-6,-17,-24);
  const axis=new THREE.Vector3(...f.pad).sub(base), reach=axis.length();
  axis.normalize();
  const bow=new THREE.Vector3(...f.direction).projectOnPlane(axis).normalize().negate();
  let low=0,high=rad(71),bend=0,tilt=0;
  for(let i=0;i<16;i++){
    bend=(low+high)*.5;
    const along=45+32*Math.cos(bend)+15*Math.cos(2.12*bend);
    const across=32*Math.sin(bend)+15*Math.sin(2.12*bend);
    tilt=Math.atan2(across,along);
    if(along*along+across*across>reach*reach)low=bend;else high=bend;
  }
  const joints=[base];
  for(const [length,angle] of [[45,tilt],[32,tilt-bend],[25,tilt-2.12*bend]]) {
    joints.push(joints[joints.length-1].clone().addScaledVector(axis,length*Math.cos(angle)).addScaledVector(bow,length*Math.sin(angle)));
  }
  return {joints,radius:13.6,spread:0};
}

export function handRig(pose:HandPose){
  const cfg=fit[pose];
  const digits:Digit[]=fingers.map(([x,y,z,p,m,d,radius],i)=>{
    // Bring the digits together inside the can's short bail.
    const joints=[new THREE.Vector3(x,y,z*(pose==='jerry'?.87:1))];
    const spread=rad((pose==='open'?[-9,-2,5,13]:pose==='idle'?[-5,-1,2,6]:pose==='jerry'?[1,0,0,-1]:[-1,0,0,1])[i]);
    let bend=0;
    for(let s=0;s<3;s++) {
      bend+=rad(cfg.flex[i][s]);
      const len=[p,m,d][s], reach=len*Math.cos(spread);
      joints.push(joints[s].clone().add(new THREE.Vector3(-reach*Math.sin(bend),-reach*Math.cos(bend),len*Math.sin(spread))));
    }
    return {joints,radius,spread};
  });
  const quaternion=new THREE.Quaternion().setFromAxisAngle(zAxis,rad(cfg.roll));
  // An overhand grasp puts the thumb at the rear of the lamp. The forearm
  // reaches under the camera while the lens still points along local -Z.
  if(pose==='torch')quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),Math.PI));
  if(pose==='cord')quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),CORD_TURN));
  if(pose==='fuse')quaternion.multiply(fuseTurn);
  return {
    pose,digits,thumb:thumbOf(cfg),
    grip:new THREE.Vector3(...cfg.centre,0).multiplyScalar(.001),
    anchor:handAnchor(pose),quaternion,
    wrist:new THREE.Vector3(),axis:zAxis.clone(),palm:new THREE.Vector3(-1,0,0),fingers:new THREE.Vector3(0,-1,0),
  };
}
export type HandRig=ReturnType<typeof handRig>;
