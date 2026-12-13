import * as THREE from 'three';
import { createGlove, type Grip } from './field-glove';
import { handRig } from './hand-rig';
import { UPPER_ARM, FOREARM } from './crew-arm';
import { isHeavy, type ItemKind } from '../../sim/objectives/objectives';

type HandPose = {
  phase: number; motion: number; running: number; landing: number; grip: number;
  rack: boolean; reduced: boolean; slot: number;
  bodyYaw: number; height: number; mounted: boolean; along?: number;
  leftShoulder?: THREE.Vector3; rightShoulder?: THREE.Vector3;
  leftBusy: boolean; rightBusy: boolean;
};
type Held = Exclude<Grip,'torch'>;
const { clamp, degToRad, smoothstep } = THREE.MathUtils;
const NORMAL_VIEW = Math.tan(degToRad(69/2));
const AXIS_X=new THREE.Vector3(1,0,0),UP=new THREE.Vector3(0,1,0),AXLE=new THREE.Vector3(0,0,1);
const LEFT=new THREE.Vector3(-.218,-.169,.184), RIGHT=new THREE.Vector3(.219,-.26,.08);

// The loose arm is bound straight along wrist-local +Y. Cache its bind points
// and the attachment for the left hand, whose vertex buffer is mirrored on X.
function carry(kind:Grip,x:number,y:number,z:number,pitch:number,yaw:number,roll:number,swing:number,
  push:number,raise:number,tilt:number) {
  const shape=handRig(kind),q=shape.quaternion;
  const mount=kind==='torch'?q:new THREE.Quaternion(q.x,-q.y,-q.z,q.w);
  const inverse=q.clone().invert();
  const wrist=shape.grip.clone().negate().applyQuaternion(inverse);
  const up=UP.clone().applyQuaternion(inverse);
  const elbow=wrist.clone().addScaledVector(up,FOREARM);
  const grip=shape.grip.clone();if(kind!=='torch')grip.x=-grip.x;
  return {hand:new THREE.Vector3(x,y,z),anchor:shape.anchor,mount,wrist,up,elbow,grip,pitch,yaw,roll,swing,push,raise,tilt};
}

// Metres from the eyes, in torso space. A pinched kit and the loose loops
// hang from the top. The open carton needs the palm underneath its base.
// Last three numbers are reach, lift and tilt added at full crouch, measured
// against the lowest point on the carried mesh (including the cable's plug).
export const CARRY = {
  torch: carry('torch', .174,-.159,-.326, .013,.014,-.045,.133, 0,0,0),
  fuse:  carry('fuse', -.321,-.735,-.090, .41,-.20,-.13,.205, .082,.084,.30),
  jerry: carry('jerry',-.391,-.733,-.090, .15, .73,   0,.064, .294,.295,.154),
  bulbs: carry('bulbs',-.248,-.520,-.200, .04,1.28,Math.PI/2,.063, .045,.046,0),
  patch: carry('patch',-.339,-.737,-.097, .20,-.13,   0,.145, .150,.163,.43),
  wheel: carry('wheel',-.344,-.749,-.082, .18,-.15,-Math.PI/12,.115, .150,.163,.43),
  cord:  carry('cord', -.333,-.733,-.086, .20,-.15,   0,.185, .082,.084,.30),
  belt:  carry('belt', -.344,-.739,-.078, .20,-.15,   0,.157, .150,.163,.43),
  cable: carry('cable',-.353,-.736,-.082, .24,-.15,   0,.094, .270,.286,.56),
};
type Carry=ReturnType<typeof carry>;

type Glove=ReturnType<typeof createGlove>;
const FREE={wrist:new THREE.Vector3(),elbow:new THREE.Vector3(0,FOREARM,0),up:UP};

/** One continuous jacket shell over the hiker's elbow. Project both bones into
 * the glove's bind frame, mirroring only the skin on the left. */
