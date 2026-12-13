import * as THREE from 'three';
import { CAPTURE, type CaptureStamp } from '../../sim/player/capture';
import { solidContact, type createCollisionWorld } from '../../sim/world/collision';

type Solids = Pick<ReturnType<typeof createCollisionWorld>, 'nearby'>;
type Support = (x: number, z: number, y: number) => number;
type Point = { x: number; y: number; z: number };
type Grip = { forward: THREE.Vector3; up: THREE.Vector3; bite: THREE.Vector3; neck: THREE.Vector3 };
type Body = { head: THREE.Vector3; chest: THREE.Vector3; landed: boolean };
const UP = new THREE.Vector3(0, 1, 0);
const ramp = THREE.MathUtils.smoothstep;

/** Choose a free shoulder once, on the host. A close trunk is a worse landing
 * than a distant one. The puppet still collides if both paths are obstructed. */
export function throwSide(start: Point, yaw: number, world: Solids, ground: Support): -1 | 1 {
  const x = Math.sin(yaw), z = Math.cos(yaw);
  const reach = (sign: number) => {
    let y = start.y;
    for (let i = 1; i <= 16; i++) {
      const t = i * .0625;
      const px = start.x + t * (x * 3.55 + sign * z * 3.25);
      const pz = start.z + t * (z * 3.55 - sign * x * 3.25);
      const top = ground(px, pz, y + .1);
      if (Math.abs(top - y) > .67) return t;
      y = top;
      for (const c of world.nearby(px,pz,.44)) {
        if (c.tag?.startsWith('creature') || c.maxY <= y + .2 || c.minY >= y + 2.2) continue;
        if (solidContact(c,px,pz,.44).depth > 0) return t;
      }
    }
    return 2;
  };
  return reach(1) >= reach(-1) ? 1 : -1;
}

/** One continuous shot. Before the bite the lens rides just above the hiker's
 * collar. The final swing tears it loose. The camera falls on the opposite
 * side of the throw, so there is a last low view of the hiker landing. */
