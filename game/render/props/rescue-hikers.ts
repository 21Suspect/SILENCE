import * as THREE from 'three';
import type { DownedPose } from '../../sim/player/downed-pose';
import type { createCollisionWorld } from '../../sim/world/collision';
import { createCarriedHiker, type CarryFrame } from './carried-hiker';
import { hikerModel } from './hiker-model';
import { createHikerFall, HOOD_OFFSET, HOOD_PIVOT } from './hiker-fall';
import { hikerJoints, recordLanding, restoreLanding } from './hiker-pose';
import { createHikerShadows } from './hiker-shadows';

export type { CarryFrame };
export type RescueHiker={ id:string; slot:number; pose:DownedPose; carrier?:CarryFrame };
type Floor=(x:number,z:number,y:number)=>number;
type World=Pick<ReturnType<typeof createCollisionWorld>,'nearby'>;
type Hands=Parameters<typeof hikerModel>[1];
const up=new THREE.Vector3(0,1,0);

function rescueActor(scene:THREE.Scene,support:Floor,world:World,hands:Hands,slot:number) {
  const rig=hikerModel(slot,hands), {root,head}=rig, bones=hikerJoints(rig);
  const shadows=createHikerShadows(scene,support),carry=createCarriedHiker(rig);
  const start=bones.map(()=>new THREE.Quaternion()),end=bones.map(()=>new THREE.Quaternion());
  const from=new THREE.Vector3(),to=new THREE.Vector3(),zero=new THREE.Vector3();
  const centre=new THREE.Vector3(),right=new THREE.Vector3(),arc=new THREE.Vector3();
  const approach=new THREE.Vector3(),axis=new THREE.Vector3(),sweep=new THREE.Quaternion();
  let across=1;
  let elapsed=0,started=false,carried=false,landing:DownedPose|undefined;
  let patient: (DownedPose & { jacket:THREE.Mesh }) | undefined;
  let local=false;
  root.name='Downed hiker '+(slot+1);rig.light.visible=false;
  scene.add(root);

  function rest(pose:DownedPose) {
    if(pose.joints)restoreLanding(rig,pose);
    else {
      // Lower them onto one side with a bent knee and a free airway. Use
      // gravity once to fit the resting pose to uneven ground or a deck.
      const {x,y,z}=pose;
      const dx=(support(x+.37,z,y)-support(x-.37,z,y))/.74;
      const dz=(support(x,z+.37,y)-support(x,z-.37,y))/.74;
      const normal=new THREE.Vector3(Math.abs(dx)<.85?-dx:0,1,Math.abs(dz)<.85?-dz:0).normalize();
      root.position.set(x,y+.30/normal.y,z);
      root.rotation.set(0,pose.yaw??0,-1.42,'YXZ');
      root.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(up,normal));
      head.rotation.set(-.03,.22,-.41,'XYZ');
      for(const {s,arm,elbow,wrist,leg,calf,foot} of rig.sides) {
        const lower=s>0;
        arm.rotation.set(lower?1.66:.64,0,s*.14,'ZYX');
        elbow.rotation.set(lower?.76:1.04,0,0);
        wrist.rotation.set(.08,0,s*.12);
        leg.rotation.set(lower?.26:1.08,-s*.05,s*.07,'ZYX');
        calf.rotation.set(lower?-.48:-1.26,0,0);
        foot.rotation.set(-.19,-s*.08,0);
      }
      const fall=createHikerFall(rig,support,world);
      fall.release(zero,1,false);
      fall.advance(.55);
    }
    to.copy(root.position);
    bones.forEach((b,i)=>end[i].copy(b.quaternion));
    landing=pose;
    // Keep the triangle contact target local to the renderer. The room
    // only needs the original landing or the location of the set-down.
    patient={...recordLanding(rig),jacket:rig.torso};
  }

  return {
    slot,
    patient(){return !carried&&elapsed>=1?patient:undefined;},
    update(dt:number,{pose,carrier}:RescueHiker){
      if(carrier){
        centre.set(carrier.x,carrier.y,carrier.z);
        right.set(Math.cos(carrier.yaw),0,-Math.sin(carrier.yaw));
        local=!!carrier.local;
      }
      const changed=carried!==!!carrier;
      const moved=!landing||landing.x!==pose.x||landing.y!==pose.y||landing.z!==pose.z
        ||landing.yaw!==pose.yaw||!!landing.joints!==!!pose.joints;
      if(!changed&&!carried&&!moved&&elapsed>=1)return;
      if(changed) {
        from.copy(root.position);
        // The helper lifts past their outer shoulder. A direct interpolation
        // from the ground to the back would pass right through the carrier.
        const low=carrier?from:pose;
        const offset=(low.x-centre.x)*right.x+(low.z-centre.z)*right.z;
        across=offset<-.015?-1:1;
        arc.copy(right).multiplyScalar(across*Math.max(.16,.52-Math.abs(offset)*.45));
        const depth=(centre.x-low.x)*(-right.z)+(centre.z-low.z)*right.x;
        approach.set(-right.z,0,right.x).multiplyScalar(Math.max(0,depth-.47)*.57);
        bones.forEach((b,i)=>start[i].copy(b.quaternion));
        elapsed=started?0:1;
        carried=!!carrier;carry.reset();
      }
      if(!started){elapsed=1;started=true;}
      if(carrier)carry.pose(dt,carrier);
      else if(changed||moved)rest(pose);
      else {
        root.position.copy(to);
        bones.forEach((b,i)=>b.quaternion.copy(end[i]));
      }
      if(elapsed<1) {
        elapsed=Math.min(1,elapsed+dt/(carrier?.53:.68));
        const f=1-THREE.MathUtils.smoothstep(elapsed,0,1);
        const lift=Math.sin(f*Math.PI);
        root.position.lerp(from,f).addScaledVector(arc,lift);
        root.position.y+=.31*lift;
        bones.forEach((b,i)=>b.quaternion.slerp(start[i],f));
        const phase=carrier?elapsed:1-elapsed, ease=THREE.MathUtils.smoothstep;
        root.position.addScaledVector(approach,ease(phase,0,.27)*(1-ease(phase,.27,.68)));
        // The far sleeve must pass over the helper's hood as they duck.
        const high=ease(phase,.5,.75)*(1-ease(phase,.82,1));
        root.position.y+=.05*high;
        axis.copy(right).applyQuaternion(sweep.copy(root.quaternion).invert());
        rig.sides[across>0?0:1].arm.quaternion.premultiply(sweep.setFromAxisAngle(axis,high*1.1));
      }
      head.position.copy(HOOD_OFFSET).applyQuaternion(head.quaternion).add(HOOD_PIVOT);
      if(!carrier&&elapsed>=1)local=false;
      const onShoulders=local&&(carrier?elapsed>.7:elapsed<.3);
      head.visible=!onShoulders;
      if(onShoulders)rig.torso.layers.disable(0);
      else rig.torso.layers.enable(0);
      if(carrier&&elapsed>=1)shadows.hide();
      else shadows.update(rig);
    },
    dispose(){rig.dispose();shadows.dispose();},
  };
}

/** The host sends a landing once. Guests arriving later draw the same pose
 * without replaying the catch or inheriting a stale participant's jacket. */
export function createRescueHikers(scene:THREE.Scene,support:Floor,world:World,hands?:Hands) {
  const actors=new Map<string,ReturnType<typeof rescueActor>>();
  return {
    patient(id:string){return actors.get(id)?.patient();},
    update(dt:number,people:readonly RescueHiker[]) {
      for(const [id,actor] of actors) {
        if(people.some(person=>person.id===id&&person.slot===actor.slot))continue;
        actor.dispose();actors.delete(id);
      }
      for(const person of people) {
        let actor=actors.get(person.id);
        if(!actor) {
          actor=rescueActor(scene,support,world,hands,person.slot);
          actors.set(person.id,actor);
        }
        actor.update(dt,person);
      }
    },
    dispose(){for(const actor of actors.values())actor.dispose();actors.clear();},
  };
}