function sleeveSkin(glove:Glove){
  const {sleeve}=glove,right=glove.mesh.scale.x>0;
  const inverse=new THREE.Quaternion(),turn=new THREE.Quaternion();
  const elbow=new THREE.Vector3(),tmp=new THREE.Vector3();
  function local(direction:THREE.Vector3) {
    direction.applyQuaternion(inverse);if(!right)direction.x=-direction.x;
    return direction.normalize();
  }
  function bind(m:THREE.Matrix4,origin:THREE.Vector3,at:THREE.Vector3) {
    m.makeRotationFromQuaternion(turn).setPosition(tmp.copy(origin).applyQuaternion(turn).negate().add(at));
  }
  return (cfg:typeof FREE,fore:THREE.Vector3,upper:THREE.Vector3,mount:THREE.Quaternion)=>{
    inverse.copy(mount).invert();
    local(fore);
    local(upper);
    turn.setFromUnitVectors(cfg.up,fore);
    bind(sleeve.fore,cfg.wrist,cfg.wrist);
    turn.setFromUnitVectors(cfg.up,upper);
    elbow.copy(cfg.wrist).addScaledVector(fore,FOREARM);
    bind(sleeve.upper,cfg.elbow,elbow);
    const sphere=glove.mesh.geometry.boundingSphere!;
    const center=sphere.center.copy(elbow).addScaledVector(upper,UPPER_ARM).multiplyScalar(.5);
    sphere.radius=Math.max(center.length()+(cfg===FREE ? .205 : .132),center.distanceTo(elbow)+.09);
  };
}

/** Follow the existing idle, passenger support and steering poses exactly.
 * The arm rig still owns the rotations and contacts. Only its three visible
 * pieces are replaced by the one dressed mesh. */
export function createRigSleeve(scene:THREE.Scene,side:'left'|'right'){
  const glove=createGlove(scene,side),mesh=glove.mesh,skin=sleeveSkin(glove);
  const joint=new THREE.Vector3(),fore=new THREE.Vector3(),upper=new THREE.Vector3();
  mesh.name=side==='right'?'Right jacket sleeve':'Left jacket sleeve';
  function follow(arm:THREE.Mesh,elbow:THREE.Mesh,wrist:THREE.Group,riding:boolean,slot:number){
    glove.grip(riding?'handlebar':'idle',slot,0);
    joint.copy(elbow.position).applyQuaternion(arm.quaternion).add(arm.position);
    mesh.quaternion.copy(arm.quaternion).multiply(elbow.quaternion);
    mesh.position.copy(wrist.position).applyQuaternion(mesh.quaternion).add(joint);
    mesh.quaternion.multiply(wrist.quaternion);
    skin(FREE,fore.subVectors(joint,mesh.position),upper.subVectors(arm.position,joint),mesh.quaternion);
  }
  return {mesh,follow,dispose:glove.dispose};
}

