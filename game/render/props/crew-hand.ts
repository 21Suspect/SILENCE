import * as THREE from 'three';
import { createCrewArm, FOREARM } from './crew-arm';
import type { Grip, HandPose, HandRig } from './hand-rig';

type Skin=Pick<HandRig,'grip'|'anchor'|'quaternion'> & {geometry:THREE.BufferGeometry};
type Side={s:number;arm:THREE.Mesh;elbow:THREE.Mesh};
const front=new THREE.Vector3(0,0,1);
const up=new THREE.Vector3(0,1,0);
const lateral=new THREE.Vector3(1,0,0);
const cradle=new THREE.Vector3(-.018,-.119,0);

/** All hikers borrow the same indexed skin for a given grip. Mirroring the
 * wrist geometry (not the whole hierarchy) keeps lettering on items readable. */
export function handLibrary(build:(pose:HandPose)=>Skin){
  const skins=new Map<HandPose,{right:Skin;left:Skin}>();
  return {
    get(pose:HandPose,s:number){
      let pair=skins.get(pose);
      if(!pair){
        const right=build(pose),{x,y,z,w}=right.quaternion;
        const grip=right.grip.clone();grip.x=-grip.x;
        const left={geometry:right.geometry,anchor:right.anchor,grip,quaternion:new THREE.Quaternion(x,-y,-z,w)};
        pair={right,left};skins.set(pose,pair);
      }
      return s<0?pair.left:pair.right;
    },
    dispose(){for(const {right} of skins.values())right.geometry.dispose();skins.clear();},
  };
}

