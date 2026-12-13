import * as THREE from 'three';
import type { ForestAudio } from '../../audio/audio';
import type { Landing } from '../../audio/capture-audio';
import { impactMaterial } from '../../audio/impact-surface';
import type { Pose } from '../../sim/run/party';
import { CAPTURE, createCaptureTrack, type CaptureStamp } from '../../sim/player/capture';
import type { createCollisionWorld } from '../../sim/world/collision';
import { createCaughtHiker, type HikerBody } from '../props/caught-hiker';
import type { createCrew } from '../props/crew';
import { lineOfSight } from '../props/interaction';
import { createCaptureCamera, throwSide } from './capture-camera';
import { createBiteSpray } from './bite-spray';
import type { createEncounters } from './encounters';

type Stage = {
  scene: THREE.Scene; camera: THREE.PerspectiveCamera; world: ReturnType<typeof createCollisionWorld>;
  encounters: ReturnType<typeof createEncounters>; crew: ReturnType<typeof createCrew>;
  audio: ForestAudio; torch: THREE.SpotLight;
  support: (x: number, z: number, y: number) => number;
  groundSound: (at:THREE.Vector3)=>Landing;
};

/** One actor takes over from the ordinary network avatar for the duration of a
 * catch. Only the victim's lens is torn loose. Hikers watching keep their own
 * view and hear the same events at the point where they happened. */
export function createCaptureScene({ scene, camera, world, encounters, crew, audio, torch, support, groundSound }: Stage) {
  const shot = createCaptureCamera(world,support), track = createCaptureTrack();
  const victim = createCaughtHiker(scene,support,world,crew.hands);
  const spray = createBiteSpray(scene);
  const target = new THREE.Vector3(), face = new THREE.Vector3(), point = new THREE.Vector3();
  const { smoothstep: ease } = THREE.MathUtils;
  let stamp: CaptureStamp | undefined, firstPerson = false, detached = false, body: HikerBody | undefined;
  let seconds = 0, hitAt = -1;
  victim.prepare(0);

  function begin(id: string, local: boolean, slot: number, pose: Pose, remote?: CaptureStamp) {
    const {x,y,z,yaw,crouch,bike} = pose;
    const direction = encounters.snapshot().yaw;
    stamp = remote ? { ...remote } : { x,y,z,yaw,crouch,bike,slot,side:throwSide(pose,direction,world,support),seconds:0 };
    target.set(stamp.x, stamp.y, stamp.z);
    hitAt = -1; seconds = stamp.seconds;
    firstPerson = local; detached = false;
    track.reset();spray.reset();crew.hide(id);
    victim.begin(stamp.slot,stamp,firstPerson,stamp.side);
    if (local) shot.begin(camera,stamp);
  }

  function clear() {
    if (!stamp) return;
    crew.hide();victim.hide();spray.reset();encounters.attack(undefined);
    stamp = body = undefined; firstPerson = false;
  }

  function update(reduced: boolean) {
    if (!stamp) return 0;
    const grip = encounters.contacts();
    if (!grip) return 0;
    body = victim.update(seconds,grip);
    spray.update(seconds,grip,stamp.side,reduced);
    encounters.headPosition(face);
    const t = seconds;
    if (firstPerson) {
      shot.update(camera,t,face,grip,body,reduced);
      if (shot.detached && !detached && camera.position.distanceToSquared(body.head) > .36) {
        victim.detach(); detached = true;
      }
    }
    if (body.landed && hitAt < 0) hitAt = t;
    const impacts=victim.impacts();
    track.step(t,impacts,name=>{
      const hit=name==='land'?impacts?.ground:name==='collision'?impacts?.wall:undefined;
      point.copy(hit ? hit.at : name==='recover'?face:grip.bite);
      if (!firstPerson && point.distanceToSquared(camera.position) > 80*80) return;
      const blocked = !firstPerson && !lineOfSight(world,camera.position,point,.3);
      const surface=hit?(name==='land'?groundSound(point):impactMaterial(hit.tag)):undefined;
      audio.capture(name,firstPerson?undefined:point,blocked,stamp!.side,surface,hit?.speed);
    });
    if (!firstPerson || reduced) return 0;
    const snap = t < CAPTURE.bite ? 0 : .81*Math.exp(-16*(t-CAPTURE.bite));
    const fall = hitAt < 0 ? 0 : .77*Math.exp(-13*(t-hitAt));
    return Math.max(.42*Math.exp(-t*14), snap, fall);
  }

  function light(darkness: number) {
    if (!stamp || !body || seconds >= CAPTURE.black) return;
    // The existing camera light is the fill for this shot. Follow the actual
    // mouth as it opens. The fallen lamp skims across the departing jacket.
    if (!firstPerson && (torch.intensity > 0 || target.distanceToSquared(camera.position) > 80*80)) return;
    const t = seconds, swing = ease(t,CAPTURE.cast,CAPTURE.release + .5);
    const clench=ease(t,CAPTURE.lunge,CAPTURE.bite)*(1-ease(t,CAPTURE.unlock,CAPTURE.cast+.05));
    const lift = .7 + .30*ease(t,.25,.72) - .26*ease(t,CAPTURE.lunge,CAPTURE.bite) + .13*clench;
    const k = .74*ease(darkness,.10,.9)+.26;
    torch.visible = true;
    if (firstPerson) {
      torch.position.copy(camera.position);
    } else {
      torch.position.set(stamp.x, stamp.y + 1.65, stamp.z);
    }
    torch.position.y += .19;
    torch.target.position.copy(face);
    const grip=encounters.contacts();
    if(grip && clench>0)torch.target.position.lerp(grip.bite,.77*clench);
    torch.target.position.lerp(body.chest,swing);
    torch.intensity = k * lift * (2.55 + 3.4*swing) * (1 - ease(t,2.77,CAPTURE.black));
    torch.target.updateMatrixWorld(true);
  }

  return {
    begin, clear, update, light,
    landing: () => body && victim.record(),
    get mine() { return firstPerson; },
    beforePose(t: number) {
      if (!stamp) return;
      seconds = t;
      encounters.attack(t,target,stamp.side);
    },
    snapshot() { return stamp ? { ...stamp, seconds } : undefined; },
    inspect() {
      const grip = encounters.contacts();
      if (!stamp || !body || !grip) return;
      return { t: seconds, side:stamp.side, local: firstPerson, detached, landed:body.landed, settled:body.settled,
        impact:body.impact, contacts:victim.impacts(), drops:spray.mesh.count, chest:body.chest.toArray(), head:body.head.toArray(), bite:grip.bite.toArray(),
        grip:grip.grip, jawGap:encounters.bitePoint(point,0).distanceTo(encounters.bitePoint(new THREE.Vector3(),1)),
        shoulderError:Math.max(body.left.distanceTo(grip.left),body.right.distanceTo(grip.right)) };
    },
    dispose() { clear();victim.dispose();spray.dispose(); },
  };
}