/** Solve the occupied hand back to the shoulder fixed by the body camera. */
export function createSleevePose(glove:Glove,camera:THREE.PerspectiveCamera,right=false) {
  const skin=sleeveSkin(glove),shoulder=new THREE.Vector3(),out=new THREE.Vector3();
  const wrist=new THREE.Vector3(),axis=new THREE.Vector3(),elbow=new THREE.Vector3(),pole=new THREE.Vector3();
  const fore=new THREE.Vector3(),upper=new THREE.Vector3(),tmp=new THREE.Vector3();
  function origin() {
    const f=camera.userData.handPose as HandPose|undefined;
    const seam=right ? f?.rightShoulder : f?.leftShoulder;
    // The body can be skipped while loading, flying or comparing performance.
    // Ignore a stale marker rather than pulling the arm back to the last frame.
    const d=seam?.distanceToSquared(camera.position)??0;
    if(seam&&d>.1**2&&d<.8**2)shoulder.subVectors(seam,camera.position).applyAxisAngle(UP,-(f?.bodyYaw??camera.rotation.y));
    else shoulder.copy(right?RIGHT:LEFT);
    return shoulder;
  }
  function solve(cfg:Carry,contact:THREE.Vector3,orientation:THREE.Quaternion,mount:THREE.Quaternion,raised=0){
    wrist.copy(cfg.grip).applyQuaternion(orientation).negate().add(contact);
    axis.subVectors(wrist,shoulder);
    const span=axis.length(),reach=clamp(span,.07,UPPER_ARM+FOREARM-.003);
    axis.normalize();
    if(span!==reach){contact.addScaledVector(axis,reach-span);wrist.addScaledVector(axis,reach-span);}
    // The point of the elbow travels behind the ribs, never through the torso.
    const along=(UPPER_ARM**2-FOREARM**2+reach**2)/(2*reach);
    pole.set(right ? .47 : -.47,0,1);
    if(right)pole.lerp(out.copy(UP).applyQuaternion(orientation),raised*.84);
    pole.projectOnPlane(axis).normalize();
    elbow.copy(shoulder).addScaledVector(axis,along).addScaledVector(pole,Math.sqrt(Math.max(0,UPPER_ARM**2-along**2)));
    fore.subVectors(elbow,wrist).normalize();
    if(right) {
      // Turning across the chest or looking up can exceed a comfortable
      // wrist angle. Fold the elbow instead and let the hand leave the view.
      const angle=Math.acos(clamp(fore.dot(out),-1,1));
      if(angle>.65){
        fore.multiplyScalar(Math.sin(.65)).addScaledVector(out,Math.sin(angle-.65)).normalize();
        elbow.copy(wrist).addScaledVector(fore,FOREARM).sub(shoulder).setLength(UPPER_ARM).add(shoulder);
        contact.add(tmp.copy(elbow).addScaledVector(fore,-FOREARM).sub(wrist));
      }
    }
    skin(cfg,fore,upper.subVectors(shoulder,elbow),mount);
  }
  return {origin,solve};
}

export function createCarryingHand(scene:THREE.Scene,camera:THREE.PerspectiveCamera){
  const left=createGlove(scene,'left'),actor=left.mesh,arm=createSleevePose(left,camera);
  const position=new THREE.Vector3(),offset=new THREE.Vector3(),wrist=new THREE.Quaternion();
  const body=new THREE.Quaternion(),twist=new THREE.Quaternion(),mount=new THREE.Quaternion(),angles=new THREE.Euler(0,0,0,'YXZ');
  let previous=-Infinity,last:THREE.Object3D|undefined,swing=0,oldYaw=0,turn=0;
  function pose(model:THREE.Object3D,kind:Held,time:number) {
    const f=camera.userData.handPose as HandPose|undefined, cfg=CARRY[kind];
    const dt=clamp(time-previous,0,.06),same=last===model&&time-previous<.2&&time>=previous;
    const yaw=f?.bodyYaw??camera.rotation.y, still=!!f?.reduced;
    const crouch=clamp((1.69-(f?.height??1.69))/.64,0,1);
    const can=kind==='jerry';
    const weight=can ? .66 : kind==='bulbs' ? .75 : 1;
    const motion=still?0:(f?.motion??0), run=f?.running??0, phase=f?.phase??0;
    const hold=1-.8*(f?.grip??0);
    // At left heel strike the left hand is back and the right hand forward.
    const stride=-motion*cfg.swing*(1+run*.72)*hold*Math.cos(phase)*(f?.along??1);
    if(!same||still){swing=stride;turn=0;}
    else {
      swing=THREE.MathUtils.damp(swing,stride,16*weight,dt);
      turn=clamp((turn+Math.sin(yaw-oldYaw)*.22)*Math.exp(-dt*9),-.11,.11);
    }
    previous=time;oldYaw=yaw;last=model;
    const landing=still?0:(f?.landing??0);
    const breath=still?0:hold*Math.sin(time*1.52)*.002;
    const shoulder=arm.origin();
    position.copy(cfg.hand).sub(LEFT).applyAxisAngle(UP,turn)
      .applyQuaternion(wrist.setFromEuler(angles.set(swing,0,0))).add(shoulder);
    // Preserve floor clearance as the crouching torso leans forward.
    position.addScaledVector(offset.subVectors(LEFT,shoulder),crouch);
    position.z-=crouch*cfg.push;
    position.y+=crouch*cfg.raise+breath+.008*motion*Math.cos(phase*2)-.024*landing;
    position.x-=.024*crouch;
    // Let weight trail the arm. Keep the lamp carton level as the forearm
    // rises and bring the heavy can clear of the floor when crouching.
    wrist.setFromEuler(angles.set(cfg.pitch+swing*.55-.034*landing+crouch*cfg.tilt,
      cfg.yaw+turn+(can ? .755*crouch : 0),cfg.roll+.024*motion*Math.cos(phase)));
    body.setFromAxisAngle(UP,yaw);
    model.quaternion.copy(body).multiply(wrist).multiply(cfg.mount);
    // Rotate the hand around the round bail when lifting a can, keeping
    // both the heavy tank upright and the wrist clear of the second rail.
    if(can)wrist.multiply(twist.setFromAxisAngle(AXLE,.665*Math.sqrt(crouch)));
    mount.copy(wrist).multiply(cfg.mount);
    left.grip(kind,f?.slot??0,0);
    arm.solve(cfg,position,wrist,mount);
    actor.position.copy(position).applyQuaternion(body).add(camera.position);
    actor.quaternion.copy(body).multiply(mount);
    model.position.copy(actor.position).sub(offset.copy(cfg.anchor).applyQuaternion(model.quaternion));
  }
  return {
    update(p:{group:THREE.Object3D;kind:ItemKind}|undefined,time:number) {
      const f=camera.userData.handPose as HandPose|undefined;
      const racked=p&&isHeavy(p.kind)&&f?.rack;
      if(p&&f?.mounted&&!racked)p.group.visible=false;
      if(!p||!p.group.visible||p.kind==='backpack'||racked){
        left.hide();last=undefined;
      } else pose(p.group,p.kind,time);
      if(f)f.leftBusy=actor.visible;
    },
    dispose:left.dispose,
  };
}

