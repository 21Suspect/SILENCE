import * as THREE from 'three';
import layout from '../../data/spider-rig.json';
import { CAPTURE as T } from '../../sim/player/capture';
import { poseCapturedArm } from '../props/captured-arm';
import type { SpiderCommand } from './spider-gait';
import { SPIDER_SCALE as S, type SpiderRig } from './spider-rig';

type Side = 'L' | 'R';
export type AttackFrame = { seconds: number; target: THREE.Vector3; side: number };

/** Live world-space attachments, reused. Left is -X in the Listener's frame.
 * The hiker faces the Listener, so forward points out through the hiker's back.
 * The release velocity is the derivative of the held trajectory at release. */
export type CaptureContacts = {
  neck: THREE.Vector3; left: THREE.Vector3; right: THREE.Vector3;
  forward: THREE.Vector3; up: THREE.Vector3; bite: THREE.Vector3; facing: THREE.Vector3;
  velocity: THREE.Vector3; grip: number;
};

const { smoothstep: ease, lerp: mix } = THREE.MathUtils;
const v = () => new THREE.Vector3(), q = () => new THREE.Quaternion();
const worldUp = new THREE.Vector3(0, 1, 0), xAxis = new THREE.Vector3(1, 0, 0);
const fingers = (side: Side) => {
  const [x, y, z] = layout.hands[side].map(a => v().fromArray(a));
  return {
    bend: x, oppose: y, spread: z, inverse: q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)).invert(),
    names: Array.from({ length: 5 }, (_, i) => [0, 1, 2].map(j => `finger_${side}${i}_${j}`)),
  };
};
const hands = { L: fingers('L'), R: fingers('R') };
// Match the hiker's neck and upper-arm pivots. A palm sits just outside the
// jacket, with the wrist on the near side and four fingers across the back.
const SHOULDER = .219, DROP = .093, RADIUS = .104, PALM = .139;
// Radians at the knuckle, middle and tip. The unequal digits close around
// the 17 cm sleeve. The thumb opposes the other four, hooking from in front.
const curls = [
  [.36, .65, .86], [.63, .43, 1.30], [.62, .50, 1.10], [.39, .39, .77], [1.29, -.23, -1.28],
];
const knuckle = [-.03, .10, .22, .34];
const release = new THREE.Vector3(2.15, 1.7, 4.31);
const duration = T.release - T.cast;

/** Ease from rest to an exact final velocity so the cast carries through the
 * moment the ragdoll takes over. Smoothstep alone would stop at release. */
const cast = (a: number, b: number, velocity: number, u: number) =>
  a + u * u * ((3 - 2 * u) * (b - a) + (u - 1) * velocity * duration);

/** Driven solely by the confirmed catch clock. The gaze and jaw drive the bite,
 * the bite constrains the jacket, then both wrists reach for that jacket. This
 * avoids a cycle through the moving camera or the ragdoll simulation. */
