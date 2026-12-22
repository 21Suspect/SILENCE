import * as THREE from 'three';
import assets from '../../data/world-assets.json';
import type { Pose } from '../../sim/run/party';
import type { DownedPose } from '../../sim/player/downed-pose';
import type { ObjectiveState } from '../../sim/objectives/objectives';
import { createFootfalls } from '../../sim/noise/noise-scale';
import { bikeTape, hikerModel } from './hiker-model';
import { handLibrary } from './crew-hand';
import { positionRider } from './crew-arm';
import { buildHand } from './hand-model';
import { createAidingHiker } from './aiding-hiker';
import { createCrewShadows, type CrewShadows } from './crew-shadows';
import { PARKED_LEAN, PARKED_STEER, type BicycleView } from './bicycle';
import { SOFT_DECAY, TORCH_CANDELA, TORCH_NEAR } from './flashlight';
import { LIGHT_TUNING } from '../../core/light-tuning';
import { litInEveryPass } from '../world/pass-lights';

const angle = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const { clamp, damp, smoothstep } = THREE.MathUtils;
const hinge = (opposite: number, a: number, b: number) => Math.acos(clamp((a*a + b*b - opposite*opposite)/(2*a*b), -1, 1));
const column = new THREE.Vector3().fromArray(assets.bicycle.hooks.steer_bottom);
const steeringAxis = new THREE.Vector3().fromArray(assets.bicycle.hooks.steer_top).sub(column).normalize();
const grips = [assets.bicycle_fork.hooks.grip_right,assets.bicycle_fork.hooks.grip_left];
const untape = (band?: ReturnType<typeof bikeTape>) => {
  if (!band) return;
  band.removeFromParent();band.geometry.dispose();band.material.dispose();
};
// In salvage-launch's local frame. Both middle seats clear the oar rails.
// The third hiker sits higher on the lifering atop the forward bench.
const benches = [
  {x:.408,y:.366,z:-.335,yaw:2.79},
  {x:-.159,y:.366,z:-.35,yaw:.14},
  {x:.157,y:.462,z:-1.24,yaw:.16},
];

// Hips shift back under the extra weight. The narrow, out-of-phase roll
// keeps both jackets, the passenger's arms and the supporting palms together.
function shoulderCarry(torso:THREE.Object3D,stride:number,phase:number,load:number,local=false) {
  const settle=smoothstep(load,0,1),sway=settle*stride*Math.sin(phase);
  const dip=local?0:smoothstep(load,0,.26)-smoothstep(load,.26,.7);
  torso.position.set(.018*sway,(local?.91:.904-.034*settle)-.32*dip-.026*stride-.014*stride*Math.cos(2*phase),
    local?.19:.065*settle+.105*dip);
  torso.rotation.set(-.035-.435*settle-.55*dip-.018*stride*Math.sin(2*phase),.035*sway,-.033*sway,'YXZ');
  return dip;
}

function localShoulders() {
  // Only the passenger's arms are drawn in first person. Keep their limp
  // gloves in the lower peripheral view as the carrier looks down.
  const torso=new THREE.Object3D(),root=new THREE.Object3D(),steps=createFootfalls();
  root.add(torso);
  let first=true;
  return {torso,update(p:Pose,dt:number){
    const speed=first||dt<=0?0:Math.min(1.65,Math.hypot(p.x-root.position.x,p.z-root.position.z)/dt);
    first=false;
    root.position.copy(p);root.rotation.y=p.yaw;
    steps.advance(dt,speed,false);
    shoulderCarry(torso,smoothstep(speed,.03,1.55),steps.phase,1,true);
    root.updateMatrixWorld(true);
  }};
}