/** Keep the torch pointed along the gaze. Angular lag uses the last world
 * forward in this camera's frame so crossing ±π introduces no discontinuity. */
export function createTorchHand(scene:THREE.Scene,camera:THREE.PerspectiveCamera){
  const glove=createGlove(scene,'right'),cfg=CARRY.torch,actor=glove.mesh;
  const arm=createSleevePose(glove,camera,true);
  const old=new THREE.Vector3(),delta=new THREE.Vector3(),offset=new THREE.Vector3();
  const position=new THREE.Vector3(),aim=new THREE.Vector3();
  const body=new THREE.Quaternion(),inverse=new THREE.Quaternion(),mount=new THREE.Quaternion();
  const wrist=new THREE.Quaternion(),target=new THREE.Quaternion(),attachment=cfg.mount.clone().invert();
  const turn=new THREE.Quaternion(),angles=new THREE.Euler(0,0,0,'YXZ');
  let previous=-Infinity,lagX=0,lagY=0,pendulum=0,last:THREE.Object3D|undefined;
  function update(model:THREE.Object3D|undefined,time:number,raised:number,press=0) {
    const f=camera.userData.handPose as HandPose|undefined,reduced=!!f?.reduced;
    if(f)f.rightBusy=!!model&&!f.mounted;
    if(!model||f?.mounted){glove.hide();last=undefined;return;}
    const dt=clamp(time-previous,0,.06),same=last===model&&time-previous<.2&&time>=previous;
    previous=time;last=model;
    const run=f?.running??0,motion=reduced?0:(f?.motion??0);
    const steady=reduced?0:1-(f?.grip??0)*.8;
    if(!same||reduced)lagX=lagY=0;
    else if(dt>0){
      delta.copy(old).applyQuaternion(inverse.copy(camera.quaternion).invert());
      const ease=Math.exp(-14*dt);
      lagX=clamp((lagX+delta.x*.105)*ease,-.023,.023);
      lagY=clamp((lagY+delta.y*.095)*ease,-.021,.021);
    }
    old.set(0,0,-1).applyQuaternion(camera.quaternion);
    const phase=f?.phase??0,swing=motion*Math.sin(phase)*(1+.6*run);
    const sway=motion*Math.cos(phase*2),breath=steady*Math.sin(time*1.52);
    const spring=reduced?0:(f?.landing??0),stepDip=steady*sway*(.004+run*.002);
    const shoulder=arm.origin(),yaw=f?.bodyYaw??camera.rotation.y;
    body.setFromAxisAngle(UP,yaw);
    inverse.copy(body).invert().multiply(camera.quaternion);
    const ratio=Math.sqrt(Math.tan(degToRad(camera.fov/2))/NORMAL_VIEW);
    const limit=camera.aspect*NORMAL_VIEW*Math.abs(cfg.hand.z)*.8*ratio;
    const x=Math.min(cfg.hand.x*ratio,limit)+steady*(lagX+swing*.005);
    const y=cfg.hand.y*ratio+steady*(lagY+.0016*breath)-stepDip-spring*.062;
    const z=cfg.hand.z/ratio+steady*swing*.013;
    aim.set(x,y,z).applyQuaternion(inverse);
    delta.set(0,0,-1).applyQuaternion(inverse);
    // A wide glance sweeps the light, but the arm still belongs to the
    // torso. Let the elbow tuck as we aim across the ribs or above the head.
    const lookRight=delta.x/Math.max(.15,Math.hypot(delta.x,delta.z));
    const stretch=Math.max(0,delta.y)+Math.max(0,-lookRight);
    aim.lerp(offset.set(.105,-.30,-.354),smoothstep(stretch,0,.83));
    aim.lerp(offset.set(.47,-.487,-.087),smoothstep(lookRight,.06,.7));
    aim.x=Math.max(aim.x,.276*smoothstep(-delta.y,.51,.98)*(1-smoothstep(-lookRight,0,.6)));
    aim.z=Math.min(aim.z,-.108);
    const roll=smoothstep(delta.y,0,.85)*1.08+smoothstep(-lookRight,0,.80)*(1.36*smoothstep(delta.y,-.35,.2)-.76);
    target.copy(inverse).multiply(turn.setFromEuler(angles.set(
      cfg.pitch+steady*(lagY*.75-breath*.006)-spring*.14,
      cfg.yaw-steady*(lagX*.9+swing*.006),cfg.roll+roll+steady*(swing*.023+lagX*1.3))));
    // Lower an owned lamp beside the thigh, with its weight following the
    // other shoulder's footfall. Raising it rolls the whole grip into the beam.
    const stride=steady*cfg.swing*motion*(1+.6*run)*Math.cos(phase)*(f?.along??1);
    pendulum=same&&!reduced ? THREE.MathUtils.damp(pendulum,stride,16,dt) : stride;
    position.set(.135,-.557+stepDip,-.211).applyAxisAngle(AXIS_X,pendulum).add(shoulder).lerp(aim,raised);
    position.z-=.072*Math.sin(raised*Math.PI);
    // Interpolate grip and aim separately to avoid switching between the two
    // shortest paths through 180 degrees as the player raises the light.
    wrist.setFromEuler(angles.set(.46+pendulum*.59,-.14,.2)).slerp(attachment,raised)
      .premultiply(turn.identity().slerp(target,raised));
    mount.copy(wrist).multiply(cfg.mount);
    glove.grip('torch',f?.slot??0,reduced?0:press);
    arm.solve(cfg,position,wrist,mount,raised);
    actor.position.copy(position).applyQuaternion(body).add(camera.position);
    actor.quaternion.copy(body).multiply(mount);
    model.quaternion.copy(actor.quaternion);
    model.position.copy(actor.position).sub(offset.copy(cfg.anchor).applyQuaternion(model.quaternion));
  }
  return {update,dispose:glove.dispose};
}