export function hikerWrist(torso:THREE.Mesh,side:Side,library:ReturnType<typeof handLibrary>){
  const {s}=side,arm=createCrewArm();
  let shape=library.get('idle',s);
  const pivot=new THREE.Group(),glove=new THREE.Mesh(shape.geometry,torso.material);
  pivot.name=s<0?'Left wrist':'Right wrist';glove.name='Glove';glove.scale.x=s;glove.receiveShadow=true;
  pivot.add(glove);pivot.position.set(0,-FOREARM,0);side.elbow.add(pivot);
  const contact=new THREE.Vector3(),axis=new THREE.Vector3(),orientation=new THREE.Quaternion();
  const mount=new THREE.Quaternion(),armRest=new THREE.Vector3(),fingers=new THREE.Vector3();
  const reaching=new THREE.Quaternion();
  const aim=new THREE.Euler(0,0,0,'YXZ');
  function pose(name:HandPose){
    shape=library.get(name,s);glove.geometry=shape.geometry;
  }
  function fit(object:THREE.Object3D,twist=0){
    if(object.parent!==pivot)pivot.add(object);
    object.quaternion.setFromAxisAngle(front,twist).multiply(shape.quaternion);
    object.position.copy(shape.grip).sub(axis.copy(shape.anchor).applyQuaternion(object.quaternion));
  }
  function carry(kind:Grip,object:THREE.Object3D,crouch:number,swing:number,lag=swing){
    pose(kind);
    // Keep the elbow below the shoulder. At walking height the weight is
    // suspended from the grip. Crouching rotates the forearm forward to
    // clear the ground and brings the hand around the side of the knee.
    const heavy=kind==='jerry';
    const bend=THREE.MathUtils.smoothstep(crouch,.03,1);
    const low=kind==='cable'||heavy?Math.sqrt(bend):bend;
    const amount=(1-low*.75)*(heavy?.084:kind==='fuse'?.242:.175);
    const arc=swing*amount,tilt=lag*amount;
    if(kind==='bulbs'){
      // An open carton needs the palm underneath it. Flex the wrist,
      // not the shoulder, and keep the open lid forward of the leg.
      const shoulder=arm.begin(torso,side);
      contact.set(-.327,shoulder.y-.38,shoulder.z-.344+.16*arc);
      orientation.setFromAxisAngle(up,1.395);
      arm.solve(torso,side,pivot,contact,shape.grip,orientation,Math.PI/2,.095);
      fit(object);
      return;
    }
    const lift=low*(kind==='cable'?1.78:1.55);
    const pitch=.115-tilt;
    const turn=heavy?.55+1.2*THREE.MathUtils.smoothstep(low,0,.49):-.15-1.42*THREE.MathUtils.smoothstep(low,0,.89);
    const roll=heavy?-.054+lift:-.187-lift;
    orientation.setFromEuler(aim.set(pitch,turn,roll));
    // The upper sleeve lags the forward boot. The separate swing of the load
    // is damped again, so it settles after the last step rather than snapping.
    const upper=.06+arc-.46*low;
    contact.set(heavy?-.32:-.232,-Math.cos(upper),Math.sin(upper));
    const lower=.242+lift*.91-arc;
    axis.set(heavy?-.393:-.214,-Math.cos(lower),-Math.sin(lower));
    arm.place(torso,side,pivot,contact,axis,orientation);
    // Only the round grips turn in the fingers. Gravity keeps the can upright
    // and weights the wheel or coil below the knuckles instead of the wrist.
    if(kind==='fuse'||kind==='patch')fit(object);
    else {
      const mountAngle=2*Math.atan2(shape.quaternion.z,shape.quaternion.w);
      const hanging=heavy?mountAngle:-Math.PI/2+.065;
      fit(object,hanging-mountAngle-roll);
    }
  }
  function torch(object:THREE.Object3D,pitch:number,yaw:number,raised=1,crouch=0,swing=0) {
    pose('torch');
    orientation.setFromEuler(aim.set(pitch,THREE.MathUtils.clamp(yaw,-.45,.45),0));
    // The light aims along its own -Z. Invert the shared overhand mount so
    // the thumb points towards the hiker, not along the beam.
    orientation.multiply(mount.copy(shape.quaternion).invert());
    orientation.multiply(mount.setFromAxisAngle(front,-.27*Math.max(0,pitch)));
    contact.set(.142,-.204+.07*pitch,-.209);
    fingers.set(0,-1,0).applyQuaternion(orientation);
    axis.copy(fingers);
    axis.y-=.056;axis.z-=.387;
    if(raised<1){
      // An unlit torch hangs with the lens slightly down and behind the hip.
      // Raise the elbow and turn the forearm together, keeping the same grip.
      const step=.19*swing,tilt=.3+.44*crouch-step,reach=1.72*raised*(1-raised);
      mount.setFromEuler(aim.set(tilt,-.08,.14));
      fingers.lerp(armRest.set(0,-1,0).applyQuaternion(mount),1-raised);
      fingers.z-=reach;
      // Separate the half-turn from the aim so that looking up or down
      // cannot flip the interpolation onto the other side of the wrist.
      orientation.multiply(reaching.setFromAxisAngle(lateral,Math.PI)).slerp(mount,1-raised);
      orientation.multiply(reaching.setFromAxisAngle(lateral,Math.PI*raised));
      mount.setFromUnitVectors(armRest.set(0,-1,0).applyQuaternion(orientation),fingers.normalize());
      orientation.premultiply(mount);
      contact.normalize().lerp(armRest.set(.164,-.98,.08-.23*crouch+step),1-raised);
      axis.lerp(armRest.set(.171,-Math.cos(tilt),-Math.sin(tilt)),1-raised);
      axis.z-=reach;
    }
    arm.place(torso,side,pivot,contact,axis,orientation);
    fit(object);
  }
  function ride(grip:THREE.Vector3,sweep:THREE.Quaternion,steer=0){
    pose('handlebar');
    // g0 -> g1 on the swept handlebars in models_bicycle.py, turned to -Z.
    axis.set(-s*.004,-.002,-.115).normalize().applyQuaternion(sweep);
    axis.set(-axis.x,axis.y,-axis.z);
    orientation.setFromUnitVectors(front,axis);
    // Direct the elbow behind the wrist and close to the ribs. Keeping a
    // perfectly straight wrist here would force the elbows up and out.
    contact.set(s*.39-steer*.97,-.10,.04+.4*steer*steer).applyQuaternion(torso.quaternion);
    arm.solve(torso,side,pivot,grip,shape.grip,orientation,s*.064+steer*1.055,0,contact);
  }
  function rest(kneeHeight:number){
    pose('idle');
    contact.set(s*.126,kneeHeight+.106,-.36);
    orientation.setFromAxisAngle(up,s*1.88);
    arm.solve(torso,side,pivot,contact,shape.grip,orientation,s*Math.PI/2,.11);
  }
  function support(weight=1,dip=0){
    // The thighs straddle the carrier. Cup each one from behind with the
    // first row of finger joints, a little short of the back of the knee.
    pose('idle');
    contact.set(s*.281,-.019,-.034).applyQuaternion(torso.quaternion).add(torso.position);
    orientation.setFromEuler(aim.set(0,-s*1.22,-s*.87)).premultiply(torso.quaternion);
    axis.copy(cradle).setX(s*cradle.x);
    arm.solve(torso,side,pivot,contact,axis,orientation);
    if(weight<1){
      reaching.setFromEuler(aim.set(-.16+.38*dip-torso.rotation.x,0,s*(.1+.14*dip)));
      side.arm.quaternion.slerp(reaching,1-weight);
      side.elbow.rotation.x=THREE.MathUtils.lerp(.38-.16*dip,side.elbow.rotation.x,weight);
      pivot.quaternion.slerp(reaching.identity(),1-weight);
    }
  }
  function free(pitch:number,out:number,bend:number){
    pose('idle');arm.swing(side,pivot,pitch,out,bend);
  }
  return {pivot,glove,carry,torch,ride,rest,support,free,open:()=>pose('open')};
}