export function createCaptureCamera(world: Solids, support: Support) {
  const eye = new THREE.Vector3(), origin = new THREE.Vector3(), orientation = new THREE.Quaternion();
  const front = new THREE.Vector3(), right = new THREE.Vector3(), target = new THREE.Vector3();
  const loose = new THREE.Vector3(), velocity = new THREE.Vector3(), last = new THREE.Vector3();
  const look = new THREE.Matrix4(), aim = new THREE.Quaternion(), slip = new THREE.Quaternion();
  const rollAxis = new THREE.Vector3(0,0,1);
  let looseAt = -1, floorAt = -1, lastT = 0, spin = 0;
  let stamp: CaptureStamp;

  function begin(camera: THREE.Camera, entry: CaptureStamp) {
    stamp = entry;
    origin.copy(camera.position);orientation.copy(camera.quaternion);
    last.copy(origin);
    looseAt = floorAt = -1;
    lastT = spin = 0;
  }

  function avoidSolids(p: THREE.Vector3, radius: number) {
    for (const c of world.nearby(p.x,p.z,radius)) {
      if (c.tag?.startsWith('creature') || c.minY >= p.y + radius || c.maxY <= p.y - radius) continue;
      const hit = solidContact(c,p.x,p.z,radius);
      if (hit.depth > 0 && hit.depth < .62) {
        p.x += hit.nx * hit.depth;p.z += hit.nz * hit.depth;
        const dot = velocity.x * hit.nx + velocity.z * hit.nz;
        if (dot < 0) {velocity.x -= dot * hit.nx * 1.18;velocity.z -= dot * hit.nz * 1.18;}
      }
    }
  }

  function advanceDrop(t: number) {
    // Limit each integration step even if the guest rejoins during the fall.
    const delta = Math.max(0, t - Math.max(looseAt,lastT));
    const steps = Math.ceil(delta * 120);
    for (let i = 1; i <= steps; i++) {
      const h = delta / steps;
      velocity.y -= 9.81 * h;
      loose.addScaledVector(velocity,h);
      avoidSolids(loose,.115);
      const floor = support(loose.x,loose.z,loose.y) + .28;
      if (loose.y <= floor) {
        if (floorAt < 0) floorAt = t - delta + h * i;
        loose.y = floor;velocity.y = velocity.y < -.9 ? -velocity.y * .14 : 0;
        velocity.x *= Math.exp(-h*17);velocity.z *= Math.exp(-h*17);
      }
    }
  }

  return {
    begin,
    get detached() { return looseAt >= 0; },
    get hitFloor() { return floorAt >= 0; },
    update(camera: THREE.Camera, t: number, head: THREE.Vector3, grip: Grip, body: Body, reduced: boolean) {
      const sign = stamp.side;
      const wrench = ramp(t,0,reduced ? .36 : CAPTURE.wrench);
      const draw = ramp(t,.08,CAPTURE.hoist);
      const lunge = ramp(t,CAPTURE.lunge-.055,CAPTURE.bite);
      const cast = ramp(t,CAPTURE.unlock,CAPTURE.release);
      const jolt = Math.max(0,t-CAPTURE.bite);
      front.copy(grip.forward).setY(0);
      if (front.lengthSq()<.001) front.set(0,0,1);
      front.normalize();right.crossVectors(UP,front);
      // The hiker is lifted under the chin. Stay outside the teeth even if
      // the initial strike was at arm's length or came from a steep bank.
      target.copy(head).lerp(grip.bite,.36+.17*draw);
      const near = reduced ? .94 : 1.05 - .17*draw - .41*lunge + .10*cast;
      eye.copy(target).addScaledVector(front,near)
        .addScaledVector(right,sign*(.04+(.23*lunge-.06*cast)))
        .addScaledVector(UP,.015+.07*draw+.11*lunge);
      eye.lerp(body.head,.07*draw);
      eye.lerpVectors(origin,eye,wrench);
      let roll = sign*(-.075*draw+.22*lunge-.32*cast);
      if (!reduced) {
        roll += .04*Math.sin(t*46)*Math.exp(-t*5) + sign*.055*Math.sin(jolt*51)*Math.exp(-jolt*9);
        target.addScaledVector(UP,-.09*lunge-.075*Math.sin(jolt*35)*Math.exp(-jolt*7));
      }
      if (t >= CAPTURE.release && looseAt < 0) {
        looseAt = CAPTURE.release;
        loose.copy(eye);
        velocity.copy(front).multiplyScalar(.78).addScaledVector(right,-1.92*sign);
        velocity.y = .48;
        spin = roll;
      }
      if (looseAt >= 0) {
        advanceDrop(t);
        const fall = t - looseAt;
        const hit = floorAt < 0 ? 0 : t - floorAt;
        const follow = ramp(fall,.015,reduced ? .59 : .38);
        // Keep the framing independent of step count. Ease off once the lens
        // is on the ground, with just enough room for both shoulders.
        target.lerp(body.chest,follow).addScaledVector(UP,follow * (.1 + .26*ramp(fall,.42,.99)));
        eye.copy(loose);
        roll = spin + sign*(.68*ramp(fall,0,.64)-.18*ramp(hit,.01,.28)+.095*Math.sin(hit*40)*Math.exp(-hit*8));
        if (reduced) {
          eye.lerpVectors(last,eye,ramp(fall,0,.55));
          eye.y += ramp(fall,0,.55)*.55;
        }
      } else {
        avoidSolids(eye,.105);
        eye.y = Math.max(eye.y, support(eye.x,eye.z,eye.y)+.24);
        last.copy(eye);
      }
      if (target.distanceToSquared(eye)<.00001) target.addScaledVector(front,-1);
      look.lookAt(eye,target,UP);aim.setFromRotationMatrix(look);
      if (!reduced) aim.multiply(slip.setFromAxisAngle(rollAxis,roll));
      camera.position.copy(eye);
      camera.quaternion.slerpQuaternions(orientation,aim,wrench);
      camera.updateMatrixWorld(true);
      lastT = t;
    },
  };
}