// Keep physical poses exact for the Listener. A rendered hiker travels between successive
// samples over one packet interval. Easing each 80 ms jump independently makes a steady walk
// alternate between sprinting and standing still. Never extrapolate through the next wall.
function presentation(root: THREE.Group) {
  const end = new THREE.Vector3();
  let interval = .08, left = 0, age = 0, started = false, vx = 0, vz = 0;
  return (pose: Pose, dt: number) => {
    age += dt;
    if (!started || end.distanceToSquared(pose) > 25) {
      started = true; age = left = vx = vz = 0;
      root.position.copy(pose); end.copy(pose);
      root.rotation.y = pose.riding?.heading ?? pose.yaw;
    }
    if (pose.x !== end.x || pose.y !== end.y || pose.z !== end.z) {
      if (age > .025 && age < .24) interval = clamp(interval * .76 + age * .24, .056, .135);
      end.copy(pose); age = 0; left = interval;
    }
    const beforeX = root.position.x, beforeZ = root.position.z;
    if (left > 0) root.position.lerp(end, Math.min(1, dt / left));
    left = Math.max(0, left - dt);
    if (dt > 0) {
      vx = damp(vx, (root.position.x - beforeX) / dt, 15, dt);
      vz = damp(vz, (root.position.z - beforeZ) / dt, 15, dt);
    }
    return { vx, vz, speed: Math.hypot(vx, vz) };
  };
}

