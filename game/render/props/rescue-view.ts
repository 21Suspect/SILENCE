import * as THREE from 'three';
import { solidContact, type SolidCollider, type createCollisionWorld } from '../../sim/world/collision';
import type { RescueState } from '../../sim/run/rescue';
import type { DownedPose } from '../../sim/player/downed-pose';
import type { Pose } from '../../sim/run/party';
import { createRescueHikers, type RescueHiker } from './rescue-hikers';
import type { createCrew } from './crew';

type Support = (x:number,z:number,y:number) => number;

/** Clip a third-person boom against the forest and the moving Listener.
 * The skull needs its own clearance. It is not a walkable solid and the
 * collision world intentionally releases the legs during a grab. */
export function createRescueCamera(){
  const ray=new THREE.Vector3(),probe=new THREE.Vector3(),candidate=new THREE.Vector3();
  const desired=new THREE.Vector3(),best=new THREE.Vector3();
  function sweep(out:THREE.Vector3,aim:THREE.Vector3,solids:SolidCollider[],skull?:THREE.Vector3){
    ray.subVectors(out,aim);
    const distance=ray.length();
    ray.multiplyScalar(1/(distance||1));
    for(let d=.21;d<distance+.072;d+=.072){
      probe.copy(aim).addScaledVector(ray,Math.min(distance,d));
      const {x,y,z}=probe;
      let blocked=!!skull&&probe.distanceToSquared(skull)<.55**2;
      if(!blocked)for(const c of solids){
        if(y<c.minY-.09||y>c.maxY+.09)continue;
        if(solidContact(c,x,z,.115).depth<=0)continue;
        if(c.kind==='capsule'&&c.heightAt){
          const cy=c.heightAt(x,z);
          if(cy!==undefined && Math.abs(y-cy)>c.radius+.115)continue;
        }
        blocked=true;break;
      }
      if(blocked){
        const stop=Math.max(.12,d-.105);
        out.copy(aim).addScaledVector(ray,stop);
        return stop;
      }
    }
    return distance;
  }
  function place(eye:THREE.Vector3,aim:THREE.Vector3,yaw:number,pitch:number,length:number,base:number,
    world:Pick<ReturnType<typeof createCollisionWorld>,'nearby'>,support:Support,skull:THREE.Vector3|undefined,
    follow:number) {
    // One broad-phase query even when a corner forces the view over a
    // shoulder. Leave room behind the pack so the lens never sits inside it.
    const solids=world.nearby(aim.x,aim.z,length+.35);
    let score=-Infinity;
    for(const angle of [0,.62,-.62,1.3,-1.3,2,-2,Math.PI]){
      const horizontal=length*Math.cos(pitch);
      desired.set(aim.x+horizontal*Math.sin(yaw+angle),aim.y-length*Math.sin(pitch),aim.z+horizontal*Math.cos(yaw+angle));
      desired.y=Math.max(desired.y,support(desired.x,desired.z,base+.3)+.29);
      const reach=sweep(desired,aim,solids,skull);
      const value=reach-.36*Math.abs(angle);
      if(value>score){best.copy(desired);score=value;}
      if(reach>1.18)break;
    }
    if(follow<1&&eye.distanceToSquared(best)<12){
      candidate.lerpVectors(eye,best,follow);
      // Check the path after smoothing too. A moving head can overtake
      // the previous frame's camera from either side.
      if(sweep(candidate,aim,solids,skull)>.86)best.copy(candidate);
    }
    eye.copy(best);
  }
  return {place};
}

export function createRescueView(scene: THREE.Scene, crew: ReturnType<typeof createCrew>, support: Support,
  world: ReturnType<typeof createCollisionWorld>, me: string, pose: (id:string) => Pose | undefined) {
  const hikers = createRescueHikers(scene,support,world,crew.hands);
  const hidden = new Set<string>(), carrying = new Set<string>();
  const targets = new Map<string,DownedPose>();
  const people: RescueHiker[] = [];
  const aim = new THREE.Vector3(), eye = new THREE.Vector3(), boom=createRescueCamera();
  const look = new THREE.Vector3();
  let active = false, tracking = false, riding: string | undefined, orbit = 0;

  function prepare(state: RescueState) {
    if (!active && !state.down.length) return;
    carrying.clear(); hidden.clear(); targets.clear();
    for (const d of state.down) {
      hidden.add(d.id);
      if (d.help) targets.set(d.help.by,hikers.patient(d.id)??d.pose);
      if (d.carrier) carrying.add(d.carrier);
    }
    crew.down(hidden); crew.carry(carrying); crew.aid(targets);
    if (carrying.has(me)) crew.local(me,pose(me)!);
  }

  function draw(state: RescueState, dt: number) {
    if (!active && !state.down.length) return;
    active = !!state.down.length;
    people.length = 0;
    for (const { id, slot, pose: saved, carrier } of state.down) {
      const p = carrier ? pose(carrier) : undefined;
      people.push({ id, slot, pose:saved, carrier:p && carrier ?
        { x:p.x, y:p.y, z:p.z, yaw:p.yaw, local:carrier === me, root:crew.torso(carrier) } : undefined });
    }
    hikers.update(dt,people);
  }

  // The downed player can look around the rescue and signal the crew. Keep the
  // lens attached to their own location, including when a friend lifts them.
  function watch(state: RescueState, camera: THREE.PerspectiveCamera, dt: number, reduced: boolean, skull?:THREE.Vector3) {
    const d = state.down.find(v => v.id === me);
    if (!d) { tracking = false; riding=undefined; return; }
    const rider = d.carrier && pose(d.carrier), spot = rider || d.pose;
    if (rider && d.carrier!==riding) {
      // Start behind one shoulder. The passenger's gaze then orbits freely
      // in world space, even if the carrier turns around to check a noise.
      orbit = rider.yaw + .48 - camera.rotation.y;
    }
    riding=d.carrier;
    look.set(spot.x, spot.y + (rider ? 1.09 : d.pose.joints ? .14 : .37), spot.z);
    if (tracking && look.distanceToSquared(aim)<12)aim.lerp(look,1-Math.exp(-dt*15));
    else { aim.copy(look); if (!rider) orbit=0; }
    const yaw = camera.rotation.y+orbit, pitch = THREE.MathUtils.clamp(camera.rotation.x - .28,-1.13,.14);
    const length = rider ? 2.92 : 2.55;
    boom.place(eye,aim,yaw,pitch,length,spot.y,world,support,skull,tracking&&!reduced?1-Math.exp(-dt*12):1);
    tracking = true; camera.position.copy(eye); camera.lookAt(aim);
  }
  return { prepare, draw, watch, dispose:hikers.dispose };
}