export function createAttackPose(body: THREE.Group, rig: SpiderRig) {
  const contacts: CaptureContacts = {
    neck: v(), left: v(), right: v(), forward: v(), up: v(), bite: v(), facing: v(), velocity: v(), grip: 0,
  };
  const origin = v(), direction = v(), across = v(), position = v(), collar = v(), right = v();
  const wristTarget = v(), basis = new THREE.Matrix4(), hand = q(), bodyInverse = q();
  const torso = q(), tilt = q(), opposition = q(), angles = new THREE.Euler(), x = v(), y = v(), z = v();
  let t = 0, side = 1, reach = 0, weight = 0, close = 0, scoop = 0, poise = 0;
  let stab = 0, load = 0, sling = 0, recoil = 0, castU = 0, amount = 0;
  return {
    contacts,
    /** A stride predicts the next turn. During wind-up that would set the
     * leading claw in the path of the cast. Open a lane between the legs. */
    brace(s: number, target: THREE.Vector3) {
      position.subVectors(target, origin);
      const slope = s === side ? .95 : .49;
      const inside = slope * position.dot(direction) - s * position.dot(across);
      if (inside <= 0) return;
      const push = weight * inside / (1 + slope * slope);
      target.addScaledVector(across, s * push).addScaledVector(direction, -slope * push);
    },
    /** Shift the weight before gait solves eight planted feet. A moving cast
     * accelerates in the opposite direction to the thorax's follow-through. */
    stance(frame: AttackFrame, p: THREE.Vector3, yaw: number, command: SpiderCommand) {
      t = frame.seconds; side = frame.side;
      origin.copy(p); direction.set(Math.sin(yaw), 0, Math.cos(yaw));
      across.set(direction.z, 0, -direction.x);
      reach = ease(t, 0, T.clutch);
      scoop = ease(t, T.clutch, T.hoist);
      poise = ease(t, T.hoist, T.gape);
      stab = ease(t, T.lunge, T.bite);
      load = ease(t, T.bite + .03, T.cast);
      castU = THREE.MathUtils.clamp((t - T.cast) / duration, 0, 1);
      sling = ease(t, T.cast, T.release + .08);
      recoil = ease(t, T.release + .08, T.recover);
      close = ease(t, .187, T.clutch + .066) * (1 - ease(t, T.release - .022, T.release + .056));
      weight = ease(t, 0, T.wrench) * (1 - recoil);
      amount = ease(t, .018, T.clutch) * (1 - ease(t, T.release + .08, T.recover - .06));
      const lift = .185 + .39 * scoop + .045 * poise - .17 * stab - .12 * load + .20 * sling;
      command.ride = mix(command.ride, 1.9 * S + lift, weight);
      command.crouch = (command.crouch ?? 0) * (1 - weight);
      command.tension = Math.max(command.tension ?? 0, weight);
      command.follow = (command.follow ?? 1) * (1 - weight * .68);
      command.anchor.addScaledVector(across, side * weight * (-.115 * load + .221 * sling));
      command.anchor.addScaledVector(direction, weight * (.065 - .142 * poise + .16 * stab - .11 * load + .17 * sling));
      const twist = side * weight * (-.20 * load + .43 * sling - .085 * stab);
      command.forward.applyAxisAngle(worldUp, twist);
    },
    /** The head pulls back during the intake, held perfectly still for a beat.
     * Extension starts at the base of the neck. The jaw shuts only at the end. */
    face(yaw: number, pitch: number, lift: number, roll: number, jaw: number) {
      const wind = load - sling, twitch = Math.sin((t - T.bite) * 47) * ease(t, T.bite, T.bite + .03) * (1 - ease(t, T.bite + .03, T.unlock));
      const tilt = side * (.18 - .44 * poise - .43 * stab + .57 * sling + .049 * twitch);
      const turn = side * (.07 - .12 * poise + .12 * stab - .22 * wind + .25 * sling);
      const stretch = .33 + .07 * scoop - .33 * poise + .6 * stab - .22 * load - .18 * (ease(t, T.unlock, T.cast) + sling);
      const aim = -.09 - .16 * poise + .26 * stab + .21 * wind - .044 * twitch;
      const a = -stretch, b = -.09 + .24 * poise - .28 * stab + .18 * load, c = .18 - .14 * poise + .32 * stab;
      rig.joint('neck0', mix(pitch * .18 - lift * .9, a, weight), mix(yaw * .2, turn * .35, weight), mix(roll * .06, -tilt * .38, weight));
      rig.joint('neck1', mix(pitch * .2 - lift * .35, b, weight), mix(yaw * .22, turn * .26, weight), mix(roll * .1, -tilt * .11, weight));
      rig.joint('neck2', mix(pitch * .24 + lift * .25, c, weight), mix(yaw * .24, turn * .18, weight), mix(roll * .16, tilt * .56, weight));
      rig.joint('head', mix(pitch * .38 + lift * .35, aim - a - b - c, weight), mix(yaw * .34, turn * .21, weight), mix(roll * .68, tilt * .93, weight));
      const gape = .08 + .10 * scoop + .82 * ease(t, T.hoist + .035, T.gape)
        - .35 * ease(t, T.bite - .083, T.bite) + .17 * ease(t, T.unlock - .048, T.unlock + .025)
        - .71 * ease(t, T.cast, T.release);
      rig.joint('jaw', mix(jaw, gape, weight), 0, 0);
    },
    /** Build the two shoulder targets from one rigid torso. At the bite its
     * far collar follows the actual teeth while the hood tips out of the way. */
    jacket(frame: AttackFrame) {
      const { up, forward, neck, left, right: other, facing, bite, velocity } = contacts;
      const lock = ease(t, T.lunge + .055, T.bite - .02) * (1 - ease(t, T.unlock - .008, T.cast));
      const turn = side * (.08 * scoop - .28 * stab - .23 * load + .89 * ease(t, T.cast, T.release));
      const roll = side * (-.05 * scoop + .33 * stab - .18 * load);
      const lean = .025 + .08 * scoop + .07 * stab + .105 * load;
      torso.setFromEuler(angles.set(lean, Math.atan2(direction.x, direction.z) + turn, roll, 'YXZ'));
      up.copy(worldUp).applyQuaternion(torso); forward.set(0, 0, 1).applyQuaternion(torso); right.copy(xAxis).applyQuaternion(torso);
      rig.bitePoint(bite); rig.headForward(facing);
      const lateral = t < T.cast ? -.055 * scoop - .305 * stab - .19 * load : cast(-.55, .22, release.x, castU);
      const lift = t < T.cast ? 1.52 + .42 * scoop - .06 * poise - .06 * stab - .29 * load : cast(1.53, 1.86, release.y, castU);
      const ahead = t < T.cast ? 1.70 - .075 * scoop + .015 * poise - .38 * stab - .08 * load : cast(1.18, 1.665, release.z, castU);
      position.copy(origin).addScaledVector(across, side * lateral).addScaledVector(direction, ahead); position.y += lift;
      neck.copy(frame.target); neck.y += 1.517; neck.lerp(position, reach);
      collar.copy(bite).addScaledVector(up, .064).addScaledVector(forward, .034).addScaledVector(right, -.23 * side);
      neck.lerp(collar, lock);
      left.copy(neck).addScaledVector(right, -SHOULDER).addScaledVector(up, -DROP);
      other.copy(neck).addScaledVector(right, SHOULDER).addScaledVector(up, -DROP);
      velocity.copy(direction).multiplyScalar(release.z).addScaledVector(across, side * release.x); velocity.y = release.y;
      contacts.grip = close;
      body.getWorldQuaternion(bodyInverse).invert();
    },
    /** Clamp the final position, too. Clamping only the cosine-rule elbow lets
     * a reach on a steep bank pull the wrist out of its socket. */
    arm(which: Side, base: THREE.Vector3, length: number, wrist: THREE.Vector3, pole: THREE.Vector3) {
      const s = which === 'L' ? -1 : 1;
      const spread = ease(t, T.release - .028, T.release + .105);
      const gather = ease(t, .05, .18) * (1 - ease(t, T.clutch - .042, T.clutch + .015));
      const brace = ease(t, T.gape + .06, T.lunge + .07) * (1 - ease(t, T.unlock, T.release));
      const slide = s === side ? brace : 0;
      // The hiker braces, then goes slack. Match the upper arm's rotation so
      // the fingers wrap around the sleeve even as the elbow comes forward.
      poseCapturedArm(angles, Math.min(t, T.release), s, side);
      tilt.setFromEuler(angles).premultiply(torso);
      tilt.multiply(opposition.setFromAxisAngle(worldUp, s * .17 * close));
      x.set(0, s, 0).applyQuaternion(tilt); y.set(0, 0, -1).applyQuaternion(tilt); z.set(-s, 0, 0).applyQuaternion(tilt);
      wristTarget.copy(s < 0 ? contacts.left : contacts.right)
        .addScaledVector(z, -RADIUS - .33 * spread - .23 * gather - .018 * (1 - close) + .005 * brace)
        .addScaledVector(y, PALM + .10 * spread).addScaledVector(x, s * (-.103 + .095 * spread - .048 * slide));
      body.worldToLocal(wristTarget);
      wrist.lerp(wristTarget, amount).sub(base).clampLength(.26, length - .004).add(base);
      pole.lerp(wristTarget.set(s * (1.17 + .13 * scoop), 1.16 + .26 * scoop, .58), amount);
    },
    /** The authored fingers point along hand -Y, nails curve towards +Z, and
     * the two thumbs are mirrored. Keep a planted palm while the elbow swings. */
    fingers(which: Side, time: number, armReach: number) {
      const s = which === 'L' ? -1 : 1, bind = hands[which];
      hand.setFromRotationMatrix(basis.makeBasis(x, y, z)).premultiply(bodyInverse).multiply(bind.inverse);
      rig.handFrame(which, hand, amount);
      for (let f = 0; f < 5; f++) {
        const idle = .1 + Math.sin(time * 1.1 + f * .9 + s) * .03 * (1 - armReach * .5) + (f === 4 ? .08 : 0);
        const fold = f === 4 ? ease(t, .199, T.clutch + .02) * (1 - ease(t, T.release - .022, T.release + .056))
          : close * (1 - .09 * (1 - close) * f);
        for (let j = 0; j < 3; j++) {
          // Abduct the thumb on approach, then curl the pad across the
          // front. Opening it along the fingers would pierce the jacket.
          const bend = mix(f === 4 ? (j ? .23 : 1.43) : 0, curls[f][j], fold);
          tilt.setFromAxisAngle(bind.bend, -bend);
          // Draw the splayed digits together at their roots. Each middle
          // joint then hooks down the sleeve as its tip rolls under the arm.
          if (f < 4) tilt.multiply(opposition.setFromAxisAngle(bind.spread, s * fold * (j === 0 ? knuckle[f] : j === 1 ? -.61 : -.22)));
          if (f === 4 && !j) tilt.premultiply(opposition.setFromAxisAngle(bind.oppose, -s * fold * 1.14));
          angles.setFromQuaternion(tilt, 'YXZ');
          rig.joint(bind.names[f][j], mix(idle * (j === 0 ? .8 : j === 1 ? 1 : 1.1), angles.x, amount), angles.y * amount, angles.z * amount);
        }
      }
    },
  };
}