function hiker(index: number, scene: THREE.Scene, hands:ReturnType<typeof handLibrary>, bicycle?: BicycleView, shadows?:CrewShadows, ground?:(x:number,z:number,y:number)=>number) {
  const rig = hikerModel(index,hands), {root,torso,head,light,sides} = rig;
  const move = presentation(root), steps = createFootfalls();
  let aid:ReturnType<typeof createAidingHiker>|undefined;
  const parking = new THREE.Group();parking.rotation.order='YXZ';parking.name='Parked bicycle '+(index+1);
  let band: ReturnType<typeof bikeTape> | undefined;
  let crouch = 0, breathing = 0, wheel = 0, crank = 0, steer = 0, support = 0;
  let started=false,sway=0,lag=0,raised=0;
  const sweep = new THREE.Quaternion(), target = new THREE.Vector3();
  let fork: THREE.Object3D | undefined;
  let cycle: THREE.Group | undefined, axle: THREE.Object3D[] = [], pedals: THREE.Object3D | undefined;
  let itemId: string | undefined, original: THREE.Object3D | undefined, held: THREE.Object3D | undefined;
  let ties: THREE.Mesh | undefined, torch:THREE.Group|undefined, lens:THREE.MeshStandardMaterial|undefined;
  const cargo = new THREE.Group(), bounds = new THREE.Box3();
  function equip(){
    const source=scene.getObjectByName('Small Plastic Torch');
    if(!source)return;
    torch=new THREE.Group();torch.name='Hiker torch';
    const shell=source.clone(true);shell.name='Torch shell';torch.add(shell);
    // Keep the scanner's materials shared. Only the emissive lens belongs
    // to this participant so their switch never changes the local lamp.
    shell.traverse(o=>{
      if(!(o instanceof THREE.Mesh))return;
      o.castShadow=false;
      if(o.material instanceof THREE.MeshStandardMaterial && o.material.name==='small_plastic_torch_glass'){
        lens=o.material.clone();lens.emissiveIntensity=2; lens.opacity=.78;o.material=lens;
      }
    });
  }
  function sit(parent:THREE.Group, seat:number, seconds:number) {
    support=0;
    if (root.parent!==parent) parent.add(root);
    rig.opacity(1);rig.pack(true);light.visible=false;
    if(cycle)cycle.visible=false;
    if(held)held.visible=false;
    if(torch)torch.visible=false;
    if(ties)ties.visible=false;
    const at=benches[seat], hip=at.y+.092;
    root.position.set(at.x,0,at.z);root.rotation.set(0,at.yaw,0);
    shadows?.seat(parent,at.x,at.y,at.z);
    const phase=seconds*2+seat*1.7;
    torso.position.set(0,hip,0);
    torso.rotation.set(-.158-.041*seat+.014*Math.sin(phase),0,0,'YXZ');
    // The aft-facing hiker checks on the camera wearer before looking away.
    const glance = smoothstep(seconds,.42,1.58)-smoothstep(seconds,2.4,3.8);
    head.rotation.set(-.14-torso.rotation.x+.028*Math.sin(phase),seat===0?-.92+glance:.38*Math.cos(phase*.42),.043*Math.sin(phase));
    for (const {s,leg,calf,foot,hold} of sides) {
      const ahead=.345+s*.033, across=s*.032, drop=hip-.2025;
      const down=Math.hypot(drop,across),length=Math.hypot(down,ahead);
      leg.position.set(s*.1,hip,0);
      leg.rotation.set(Math.atan2(ahead,down)+hinge(.411,.412,length),0,Math.atan2(across,drop),'ZXY');
      calf.rotation.x=hinge(length,.411,.412)-Math.PI;
      foot.quaternion.copy(leg.quaternion).multiply(calf.quaternion).invert();
      foot.rotateY(-s*.072);
      // Brace a palm on each knee. Both boots stay on the sole as the hull rolls.
      hold.rest(hip-.412*Math.cos(leg.rotation.x));
    }
  }
  function showGear(id: string | undefined, loaded: boolean) {
    // All clients already loaded the same meshes for these pickups. Borrow the current
    // visual (which can replace a temporary mesh while loading), never its transform.
    if (itemId !== id) {
      itemId = id; original = id ? scene.getObjectByName('Pickup ' + id) : undefined;
      held?.removeFromParent(); held = undefined;
    }
    const mesh = original?.children[0];
    if (!mesh) return;
    if (!held || held.userData.sourceId !== mesh.id) {
      held?.removeFromParent(); held = mesh.clone(true); held.userData.sourceId = mesh.id;
      held.traverse(o => { o.castShadow = false; });
      bounds.setFromObject(held);
      if (bounds.isEmpty()) { held=undefined; return; }
    }
    if (loaded) {
      if (held.parent !== cargo) cargo.add(held);
      // The pack leans over the front half of the 55 cm rack when pedalling.
      cargo.position.set(0,.8,.744);
      held.rotation.set(0,Math.PI,0);
      held.position.set((bounds.min.x+bounds.max.x)/2,-bounds.min.y,(bounds.min.z+bounds.max.z)/2);
    }
  }

  const aim = new THREE.Vector3();
  function shine(beam: THREE.SpotLight, p: Pose, dt: number, eye: THREE.Vector3) {
    const gap = root.position.distanceTo(eye);
    if (!p.torch || gap >= 65) { aim.setScalar(0); return; }
    // Follow the displayed wrist or hood, but aim where the other player's camera points.
    // Interpolate the unit vector so crossing the yaw seam never sweeps a full circle.
    if (torch?.visible) torch.localToWorld(beam.position.set(0,0,-.125));
    else light.getWorldPosition(beam.position);
    const horizontal = Math.cos(p.pitch);
    target.set(-Math.sin(p.yaw)*horizontal, Math.sin(p.pitch), -Math.cos(p.yaw)*horizontal);
    if (aim.dot(target) <= 0) aim.copy(target);
    else aim.lerp(target,1-Math.exp(-dt*22)).normalize();
    beam.target.position.copy(root.position);
    beam.target.position.y += p.bike ? 1.65 : 1.69-.64*crouch;
    beam.target.position.addScaledVector(aim,16);
    beam.intensity = TORCH_CANDELA*LIGHT_TUNING.torch*(1-smoothstep(gap,47,65));
    beam.distance = 45*LIGHT_TUNING.torchReach;
    beam.angle = Math.min(1.5,.32*LIGHT_TUNING.torchCone);
  }
  return { root, torso, sit, shine, update(p: Pose, dt: number, eye: THREE.Vector3, id: string, state?: ObjectiveState, hidden=false, helping=false, patient?:DownedPose) {
    aid?.reset();
    const {vx,vz,speed} = move(p,dt), k = 1 - Math.exp(-dt * 16);
    const gap = Math.hypot(eye.x - root.position.x, eye.z - root.position.z);
    const opacity = hidden ? 0 : (Math.abs(eye.y - root.position.y) > 2.15 ? 1 : smoothstep(gap,.27,.68)) * (1-smoothstep(gap,110,155));
    rig.opacity(opacity);
    const riding = p.riding, parked = !p.bike ? p.parked : undefined;
    root.rotation.y += angle(root.rotation.y,riding?.heading ?? p.yaw) * k;
    root.rotation.x += (-(riding?.slope ?? 0) - root.rotation.x) * k;
    root.rotation.z += ((riding?.lean ?? 0) - root.rotation.z) * k;
    if ((p.bike || parked) && !cycle && bicycle?.loaded) {
      cycle = bicycle.root.clone(true); cycle.position.set(0,0,0); cycle.rotation.set(0,Math.PI,0);
      cycle.getObjectByName('Hiker tape')?.removeFromParent();
      fork = cycle.getObjectByName('Bicycle fork'); fork?.quaternion.identity();
      band = bikeTape(index); (fork??cycle).add(band);
      axle = ['Bicycle front wheel','Bicycle rear wheel'].map(name=>cycle!.getObjectByName(name)!);
      pedals = cycle.getObjectByName('Bicycle crank');
      cycle.traverse(o=>{o.castShadow=false;});
    }
    // A parked frame stays in the scene even if the hiker sharing it has walked
    // out of sight. Its GLB meshes still belong to the local bike's asset loader.
    const carrier = parked ? parking : root;
    if (cycle) {
      if (cycle.parent !== carrier) carrier.add(cycle);
      if (parked) {
        if (!parking.parent) scene.add(parking);
        parking.position.copy(parked);
        parking.rotation.set(-parked.slope,parked.yaw-Math.PI,PARKED_LEAN);
        steer = PARKED_STEER;
        fork?.quaternion.setFromAxisAngle(steeringAxis,steer);
      }
      cycle.visible = parked ? parking.position.distanceToSquared(eye) < 155*155 : p.bike && gap > .45;
    }
    if (riding) {
      wheel += angle(wheel,riding.wheel) * k; crank += angle(crank,riding.crank) * k;
      for (const a of axle) a.rotation.x = wheel;
      if (pedals) pedals.rotation.x = crank;
    }
    if (p.bike) {
      steer += ((riding?.steer ?? 0)-steer)*k;
      sweep.setFromAxisAngle(steeringAxis,steer);
      fork?.quaternion.copy(sweep);
    }
    if (!p.bike) steps.advance(dt,speed,p.crouch);
    crouch = damp(crouch,!p.bike && p.crouch ? 1 : 0,10,dt);
    breathing += dt * 2.1;
    const stride = p.bike ? 0 : smoothstep(speed,.03,p.crouch?.79:1.55);
    const run = p.bike ? 0 : smoothstep(speed,1.8,5.6);
    const yaw = root.rotation.y, dir = Math.max(.001,speed);
    const advance = -(Math.sin(yaw) * vx + Math.cos(yaw) * vz) / dir, side = (Math.cos(yaw) * vx - Math.sin(yaw) * vz) / dir;
    const bob = -Math.cos(2*steps.phase)*.017*stride;
    // A late join sees the same steady posture as the person already walking.
    // On pickup and set-down bend the knees with the passenger's lift arc.
    support=started&&!p.bike&&!hidden ? clamp(support+(helping?dt/.53:-dt/.68),0,1) : Number(helping);
    started=true;
    helping=support>0;
    rig.pack(!helping);
    const dip=helping?shoulderCarry(torso,stride,steps.phase,support):0;
    const hipY = helping ? torso.position.y : p.bike ? 1.035 : .904-.416*crouch-.05*stride-.054*run+bob;
    const hipZ = helping ? torso.position.z : p.bike ? .335 : .075*crouch;
    if(p.bike&&!helping){
      positionRider(torso,hipY,hipZ,steer);
    }else if(!helping){
      torso.position.set(0,hipY+.003*Math.sin(breathing),hipZ);
      torso.rotation.set(-.035-.3*crouch-.19*run,0,0,'YXZ');
    }
    head.rotation.x = p.pitch*.78-torso.rotation.x;
    head.rotation.y = clamp(angle(root.rotation.y+torso.rotation.y,p.yaw),-1.2,1.2);
    const handheld=!helping&&!p.bike&&(p.torch||p.torchOwned===true);
    if(handheld&&!torch)equip();
    if(torch)torch.visible=handheld&&opacity>.6;
    if(lens)lens.emissiveIntensity=p.torch?2:0;
    // Both hands are needed on the swept bars or under the passenger's knees.
    // The light follows the hood instead, just as in the rider's own camera.
    light.visible=p.torch&&(!handheld||!torch);
    raised=handheld?clamp(raised+dt*(p.torch?5:-4),0,1):0;
    const carrying = helping?undefined:state?.carrying[id], kind=carrying?state?.items[carrying]?.kind:undefined, heavy = kind==='jerry';
    const loaded=heavy && (p.bike || !!parked?.loaded);
    if(carrying&&!p.bike&&!loaded){
      const kick=stride*Math.cos(steps.phase)*advance*(1+.72*run);
      sway=damp(sway,kick,heavy?10:16,dt);
      lag=damp(lag,sway,heavy?7:11,dt);
    }else sway=lag=0;
    if (loaded && cargo.parent!==carrier) carrier.add(cargo);
    showGear(carrying,loaded);
    if (held) held.visible = loaded && parked ? !!cycle?.visible : opacity>.6 && (!p.bike || heavy);
    if (loaded && held?.visible && cycle?.visible) {
      ties ??= rig.attachStraps();
      if (ties.parent!==carrier) carrier.add(ties);
      ties.position.set(0,.8,cargo.position.z);ties.visible=true;
    } else if (ties) ties.visible=false;
    for (const {s,leg,calf,foot,hold} of sides) {
      const phase = steps.phase+(s>0?Math.PI:0);
      const swing = stride*Math.cos(phase), lift = Math.max(0,-Math.sin(phase))*stride;
      const length = (helping?.237:.306+.076*run-.119*crouch)*swing;
      // The bike is authored facing +Z. Turning it to the hiker's -Z reverses the crank
      // sides. Place the ball of the foot on the pedal and solve the two leg segments.
      const rise = p.bike ? .418+s*.17*Math.cos(crank) : .105+lift*(.089+.13*run);
      const ahead = p.bike ? hipZ-.17+s*.17*Math.sin(crank) : length*advance+hipZ-.045*s*crouch;
      const across = p.bike ? s*.045 : .022*s*(1+crouch)+length*side;
      const down = Math.hypot(hipY-rise,across), lengthToAnkle = Math.max(.01,Math.hypot(down,ahead));
      leg.position.set(s*.1,hipY,hipZ);
      leg.rotation.z = Math.atan2(across,hipY-rise);
      leg.rotation.x = Math.atan2(ahead,down)+hinge(.411,.412,lengthToAnkle);
      calf.rotation.x = hinge(lengthToAnkle,.411,.412)-Math.PI;
      foot.quaternion.copy(leg.quaternion).multiply(calf.quaternion).invert();
      if (!p.bike) {foot.rotateY(-s*.076);foot.rotateX(-lift*(.24+.32*run));}
      if(helping)hold.support(smoothstep(support,.18,1),dip);
      else if (p.bike) {
        // The grips sweep back and sideways about a raked column. Solve in the
        // shoulder's frame so both gloves stay on the bar even at full lock.
        target.fromArray(grips[s<0?0:1]).sub(column).applyQuaternion(sweep).add(column);
        target.set(-target.x,target.y,-target.z);
        hold.ride(target,sweep,steer);
      } else if(s>0&&handheld&&torch)hold.torch(torch,p.pitch,angle(root.rotation.y,p.yaw),smoothstep(raised,0,1),crouch,swing*advance);
      else if (s<0 && held && !loaded && kind && kind!=='backpack')hold.carry(kind,held,crouch,sway,lag);
      else hold.free(-.184-.395*swing*advance+.28*crouch-torso.rotation.x,(.1+.038*crouch)*s,.406+.43*run+.5*crouch);
    }
    if(patient)aid??=createAidingHiker(rig,ground);
    const cancel=hidden||p.bike||helping;
    if(aid?.update(dt,cancel?undefined:patient,cancel)){
      if(held&&!loaded)held.visible=false;
      if(torch)torch.visible=false;
      light.visible=p.torch;
    }
    if(!p.bike&&!hidden)shadows?.feet(root,sides);
    if(cycle?.visible)shadows?.wheels(cycle);
  }, dispose(){ untape(band);lens?.dispose();parking.removeFromParent();rig.dispose(); } };
}

