import * as THREE from 'three';
import { CAPTURE } from '../../sim/player/capture';
import type { CaptureContacts } from '../creature/attack-pose';
import type { createCollisionWorld } from '../../sim/world/collision';
import { hikerModel } from './hiker-model';
import { poseCapturedArm } from './captured-arm';
import { recordLanding } from './hiker-pose';
import { createHikerShadows } from './hiker-shadows';
import { createHikerFall, HOOD_PIVOT, HOOD_OFFSET } from './hiker-fall';

type Actor = ReturnType<typeof hikerModel>;
type VictimPose = { x:number; y:number; z:number; yaw:number; crouch?:boolean; bike?:boolean };
type Contacts = Pick<CaptureContacts,'neck'|'up'|'forward'|'velocity'>;
type Floor = (x:number,z:number,y:number)=>number;
type World = Pick<ReturnType<typeof createCollisionWorld>, 'nearby'>;
const { clamp, lerp, smoothstep }=THREE.MathUtils;

/** The close-up and the other players' view use the same hiker, jacket and rig.
 * The hands of the Listener attach at the shoulders, the torso hanging from
 * their midpoint. Once released no part follows the creature or the camera. */
export function createCaughtHiker(scene:THREE.Scene, support:Floor, world:World, hands?:Parameters<typeof hikerModel>[1]) {
  const x = new THREE.Vector3(), z = new THREE.Vector3(), basis = new THREE.Matrix4();
  const rest = new THREE.Vector3(), initial = new THREE.Quaternion(), frame = new THREE.Quaternion();
  const ankle = new THREE.Vector3(), tread = new THREE.Vector3(), bone = new THREE.Quaternion();
  let shadows:ReturnType<typeof createHikerShadows>|undefined;
  const body = {
    head:new THREE.Vector3(), neck:new THREE.Vector3(), chest:new THREE.Vector3(), shoulder:new THREE.Vector3(),
    left:new THREE.Vector3(), right:new THREE.Vector3(), hip:new THREE.Vector3(),
    orientation:new THREE.Quaternion(), headOrientation:new THREE.Quaternion(),
    released:false, landed:false, settled:false, impact:0,
  };
  let rig:Actor | undefined, fall:ReturnType<typeof createHikerFall> | undefined;
  let index=-1, side=1, active=false, crouch=0, bike=0;

  function prepare(slot:number) {
    if (rig && slot===index) return;
    rig?.dispose();
    index=slot;
    rig=hikerModel(index,hands);
    rig.root.name='Caught hiker';
    rig.root.visible=rig.light.visible=false;
    scene.add(rig.root);
    shadows??=createHikerShadows(scene,support);
    fall=createHikerFall(rig,support,world);
  }

  function showBody(full:boolean) {
    if (!rig) return;
    rig.head.visible=full;
    // Keep the sleeves and the physical hands visible from the chest camera.
    // Hiding the whole jacket in the scene graph would hide both arms too.
    if(full)rig.torso.layers.enable(0);
    else rig.torso.layers.disable(0);
  }

  function begin(slot:number, pose:VictimPose, firstPerson:boolean, direction=1) {
    prepare(slot);
    active=true;
    side=direction<0?-1:1;
    crouch=pose.crouch?1:0; bike=pose.bike?1:0;
    body.released=body.landed=body.settled=false; body.impact=0;
    initial.setFromEuler(new THREE.Euler(-.035-.30*crouch-.355*bike,pose.yaw,0,'YXZ'));
    const hipOffset=.075*crouch+.335*bike;
    rest.set(pose.x+Math.sin(pose.yaw)*hipOffset,pose.y+.904-.416*crouch+.131*bike,pose.z+Math.cos(pose.yaw)*hipOffset);
    rig!.root.visible=true;
    showBody(!firstPerson);
  }

  // The target may be crouched or standing on a bank, and the cast winds
  // down toward the ground. Fold the knee to clear both heel and toe while
  // the shoulders remain exactly where the Listener has hold of them.
  function tuck(root:THREE.Object3D,leg:THREE.Mesh,calf:THREE.Mesh,foot:THREE.Mesh) {
    for(let i=0;i<3;i++){
      bone.copy(root.quaternion);
      ankle.copy(leg.position).applyQuaternion(bone).add(root.position);
      ankle.add(tread.copy(calf.position).applyQuaternion(bone.multiply(leg.quaternion)));
      ankle.add(tread.copy(foot.position).applyQuaternion(bone.multiply(calf.quaternion)));
      bone.multiply(foot.quaternion);
      let rise=0;
      for(const depth of [-.189,.079]) {
        tread.set(0,-.106,depth).applyQuaternion(bone).add(ankle);
        rise=Math.max(rise,support(tread.x,tread.z,tread.y)-tread.y);
      }
      if(rise<.001)break;
      const angle=-calf.rotation.x*.5;
      const curl=Math.acos(clamp(Math.cos(angle)-rise/.78,Math.cos(1.11),1))-angle;
      if(curl<=.001)break;
      leg.rotation.x+=curl;calf.rotation.x-=2*curl;foot.rotation.x+=curl;
    }
  }

  function caught(actor:Actor,t:number,a:Contacts) {
    const {root,head}=actor;
    const grab=smoothstep(t,0,CAPTURE.clutch), lift=smoothstep(t,CAPTURE.clutch,CAPTURE.hoist);
    const bite=smoothstep(t,CAPTURE.lunge,CAPTURE.bite), limp=smoothstep(t,CAPTURE.bite,CAPTURE.cast);
    const swing=smoothstep(t,CAPTURE.cast,CAPTURE.release);
    x.crossVectors(a.up,a.forward).normalize();z.crossVectors(x,a.up).normalize();
    frame.setFromRotationMatrix(basis.makeBasis(x,a.up,z));
    root.quaternion.copy(initial).slerp(frame,grab);
    root.position.copy(a.neck).addScaledVector(a.up,-HOOD_PIVOT.y).lerp(rest,1-grab);
    // Keep the hood seated at the collar as the hiker twists away and then goes slack.
    head.rotation.set(.19*lift+.23*bite-.86*limp+.21*swing,side*(.29*grab+.21*bite-.28*limp),
      side*(.16*lift+.32*bite-.14*limp),'YXZ');
    head.position.copy(HOOD_OFFSET).applyQuaternion(head.quaternion).add(HOOD_PIVOT);
    for(const {s,arm,elbow,wrist,leg,calf,foot} of actor.sides){
      const near=s===side;
      // Brace against a claw with a bent elbow. The hands drop one after
      // the other before the swing, carrying that motion into free flight.
      const {brace,kick,flinch}=poseCapturedArm(arm.rotation,t,s,side,bike);
      elbow.rotation.set(.39+1.36*brace+.14*kick+.23*flinch+(near?.48:.12)*swing,0,0);
      wrist.rotation.set(.12*brace-.23*limp,-s*(.15+.3*brace),s*(.15*brace-.17*limp));
      const bend=lerp(.24+1.76*crouch+1.23*bike,.25,grab)+.75*lift+.48*kick+.23*flinch-.46*limp+(near?.19:-.07)*swing;
      const hip=lerp(.24+1.24*crouch+1.11*bike,.13,grab)+.38*lift-.15*limp+.32*kick+.20*flinch+(near?.51:.16)*swing;
      leg.rotation.set(hip,-s*.06,s*(.064+.105*lift+.038*kick),'ZYX');
      calf.rotation.set(-bend,0,0);
      foot.rotation.set((bend-hip+.035)*(1-lift)-.27*lift+.12*kick,-s*.13,s*.04);
      tuck(root,leg,calf,foot);
    }
  }

  function sample(actor:Actor) {
    const {root,head}=actor, q=root.quaternion, p=root.position;
    body.hip.copy(p);body.orientation.copy(q);
    body.neck.copy(HOOD_PIVOT).applyQuaternion(q).add(p);
    body.head.copy(head.position).applyQuaternion(q).add(p);
    body.headOrientation.copy(q).multiply(head.quaternion);
    body.chest.set(0,.39,-.15).applyQuaternion(q).add(p);
    body.shoulder.set(0,.52,0).applyQuaternion(q).add(p);
    body.left.set(-.219,.52,0).applyQuaternion(q).add(p);
    body.right.set(.219,.52,0).applyQuaternion(q).add(p);
  }

  function update(seconds:number, contacts:Contacts) {
    if (!active||!rig||!fall) return body;
    if (!body.released) {
      caught(rig,Math.min(CAPTURE.release,seconds),contacts);
      if (seconds>=CAPTURE.release) {
        fall.release(contacts.velocity,side);
        body.released=true;
      }
    }
    if (body.released) {
      fall.advance(seconds-CAPTURE.release);
      body.landed=fall.landed;
      body.impact=fall.impact;
      body.settled=fall.settled;
    }
    sample(rig);
    shadows!.update(rig);
    return body;
  }
  function hide() {
    active=false;
    if (rig) rig.root.visible=false;
    shadows?.hide();
  }
  return {
    prepare, begin, update, hide,
    impacts(){return body.released?fall?.impacts:undefined;},
    record(){return rig&&body.released?recordLanding(rig):undefined;},
    detach(){showBody(true);},
    dispose(){hide();rig?.dispose();shadows?.dispose();rig=undefined;fall=undefined;shadows=undefined;},
  };
}

export type CaughtHiker = ReturnType<typeof createCaughtHiker>;
export type HikerBody = ReturnType<CaughtHiker['update']>;
