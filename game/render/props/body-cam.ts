import * as THREE from 'three';
import assets from '../../data/world-assets.json';
import { hikerModel } from './hiker-model';
import { handLibrary } from './crew-hand';
import { positionRider } from './crew-arm';
import { handRig } from './hand-rig';
import { createRigSleeve } from './hand-pose';
import { patchHandSpill } from './hand-spill';
import { createCrewShadows } from './crew-shadows';
import type { BicycleView } from './bicycle';

type Floor = (x:number,z:number,y:number) => number;
type Step = { phase:number; motion:number; running:number; height:number; bodyYaw:number; slot:number; along?:number; leftShoulder?:THREE.Vector3; rightShoulder?:THREE.Vector3 };
const {clamp,smoothstep}=THREE.MathUtils;
const hinge=(opposite:number,a:number,b:number)=>Math.acos(clamp((a*a+b*b-opposite*opposite)/(2*a*b),-1,1));

/** Keep the same clothes, trouser seams, boots, pedals and footfall phase seen by
 * other hikers. Feet solve against the walking surface, including raised decks. */
export function createBodyCam(scene: THREE.Scene, floor: Floor) {
  const shadows=createCrewShadows(scene,floor);
  // Keep the original hiker's hand anchors and elbow solve. The dressed
  // sleeves supply the visible skin, so this private rig only needs joints.
  const hands=handLibrary(pose=>({...handRig(pose),geometry:new THREE.BufferGeometry()}));
  const left=createRigSleeve(scene,'left'),right=createRigSleeve(scene,'right');
  let riding=false;
  const root=new THREE.Group();root.name='Wearer';scene.add(root);
  function outfit(slot:number){
    const rig=hikerModel(slot,hands);
    rig.pack(false);rig.head.visible=false;
    if(rig.torso.material instanceof THREE.MeshStandardMaterial)patchHandSpill(scene,rig.torso.material,'glove');
    rig.onDressed(material=>patchHandSpill(scene,material,'glove'));
    root.add(rig.root);
    rig.torso.add(left.mesh,right.mesh);
    const limbs=rig.sides.map(side=>{
      side.arm.visible=false;
      return {...side,sleeve:side.s<0?left:right,lift:0,ahead:0,across:0,rise:0};
    });
    return {rig,limbs};
  }
  let slot=0,{rig,limbs:sides}=outfit(slot);
  const footAt=new THREE.Vector3(),reverse=new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP,Math.PI);
  const grips=[assets.bicycle_fork.hooks.grip_right,assets.bicycle_fork.hooks.grip_left];
  const column=new THREE.Vector3().fromArray(assets.bicycle.hooks.steer_bottom);
  const axis=new THREE.Vector3().fromArray(assets.bicycle.hooks.steer_top).sub(column).normalize();
  const sweep=new THREE.Quaternion(),contact=new THREE.Vector3();
  function update(p:THREE.Vector3,cam:THREE.PerspectiveCamera,v:THREE.Vector3,step:Step,visible:boolean,air:boolean,bike?:BicycleView) {
    // Even outside the lens the shoulders still drive the lamp and gear.
    // Avoid probing ground beneath hidden boots while looking forwards.
    const bottom=cam.rotation.x-THREE.MathUtils.degToRad(cam.fov*.5);
    const legsVisible=visible && bottom<-.84;
    root.visible=visible;
    riding=!!bike;
    shadows.begin(cam.position);
    if(!visible){shadows.end();return;}
    if(step.slot!==slot){
      slot=step.slot;rig.dispose();({rig,limbs:sides}=outfit(slot));
    }
    const {phase,motion,running,bodyYaw:yaw}=step;
    const crouch=clamp((1.69-step.height)/.64,0,1);
    const stride=smoothstep(motion,.06,crouch>.5?.54:1);
    const glance=smoothstep(-cam.rotation.x,.18,1.22);
    const hipZ=bike?.335:.155+.084*glance+.286*crouch+.08*running;
    let hipY=bike?1.035:.898-.421*crouch-.05*stride-.056*running;
    if(bike){root.position.copy(bike.root.position);root.quaternion.copy(bike.root.quaternion).multiply(reverse);}
    else {root.position.copy(p);root.rotation.set(0,yaw,0,'YXZ');}
    const speed=Math.max(.001,Math.hypot(v.x,v.z)), sin=Math.sin(yaw),cos=Math.cos(yaw);
    const along=-(sin*v.x+cos*v.z)/speed,across=(cos*v.x-sin*v.z)/speed;
    step.along=along;
    for(const limb of sides) {
      const {s}=limb, cycle=(phase/Math.PI+(s===1?1:0))%2;
      if(bike){
        limb.lift=0;limb.across=.045*s;
        limb.ahead=hipZ-.17+s*.17*Math.sin(bike.crankAngle);
        limb.rise=.418+s*.17*Math.cos(bike.crankAngle);
      }else{
        // During stance the foot travels linearly backwards as the eye moves
        // forwards. The returning foot clears the ground on the other half.
        const sweep=cycle<=1?1-2*cycle:2*smoothstep(cycle,1,2)-1;
        const reach=(.365+.078*running-.13*crouch)*stride*sweep;
        limb.across=.032*s*(1+crouch)+reach*across;
        limb.ahead=reach*along+.116*glance+(.21-.054*s)*crouch+(air?.09*s:0);
        limb.lift=air?.8+.18*s:Math.max(0,-Math.sin(Math.PI*cycle))*stride;
        footAt.set(.1*s+limb.across,0,hipZ-limb.ahead-.055).applyQuaternion(root.quaternion).add(p);
        const delta=air||!legsVisible?0:clamp(floor(footAt.x,footAt.z,p.y+.065)-p.y,-.2,.23);
        limb.rise=.105+delta+limb.lift*(.106+.165*running);
        const limit=Math.sqrt(Math.max(.12,.822**2-limb.ahead**2-limb.across**2));
        hipY=Math.min(hipY,limb.rise+limit);
      }
    }
    const {torso}=rig;
    torso.position.set(0,hipY,hipZ);
    torso.rotation.set(bike?-.177:-.081-.54*crouch-.14*running,0,0,'YXZ');
    if(bike){positionRider(torso,hipY,hipZ,bike.steer);sweep.setFromAxisAngle(axis,bike.steer);}
    torso.updateWorldMatrix(true,false);
    for(const {s,arm,hold,leg,calf,foot,across:side,ahead,rise,lift} of sides) {
      const shoulder=s<0?step.leftShoulder:step.rightShoulder;
      arm.position.z=s>0&&!bike?-.03:0;
      if(shoulder)shoulder.copy(arm.position).applyMatrix4(torso.matrixWorld);
      if(bike){
        contact.fromArray(grips[s<0?0:1]).sub(column).applyQuaternion(sweep).add(column);
        contact.set(-contact.x,contact.y,-contact.z);
        hold.ride(contact,sweep,bike.steer);
      }else{
        const swing=-s*stride*Math.cos(phase)*along;
        // A loose elbow leaves the glove just in front of the hip. The
        // downstroke still travels behind it when walking or running.
        hold.free(.155-.45*swing-.13*stride+.035*crouch-torso.rotation.x,(.145+.063*crouch)*s,.47+.36*running+.37*crouch);
      }
      leg.visible=legsVisible;
      const down=Math.hypot(hipY-rise,side), length=Math.max(.01,Math.hypot(down,ahead));
      leg.position.set(s*.1,hipY,hipZ);
      leg.rotation.set(Math.atan2(ahead,down)+hinge(.411,.412,length),0,Math.atan2(side,hipY-rise),'ZXY');
      calf.rotation.x=hinge(length,.411,.412)-Math.PI;
      foot.quaternion.copy(leg.quaternion).multiply(calf.quaternion).invert();
      if(!bike){foot.rotateY(-s*.076);foot.rotateX(-lift*(.24+.32*running));}
    }
    if(legsVisible&&!bike&&!air)shadows.feet(root,sides);
    shadows.end();
  }
  function arms(leftBusy:boolean,rightBusy:boolean,passenger:boolean){
    if(!root.visible)return;
    for(const {s,arm,elbow,wrist,hold,sleeve} of sides){
      if(!passenger&&(s<0?leftBusy:rightBusy)){sleeve.mesh.visible=false;continue;}
      if(passenger)hold.support();
      sleeve.follow(arm,elbow,wrist,riding&&!passenger,slot);
    }
  }
  return {root,update,arms,dispose(){
    root.removeFromParent();shadows.dispose();left.dispose();right.dispose();rig.dispose();hands.dispose();
  }};
}