export function createCrew(scene: THREE.Scene, bicycle?: BicycleView, launch?:THREE.Object3D, ground?:(x:number,z:number,y:number)=>number) {
  const actors = new Map<string, ReturnType<typeof hiker>>();
  // Reserve the three peer lights once in the lobby. Switching or losing a peer
  // only changes intensity, keeping the scene's shader variants stable during play.
  const beams: THREE.SpotLight[] = [];
  const hands=handLibrary(buildHand);
  const shadows=ground?createCrewShadows(scene,ground):undefined;
  let own: ReturnType<typeof bikeTape> | undefined, slot: number | undefined;
  const passengers=new THREE.Group();passengers.name='Returning crew';
  let seconds=0,hidden:string|undefined;
  let carriers:ReadonlySet<string>|undefined,fallen:ReadonlySet<string>|undefined,inside:ReadonlySet<string>|undefined;
  let patients:ReadonlyMap<string,DownedPose>|undefined;
  let local:ReturnType<typeof localShoulders>|undefined,localId:string|undefined,localPose:Pose|undefined;
  return {
    hands,
    carry(ids:ReadonlySet<string>){carriers=ids;},
    /** Hikers in a hide: inside it, not standing on it. */
    tucked(ids:ReadonlySet<string>){inside=ids;},
    down(ids:ReadonlySet<string>){fallen=ids;},
    aid(targets:ReadonlyMap<string,DownedPose>){patients=targets;},
    local(id:string,pose:Pose){
      localId=id;localPose=pose;
    },
    torso(id:string):THREE.Object3D|undefined{
      return id===localId ? local?.torso : actors.get(id)?.torso;
    },
    hide(id?:string){
      hidden=id;
      const actor=id&&actors.get(id);
      if(actor)actor.root.visible=false;
    },
    identify(index?:number){
      if (index!==undefined && !beams.length) for (let i=0;i<3;i++) {
        const beam=new THREE.SpotLight(0xfff0dc,0,45,.32,.88,SOFT_DECAY+TORCH_NEAR);
        beam.name='Crew flashlight';litInEveryPass(beam);
        scene.add(beam,beam.target);beams.push(beam);
      }
      if (!bicycle || index===slot) return;
      untape(own);slot=index;
      own=index===undefined?undefined:bikeTape(index);
      if (own) (bicycle.root.getObjectByName('Bicycle fork')??bicycle.root).add(own);
    },
    update(poses: ReadonlyMap<string, Pose>, ids: readonly string[], dt: number, eye: THREE.Vector3, state?: ObjectiveState) {
      for (const beam of beams) beam.intensity=0;
      let nextBeam=0;
      shadows?.begin(eye);
      if(state?.phase==='escaped'&&state.repairs.exit!=='boat'){
        // Everyone has boarded or entered the mine together. The departing
        // camera must not leave the same team standing by the exit.
        for(const actor of actors.values())actor.root.visible=false;
        shadows?.end();
        return;
      }
      if(localId&&localPose&&carriers?.has(localId)){
        local??=localShoulders();
        local.update(localPose,dt);
      }else local=undefined;
      if (launch && state?.phase==='escaped' && state.repairs.exit==='boat' &&
          (passengers.parent || (actors.size && eye.distanceToSquared(launch.position)<4))) {
        // The winners keep their seats through the fade, even if a friend starts
        // a new game. These are siblings so the boat never owns their geometry.
        if(!passengers.parent)scene.add(passengers);
        passengers.position.copy(launch.position);passengers.quaternion.copy(launch.quaternion);
        seconds+=dt;
        let seat=0;
        for(const actor of actors.values())if(seat<benches.length)actor.sit(passengers,seat++,seconds);
        shadows?.end();
        return;
      }
      if(passengers.parent){
        for(const actor of actors.values())scene.add(actor.root);
        passengers.removeFromParent();seconds=0;
      }
      for (const [id, actor] of actors) if (!poses.has(id)) { actor.dispose(); actors.delete(id); }
      for (const [id, pose] of poses) {
        let actor = actors.get(id);
        if (!actor) { actor = hiker(pose.slot ?? Math.max(0,ids.indexOf(id)),scene,hands,bicycle,shadows,ground); actors.set(id, actor); scene.add(actor.root); }
        const absent=id===hidden||fallen?.has(id)||inside?.has(id);
        actor.update(pose,dt,eye,id,state,absent,carriers?.has(id),patients?.get(id));
        if(!absent && nextBeam<beams.length)actor.shine(beams[nextBeam++],pose,dt,eye);
      }
      if(bicycle?.loaded)shadows?.wheels(bicycle.root);
      shadows?.end();
    },
    dispose() {
      for (const beam of beams) { scene.remove(beam,beam.target);beam.dispose(); }
      for (const a of actors.values()) a.dispose();
      actors.clear();local=undefined;localPose=undefined;passengers.removeFromParent();untape(own);shadows?.dispose();hands.dispose();
    },
  };
}
