import * as THREE from 'three';
import { LEG_MAX_TARSAL, SPIDER_LEGS, SPIDER_SCALE as S, solveSpiderLeg, type LegJoints, type SpiderRig } from './spider-rig';
import { createRhythmWander, dutyAt, legShift, runShare, strideAt } from './spider-rhythm';

type V3 = THREE.Vector3;
type Trunk = { x: number; z: number; r: number };
/** Where a foot should go, given a desired world point near a surface. */
export type Contact = { point: V3; normal: V3 };
export type SpiderSurface = (target: V3, out: Contact, from?: V3) => void;
/** Metres between a limb segment and the nearest solid it must not touch. */
export type LimbClearance = (a: V3, b: V3) => number;
/** Overrides where a leg wants to stand, e.g. wrapped around a trunk. */
export type RestPose = (leg: { index: number; side: number; rest: V3 }, anchor: V3, right: V3, forward: V3, yawAhead: number, out: V3) => void;

/** A swinging foot has landed: which leg (index in `legs`, 0-7, and its label), where (world metres), the surface normal, and how fast the body is going (m/s). */
export type FootPlant = { leg: number; label: string; x: number; y: number; z: number; nx: number; ny: number; nz: number; speed: number };

export type SpiderCommand = {
  anchor: V3;   // point on the surface under the thorax
  up: V3;       // surface normal the body stands on
  forward: V3;  // tangent the head points along
  surface: SpiderSurface;
  ride: number;            // thorax height above the surface, world metres
  width: number;           // stance width multiplier
  length: number;          // stance length multiplier
  crouch?: number;
  tension?: number;        // 0 calm, 1 coiled and rigid
  clearance?: LimbClearance;
  rest?: RestPose;
  /** Clear a path between the front legs before solving a landing on the terrain. */
  braceFront?: (side: number, target: V3) => void;
  poleWide?: number;       // how far the knees splay outward
  hug?: number;            // 0 on the ground, 1 wrapped on a trunk: knees blend between the two
  obstacles?: Trunk[];   // vertical trunks a leg must lean around
  /**
   * 0 to 1: how far the body's up follows the surface the feet stand on (a plane through the footholds), eased over TILT_TAU.
   * Unset or 0 keeps `up` exactly as commanded (trunks and buildings supply their own frame).
   */
  follow?: number;
  /** Route for a swinging foot, e.g. around a trunk rather than through it. s runs 0 to 1. */
  swingPath?: (from: V3, to: V3, s: number, out: V3) => V3;
  /** Metres per second a reaching foot travels when the body is not in a hurry. */
  reachSpeed?: number;
  /** Navigation's unobstructed pace, before support feet limit this frame's body motion. */
  pace?: number;
};

type Leg = {
  index: number; side: number; label: string; hip: V3; rest: V3; outward: V3; inward: V3; azimuth: number; offset: number; seedLift: number;
  foot: V3; from: V3; to: V3; normal: V3; fromNormal: V3; toNormal: V3;
  swinging: boolean; pending: boolean; t: number; duration: number; lift: number; phase: number; liftPriority: number; joints: LegJoints;
  /** How far the rhythm has carried this leg (cycles, its own shift included), never moving back: a leg whose wander turns it
   * late waits to catch up rather than being called twice, and one turned early cannot jump over its call. NaN: start afresh. */
  mark: number;
  /** Where this leg stands now, thorax units in the body's own horizontal plane, and the unit direction from hip to there. */
  restNow: { x: number; z: number }; outNow: V3; azimuthNow: number;
  /** The leg's own direction when its planted foot came down. A foot is judged against the stance it was placed for, not one the body has changed to since. */
  outPlant: V3;
  /** How far ahead of (hi) and behind (lo) that stance point a planted foot may be before the leg runs out, along the line of travel. */
  windowLo: number; windowHi: number; centre: number;
  /** The way the ground passes under this leg, in the body's frame (unit), and how fast in metres per second. */
  dirX: number; dirZ: number; drive: number;
  /** Seconds since this foot came down, and whether its next lift is one it cannot wait for. */
  planted: number; urgent: boolean;
  /** Extra rotation around the hip-to-tarsal axis when the folded leg brushes a trunk. */
  deflection: number;
  cooldown: number; settled: boolean; hover: number; hoverAllowed: number; hoverPoint: V3; clear: number; pole: V3; poleYaw: number; lean: number; leanSide: number; tip: V3; reachRatio: number; clearPart: number; smoothUp: V3; upReady: boolean;
};

const clamp = THREE.MathUtils.clamp, sstep = THREE.MathUtils.smoothstep, lerp = THREE.MathUtils.lerp, damp = THREE.MathUtils.damp;
const fract = (v: number) => v - Math.floor(v);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
/** Height through a swing: one smooth rise and fall with no sudden change of speed. */
const arc = (t: number) => Math.sin(Math.PI * t) ** 1.5;
/** The last hand-span of a claw is a thin needle: plant it in the surface so the visible claw touches. */
const CLAW_SINK = .075;
const CLEAR_MARGIN = .42;          // metres a limb's plan line must keep from solids
const BARK_MARGIN = .17;           // metres for the skin around the solved bones
const RADIAL_STEPS = [0, -.5, .5, -1, -1.6, -2.2], ANGLE_STEPS = [0, .22, -.22, .44, -.44, .7, -.7];
const HALF_WIDTH = S * Math.max(...SPIDER_LEGS.map(l => Math.abs(l.foot.x)));
const SECTOR = .45;               // radians a foot may stray from its leg's own direction
const NEAREST = 1.15, FARTHEST = 5.0;   // hip-to-foot limits in thorax units
/**
 * Stride planning, thorax units. A planted foot is carried backwards under the moving body until its leg runs out: either
 * the hip-to-foot distance reaches PLAN_REACH of the leg's length, or the foot comes within PLAN_INSIDE of passing under
 * the hip. Every step is planned to use at most WINDOW_USE of the room between those two, so in ordinary travel no leg
 * ever reaches a limit and the body never has to wait for one. Past HARD_REACH / HARD_INSIDE the body is held (gently).
 */
const PLAN_REACH = .86, PLAN_INSIDE = .95, WINDOW_USE = .78;
/** A planted leg stretched past URGENT lifts at once, whatever the rhythm says. From SOFT to HARD the body is eased to a halt. */
const URGENT_REACH = .905, SOFT_REACH = .935, HARD_REACH = .985;
const URGENT_INSIDE = .7, SOFT_INSIDE = .5, HARD_INSIDE = .15;
/** The last joint before the claw stands this far in toward the hip and above the claw's tip (see solveSpiderLeg). */
const CLAW_IN = .33, CLAW_UP = .18;
/** The middle of the thorax, between the eight hips, in its own units: what the body pitches and rolls about. */
const PIVOT = SPIDER_LEGS.reduce((sum, l) => sum.addScaledVector(l.hip, 1 / SPIDER_LEGS.length), new THREE.Vector3()).setX(0);
/**
 * Body tilt on a slope. The frame's up eases toward the footholds' surface with this time constant (a spider leans into a
 * slope over a few steps, not in one frame); under TILT_DEAD radians the fit is noise from uneven ground and is faded to
 * nothing, so flat ground stays exactly level; and the body may turn past vertical onto a wall but never upside down.
 */
const TILT_TAU = .3, TILT_DEAD = .03, TILT_FULL = .12, MIN_UP_Y = -.05;
/** Fastest the legs will cycle. Beyond what that carries, the body is asked to go no faster (see `capacity`). */
const MAX_STEP_RATE = 6.2;

/** Clearances and lifts were tuned when the creature stood at 0.8 scale; they grow with it. */
const K = S / .8;
/**
 * Spider gait: alternating tetrapods with Cruse-style neighbour coordination.
 *
 * Each limb folds above the hip-to-foot line, rolling inward near trees. Feet are
 * world-locked and a foothold is chosen once, at lift-off, inside that leg's own
 * sector and clear of trunks for its whole stance. Timing scales to the animal's
 * size so a body this heavy reads as heavy instead of vibrating.
 */
export function createSpiderGait(root: THREE.Group, body: THREE.Group, rig: SpiderRig) {
  const legs: Leg[] = SPIDER_LEGS.map((l, i) => {
    const outward = new THREE.Vector3(l.foot.x - l.hip.x, 0, l.foot.z - l.hip.z).normalize();
    return {
      index: l.index, side: l.side, label: l.label, hip: l.hip.clone(), rest: l.foot.clone().setY(0).multiplyScalar(S),
      outward, inward: outward.clone().negate(), azimuth: Math.atan2(outward.x, outward.z),
      // L0 R1 L2 R3 against R0 L1 R2 L3: the classic alternating tetrapods.
      offset: ((l.index + (l.side > 0 ? 1 : 0)) % 2) * .5,
      seedLift: fract(Math.sin(i * 91.7) * 43758.5453),
      foot: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), fromNormal: new THREE.Vector3(0, 1, 0), toNormal: new THREE.Vector3(0, 1, 0),
      swinging: false, pending: false, t: 1, duration: .3, lift: .4, phase: 0, mark: NaN, liftPriority: 0, joints: { knee: new THREE.Vector3(), ankle: new THREE.Vector3(), tarsal: new THREE.Vector3() },
      restNow: { x: l.foot.x, z: l.foot.z }, outNow: outward.clone(), outPlant: outward.clone(), azimuthNow: Math.atan2(outward.x, outward.z), windowLo: -1, windowHi: 1, centre: 0,
      dirX: 0, dirZ: 1, drive: 0, planted: 1, urgent: false, deflection: 0,
      cooldown: 0, settled: false, hover: 0, hoverAllowed: 1, hoverPoint: new THREE.Vector3(), clear: Infinity, pole: new THREE.Vector3(), poleYaw: 0, lean: 0, leanSide: 0, tip: new THREE.Vector3(), reachRatio: 0, clearPart: 0, smoothUp: new THREE.Vector3(0, 1, 0), upReady: false,
    };
  });
  const contact: Contact = { point: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0) }, trial: Contact = { point: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0) };
  const prevAnchor = new THREE.Vector3(), velocity = new THREE.Vector3(), right = new THREE.Vector3(), basisF = new THREE.Vector3(), basisU = new THREE.Vector3(), mat = new THREE.Matrix4();
  const target = new THREE.Vector3(), ideal = new THREE.Vector3(), predicted = new THREE.Vector3(), localFoot = new THREE.Vector3(), localUp = new THREE.Vector3(), pole = new THREE.Vector3(), plan = new THREE.Vector3(), tmp = new THREE.Vector3(), shift = new THREE.Vector3();
  const hipW = new THREE.Vector3(), kneeW = new THREE.Vector3(), ankleW = new THREE.Vector3(), tarsalW = new THREE.Vector3(), rendered = new THREE.Vector3();
  const trunkPole = new THREE.Vector3(), foreAft = new THREE.Vector3(), pivot = new THREE.Vector3();
  const stepFrom = new THREE.Vector3(), stepTo = new THREE.Vector3(), forwardFrom = new THREE.Vector3(), forwardTo = new THREE.Vector3(), upFrom = new THREE.Vector3(), upTo = new THREE.Vector3();
  const toBody = new THREE.Matrix4();
  const invRoot = new THREE.Quaternion(), worldQ = new THREE.Quaternion(), bodyQ = new THREE.Quaternion(), turn_ = new THREE.Quaternion(), none = new THREE.Quaternion();
  // The measured scatter in a spider's step timing; seeded, so a test's walk is the same every run.
  const wander = createRhythmWander(7);
  let ready = false, phase = 0, speed = 0, smoothSpeed = 0, yawRate = 0, prevForwardAngle = 0, frequency = 0, nextIdleStep = 0, idleCursor = 0;
  const tiltUp = new THREE.Vector3(0, 1, 0), fitUp = new THREE.Vector3(), prevUp = new THREE.Vector3(0, 1, 0), meanP = new THREE.Vector3(), avgN = new THREE.Vector3();
  let plantHandler: ((plant: FootPlant) => void) | undefined, liftHandler: ((plant: FootPlant) => void) | undefined;
  const plantEvent: FootPlant = { leg: 0, label: '', x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, speed: 0 };
  let pitch = 0, roll = 0, rise = 0, heave = 0, sprint = 0, currentPace = 0, capacity = 30, wasMoving = false;
  /** Which planted leg last held the body back, and why: for diagnosis and tests. */
  let limitedBy: { leg: string; why: 'reach' | 'inward'; value: number; pending: boolean; cooldown: number } | undefined;
  const idleOrder = [0, 5, 2, 7, 4, 1, 6, 3];
  const due: Leg[] = [];
  const liftOrder = (a: Leg, b: Leg) => b.liftPriority - a.liftPriority;

  function neighbourSwinging(leg: Leg) {
    return legs.some(o => o !== leg && o.swinging && ((o.side === leg.side && Math.abs(o.index - leg.index) === 1) || (o.side !== leg.side && o.index === leg.index)));
  }
  /**
   * The surface under the feet: the smallest axis of the footholds' scatter (a least-squares plane that also works on a
   * wall), averaged with the contact normals, which settles a lopsided stance. A foot in the air counts where it is going.
   */
  function surfaceUp(out: V3) {
    meanP.set(0, 0, 0); avgN.set(0, 0, 0);
    for (const leg of legs) { meanP.add(leg.swinging ? leg.to : leg.foot); avgN.add(leg.swinging ? leg.toNormal : leg.normal); }
    meanP.divideScalar(legs.length);
    let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0;
    for (const leg of legs) {
      const p = leg.swinging ? leg.to : leg.foot, x = p.x - meanP.x, y = p.y - meanP.y, z = p.z - meanP.z;
      xx += x * x; xy += x * y; xz += x * z; yy += y * y; yz += y * z; zz += z * z;
    }
    // Power iteration on (trace I - C): its biggest axis is C's smallest, the plane's normal. Seeded with the mean normal.
    const tr = xx + yy + zz;
    const seed = Math.hypot(avgN.x, avgN.y, avgN.z) || 1, sx = avgN.x / seed, sy = avgN.y / seed, sz = avgN.z / seed;
    let nx = sx, ny = sy, nz = sz;
    for (let i = 0; i < 8; i++) {
      const mx = (tr - xx) * nx - xy * ny - xz * nz, my = -xy * nx + (tr - yy) * ny - yz * nz, mz = -xz * nx - yz * ny + (tr - zz) * nz, l = Math.hypot(mx, my, mz);
      if (l < 1e-9) break;
      nx = mx / l; ny = my / l; nz = mz / l;
    }
    if (nx * sx + ny * sy + nz * sz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    out.set(nx + sx, ny + sy, nz + sz).normalize();
    // Level ground, to within the noise of uneven footholds, is exactly level.
    const angle = Math.acos(clamp(out.y, -1, 1)), k = sstep(angle, TILT_DEAD, TILT_FULL);
    out.x *= k; out.z *= k;
    if (out.y < MIN_UP_Y) out.y = MIN_UP_Y;
    return out.normalize();
  }
  function setFrame(cmd: SpiderCommand) {
    const w = clamp(cmd.follow ?? 0, 0, 1);
    basisU.copy(cmd.up).normalize();
    if (w > 0) basisU.lerp(tiltUp, w).normalize();
    right.crossVectors(basisU, cmd.forward).normalize();
    basisF.crossVectors(right, basisU).normalize();
    mat.makeBasis(right, basisU, basisF);
    root.quaternion.setFromRotationMatrix(mat);
  }
  /**
   * Where each leg stands for this stance width. A narrow stance (squeezing between trunks) is not the wide one with its
   * feet pulled in under the body: that leaves a leg nowhere to go, and the first step forward folds it under its own hip.
   * The legs swing fore and aft instead, front pairs forward and rear pairs back, staying as long as they were.
   */
  function poseStance(cmd: SpiderCommand) {
    // The ankle sweeps farther out than the claw. Narrow that side before
    // the front leg reaches a trunk, then wait for the back leg to pass.
    // At a run, start tucking in sooner and unfold a little later.
    let leftWidth = cmd.width, rightWidth = cmd.width;
    if (!cmd.rest && cmd.obstacles?.length) {
      const straight = 1 - sstep(Math.abs(yawRate), .45, 2.2), pace = Math.min(9, speed);
      const curve = speed > .45 && Math.abs(yawRate) > .05 ? clamp(yawRate / Math.max(.75, speed), -.42, .42) : 0;
      const ahead = 7 + pace * .28;
      for (const tree of cmd.obstacles) {
        tmp.set(tree.x - cmd.anchor.x, 0, tree.z - cmd.anchor.z);
        const z = tmp.dot(basisF);
        if (z <= -5 || z >= ahead) continue;
        // Signed distance to the arc the body is following. Rationalise
        // the difference of radii to stay stable on nearly straight paths.
        const dx = tmp.dot(right);
        const x = curve ? (2 * dx - curve * (dx * dx + z * z)) / (1 + Math.sqrt((1 - curve * dx) ** 2 + (curve * z) ** 2)) : dx;
        const gap = Math.abs(x) - tree.r;
        // The outside feet, up to 2.8 m ahead or behind the centre, swing
        // wider on a bend. Keep narrowing that side even on sharp turns.
        const outside = x * curve < 0, sweep = outside ? Math.min(.60, Math.abs(curve) * 3.6) : 0;
        const near = (outside ? 1 : straight) * sstep(gap, .15, .85) * sstep(z, -5, -2.8 - pace * .08) * (1 - sstep(z, 3.8 + pace * .37, ahead));
        const room = lerp(1, clamp((gap - .45 - sweep) / HALF_WIDTH, outside ? .34 : .40, 1), near);
        if (x < 0) leftWidth = Math.min(leftWidth, room); else rightWidth = Math.min(rightWidth, room);
      }
    }
    const long = cmd.length * (1 + sprint * .14);
    for (let i = 0; i < legs.length; i++) {
      const leg = legs[i], base = SPIDER_LEGS[i], dx = base.foot.x - leg.hip.x, dz = base.foot.z - leg.hip.z, r = Math.hypot(dx, dz);
      const widest = Math.abs(base.foot.x), allowed = widest * Math.min(1, leg.side < 0 ? leftWidth : rightWidth);
      let x = base.foot.x, z = base.foot.z;
      if (allowed < widest - 1e-4) {
        const sine = clamp((allowed - Math.abs(leg.hip.x)) / r, .04, 1), cosine = Math.sqrt(1 - sine * sine);
        x = leg.hip.x + leg.side * r * sine; z = leg.hip.z + (leg.index < 2 ? 1 : -1) * r * cosine;
      }
      leg.restNow.x = x; leg.restNow.z = z * long;
      const ox = leg.restNow.x - leg.hip.x, oz = leg.restNow.z - leg.hip.z, ol = Math.hypot(ox, oz) || 1;
      leg.outNow.set(ox / ol, 0, oz / ol); leg.azimuthNow = Math.atan2(ox, oz);
    }
  }
  /** How stretched a leg is: its hip-to-last-joint distance over the longest it can be. Offsets are in the body's frame, thorax units. */
  const strain = (across: number, down: number) => Math.hypot(Math.max(0, across - CLAW_IN), Math.max(0, down - CLAW_UP)) / LEG_MAX_TARSAL;
  /**
   * The room a leg has along the line its foot is carried (leg.dirX, leg.dirZ), with its hip `hipLift` above rest height:
   * how far ahead of its stance point a foot may land (windowHi) and how far behind it may trail (windowLo) before the leg
   * is too stretched or folds in under its own hip.
   */
  function legWindow(leg: Leg, hipLift: number) {
    const px = leg.restNow.x - leg.hip.x, pz = leg.restNow.z - leg.hip.z, down = Math.max(.1, leg.hip.y + hipLift - CLAW_UP);
    const far = LEG_MAX_TARSAL * PLAN_REACH, radius = far > down ? CLAW_IN + Math.sqrt(far * far - down * down) : 0;
    const b = px * leg.dirX + pz * leg.dirZ, c = px * px + pz * pz - radius * radius, room = px * leg.outNow.x + pz * leg.outNow.z - PLAN_INSIDE;
    if (c >= 0 || room <= 0) { leg.windowLo = leg.windowHi = 0; return; }
    const root_ = Math.sqrt(b * b - c), turn = leg.outNow.x * leg.dirX + leg.outNow.z * leg.dirZ;
    let lo = -b - root_, hi = -b + root_;
    if (turn > 1e-3) lo = Math.max(lo, -room / turn); else if (turn < -1e-3) hi = Math.min(hi, room / -turn);
    leg.windowLo = lo; leg.windowHi = hi;
  }
  function restWorld(leg: Leg, anchor: V3, cmd: SpiderCommand, yawAhead: number, out: V3) {
    if (cmd.rest) { cmd.rest(leg, anchor, right, basisF, yawAhead, out); return out; }
    const co = Math.cos(yawAhead), si = Math.sin(yawAhead);
    const x = leg.restNow.x * S, z = leg.restNow.z * S;
    return out.copy(anchor).addScaledVector(right, x * co + z * si).addScaledVector(basisF, z * co - x * si);
  }
  /** Start in the vertical plane through hip and foot before leaning around trunks. */
  function kneePole(leg: Leg, foot: V3, fold: number, cmd: SpiderCommand, dt: number, out: V3) {
    plan.set(foot.x - leg.hip.x, 0, foot.z - leg.hip.z);
    const reach = plan.length();
    // Opposing direction vectors can cancel and flip the knee plane in one frame.
    // Turn within the leg's sector at a bounded rate while keeping the foot planted.
    plan.multiplyScalar(1 / Math.max(reach, 1e-4));
    const angle = Math.atan2(leg.outNow.z * plan.x - leg.outNow.x * plan.z, leg.outNow.dot(plan));
    let wanted = clamp(angle, -.9, .9) * .5 * sstep(reach, .55, 1.4);
    // On a tight bend the front and back pairs fold fore and aft.
    // Keep the middle knees a little wider so each pair can pass.
    if ((leg.index === 1 || leg.index === 2) && cmd.obstacles?.length && !cmd.rest) {
      const narrow = 1 - sstep(Math.abs(leg.outNow.x), .08, .62);
      wanted += (leg.index === 1 ? .4 : -.4) * leg.side * narrow * sstep(Math.abs(yawRate), .08, .72);
    }
    leg.poleYaw += clamp((wanted - leg.poleYaw) * (1 - Math.exp(-dt * 9)), -dt * 2.4, dt * 2.4);
    plan.copy(leg.outNow).applyAxisAngle(THREE.Object3D.DEFAULT_UP, leg.poleYaw);
    // Squeezing between trunks: front knees fold forward and rear knees back, along
    // the body, so nothing sticks out sideways into the trees on either side.
    const squeeze = clamp((1 - cmd.width) / .6, 0, 1);
    if (squeeze > 0) plan.lerp(foreAft.set(0, 0, leg.index < 2 ? 1 : -1), squeeze * .3).normalize();
    const wide = cmd.poleWide ?? 3.0, tension = cmd.tension ?? 0;
    out.set(leg.hip.x + plan.x * wide, leg.hip.y + 5.2 + fold * .9 + tension * .8, leg.hip.z + plan.z * wide);
    const hug = cmd.hug ?? 0;
    // On a trunk the foot is below the hip, so knees push out sideways and fan
    // along the trunk. The switch is gradual: a jump here throws every knee at once.
    if (hug > 0) trunkPole.set(leg.hip.x + leg.side * 5, leg.hip.y + 1.9 + fold * .6, leg.hip.z + (foot.z - leg.hip.z) * .35 + (1.5 - leg.index) * 3.2 * sstep(hug, .82, 1));
    return hug > 0 ? out.lerp(trunkPole, hug) : out;
  }
  /** A trunk near the hip-to-foot line tilts the limb sideways so the knee goes round it. */
  function leanAround(leg: Leg, foot: V3, cmd: SpiderCommand, dt: number) {
    let wanted = 0, closest = Infinity, side = leg.leanSide;
    plan.set(foot.x - leg.hip.x, 0, foot.z - leg.hip.z);
    const length = plan.length();
    const kneeOut = Math.hypot(leg.joints.knee.x - leg.hip.x, leg.joints.knee.z - leg.hip.z) + .4;
    if (cmd.obstacles && length > .4) {
      plan.divideScalar(length);
      const end = Math.max(length, kneeOut);
      for (const o of cmd.obstacles) {
        tmp.set(o.x, cmd.anchor.y, o.z).applyMatrix4(toBody);
        const dx = tmp.x - leg.hip.x, dz = tmp.z - leg.hip.z, along = dx * plan.x + dz * plan.z;
        if (along < .05 * length || along > end + o.r / S + .82) continue;
        const across = -plan.z * dx + plan.x * dz, past = Math.max(0, along - end);
        const gap = Math.sqrt(across * across + past * past) - o.r / S;
        if (gap > 1.1 || gap >= closest) continue;
        closest = gap;
        // Fold inward past a trunk outside the foot. For a trunk closer
        // to the hip, keep the chosen side while nearly centred.
        if (Math.abs(plan.z) > .42 && leg.side * dx >= .15 && along >= length * .60) side = -leg.side * Math.sign(plan.z);
        else if (Math.abs(across) > .12 || !side) side = Math.sign(across) || 1;
        // A smaller correction keeps the knee on its own side of the thorax.
        wanted = -side * clamp((1.1 - gap) / 1.4, 0, 1) * .62;
      }
    }
    if (closest === Infinity) side = 0;
    leg.leanSide = side;
    const step = wanted - leg.lean, limit = 2.4 * dt;
    leg.lean += clamp(step * (1 - Math.exp(-5 * dt)), -limit, limit);
  }
  let resting = false;
  function limbClear(leg: Leg, cmd: SpiderCommand) {
    if (!cmd.clearance) return Infinity;
    const frame = body.matrixWorld;
    hipW.copy(leg.hip).applyMatrix4(frame);
    kneeW.copy(leg.joints.knee).applyMatrix4(frame);
    ankleW.copy(leg.joints.ankle).applyMatrix4(frame);
    tarsalW.copy(leg.joints.tarsal).applyMatrix4(frame);
    const a = cmd.clearance(hipW, kneeW), b = cmd.clearance(kneeW, ankleW), c = cmd.clearance(ankleW, tarsalW);
    const low = Math.min(a, b, c);
    leg.clearPart = low === a ? 0 : low === b ? 1 : 2;
    return low;
  }
  // Nearest point along a horizontal sweep. The same test catches an ankle
  // brushing bark and a claw that would cut through a trunk between landings.
  const hit = { x: 0, z: 0, r: 0, t: 0 };
  function trunkGap(trees: Trunk[], from: V3, to: V3, margin: number) {
    const dx = to.x - from.x, dz = to.z - from.z, lengthSq = dx * dx + dz * dz;
    for (const tree of trees) {
      const x = tree.x - from.x, z = tree.z - from.z, r = tree.r + margin;
      if (r <= 0 || Math.abs(x) > Math.abs(dx) + r || Math.abs(z) > Math.abs(dz) + r) continue;
      const t = lengthSq < 1e-8 ? 0 : clamp((x * dx + z * dz) / lengthSq, 0, 1);
      const d = (x - t * dx) ** 2 + (z - t * dz) ** 2;
      if (d >= r * r) continue;
      margin = Math.sqrt(d) - tree.r;
      hit.x = tree.x; hit.z = tree.z; hit.r = tree.r; hit.t = t;
    }
    return margin;
  }
  const segments = [hipW, kneeW, ankleW, tarsalW], hinge = new THREE.Vector3(), tangent = new THREE.Vector3();
  const deflect = new THREE.Quaternion(), previousKnee = new THREE.Vector3(), bend = new THREE.Vector3();
  // Rolling the knee and ankle together about the hip-to-tarsal axis
  // preserves every bone length and the planted claw.
  function rollLimb(leg: Leg, axis: V3, angle: number) {
    deflect.setFromAxisAngle(axis, angle);
    leg.joints.knee.sub(leg.hip).applyQuaternion(deflect).add(leg.hip);
    leg.joints.ankle.sub(leg.hip).applyQuaternion(deflect).add(leg.hip);
  }
  function clearFoldedLimb(leg: Leg, cmd: SpiderCommand, dt: number) {
    // When the claw passes under the hip, a small step can rotate the
    // folded knee sharply. Ease only that twist before testing the bark.
    const maxShift = (4 + 1.1 * speed) * dt;
    if (cmd.obstacles?.length && !cmd.rest && !leg.deflection &&
        previousKnee.distanceToSquared(leg.joints.knee) > maxShift * maxShift && !previousKnee.equals(leg.hip)) {
      hinge.subVectors(leg.joints.tarsal, leg.hip).normalize();
      previousKnee.sub(leg.hip).projectOnPlane(hinge);
      bend.subVectors(leg.joints.knee, leg.hip).projectOnPlane(hinge);
      const twist = Math.atan2(tangent.crossVectors(bend, previousKnee).dot(hinge), bend.dot(previousKnee));
      const maxTwist = maxShift / Math.max(.5, bend.length());
      const correction = clamp(twist - clamp(twist, -maxTwist, maxTwist), -.3, .3);
      if (Math.abs(correction) > .01) rollLimb(leg, hinge, correction);
    }
    const clear = limbClear(leg, cmd);
    let wanted = 0;
    if (clear < BARK_MARGIN && cmd.obstacles?.length && !cmd.rest) {
      const a = segments[leg.clearPart], b = segments[leg.clearPart + 1];
      if (trunkGap(cmd.obstacles, a, b, BARK_MARGIN) < BARK_MARGIN) {
        // A folded ankle can swing beyond the foot.
        hinge.subVectors(tarsalW, hipW).normalize();
        tmp.lerpVectors(a, b, hit.t);
        const x = tmp.x - hit.x, z = tmp.z - hit.z;
        tangent.crossVectors(hinge, tmp.sub(hipW));
        const u = tangent.x, v = tangent.z, den = u * u + v * v;
        if (den > .025) {
          // Estimate the rotation needed for the tangent to exit the bark.
          // Prefer the hip's side so the knee cannot flick across the tree.
          const dot = x * u + z * v, room = (hit.r + BARK_MARGIN) ** 2 - x * x - z * z;
          const turn = (Math.sqrt(dot * dot + den * Math.max(0, room)) - Math.abs(dot)) / den;
          wanted = Math.sign(u * (hipW.x - hit.x) + v * (hipW.z - hit.z)) * Math.min(.62, turn);
        }
      }
    }
    if (!wanted && !leg.deflection) return clear;
    const limit = dt * Math.min(10, 3.8 + leg.drive * 1.1);
    leg.deflection += clamp((wanted - leg.deflection) * (1 - Math.exp(-dt * (wanted ? 40 : 14))), -limit, limit);
    if (Math.abs(leg.deflection) < .001) { leg.deflection = 0; return clear; }
    hinge.subVectors(leg.joints.tarsal, leg.hip).normalize();
    rollLimb(leg, hinge, leg.deflection);
    return limbClear(leg, cmd);
  }
  const landFrame = new THREE.Matrix4(), landCentre = new THREE.Vector3(), landRight = new THREE.Vector3();
  const hips = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  /** Turning near trees, the body travels on an arc while the foot is in the air. */
  function forecast(cmd: SpiderCommand, t: number, at: V3) {
    at.copy(cmd.anchor).addScaledVector(velocity, t);
    if (!cmd.obstacles?.length || speed < .1 || Math.abs(yawRate) < .08 || cmd.rest) return 0;
    // Integrate the rotating velocity over a short arc. Cap the prediction
    // before one sudden change of direction can send a foot behind the hip.
    const theta = clamp(yawRate * t, -.92, .92);
    at.addScaledVector(velocity, -t * theta * theta / 6)
      .addScaledVector(tmp.crossVectors(basisU, velocity), t * theta * (.5 - theta * theta / 24));
    return theta;
  }
  /** Prefer the leg's own sector at landing. Check the swing and all three
   * stages of support, stopping once a candidate cannot beat the best so far. */
  function footholdScore(leg: Leg, cmd: SpiderCommand, foot: V3, threshold = -Infinity) {
    localFoot.copy(foot).applyMatrix4(landFrame);
    const dx = localFoot.x - leg.hip.x, dz = localFoot.z - leg.hip.z, r = Math.hypot(dx, dz);
    const inside = r > NEAREST && r < FARTHEST && Math.abs(wrap(Math.atan2(dx, dz) - leg.azimuthNow)) < SECTOR;
    const penalty = inside ? 0 : .08;
    let low = cmd.obstacles?.length && Math.abs(yawRate) > .1 ? trunkGap(cmd.obstacles, leg.foot, foot, CLEAR_MARGIN) : CLEAR_MARGIN;
    if (cmd.clearance) for (const hip of hips) {
      if (low - penalty <= threshold) break;
      tmp.copy(hip).lerp(foot, Math.max(.96, 1.9 / Math.max(hip.distanceTo(foot), .5)));
      low = Math.min(low, cmd.clearance(hip, tmp));
    }
    return low - penalty;
  }
  function chooseFoothold(leg: Leg, cmd: SpiderCommand, landing: number, stance: number) {
    if (leg.index === 0) cmd.braceFront?.(leg.side, target);
    cmd.surface(target, contact, leg.foot);
    if (cmd.rest) return;
    ideal.copy(target);
    // Build the landing frame and the three hip samples once per lift,
    // shared by every alternative on a crowded stretch of forest floor.
    const theta = forecast(cmd, landing, landCentre);
    landFrame.makeRotationAxis(basisU, -theta);
    landRight.copy(right).applyAxisAngle(basisU, theta);
    shift.copy(landCentre).applyMatrix4(landFrame).negate().add(cmd.anchor);
    landFrame.setPosition(shift).premultiply(toBody);
    hipW.copy(leg.hip).applyMatrix4(body.matrixWorld);
    for (let i = 0; i < hips.length; i++) hips[i].copy(hipW).addScaledVector(velocity, landing + i * stance * .5);
    let best = footholdScore(leg, cmd, contact.point);
    if (best >= CLEAR_MARGIN) return;
    const corner = cmd.obstacles?.length && Math.abs(yawRate) > .08;
    const minSide = .27 + Math.max(0, leg.side * leg.dirX) * .53, trailingHip = hips[2];
    // Try the nearest alternatives first, so a blocked foot barely changes its plan.
    for (const radial of RADIAL_STEPS) for (const angle of ANGLE_STEPS) {
      if (!radial && !angle) continue;
      target.subVectors(ideal, trailingHip).setComponent(1, 0);
      const r = Math.max(.6, target.length() + radial);
      target.normalize().applyAxisAngle(basisU, angle).multiplyScalar(r).add(trailingHip);
      target.y = ideal.y;
      // An inside step can otherwise cross the body as it rotates.
      if (corner) {
        const x = leg.side * tmp.subVectors(target, landCentre).dot(landRight);
        if (x < minSide) target.addScaledVector(landRight, leg.side * (minSide - x));
      }
      cmd.surface(target, trial, leg.foot);
      const value = footholdScore(leg, cmd, trial.point, best + .01);
      if (value > best + .01) { best = value; contact.point.copy(trial.point); contact.normal.copy(trial.normal); }
      if (best >= CLEAR_MARGIN) return;
    }
  }
  function startSwing(leg: Leg, cmd: SpiderCommand, swing: number, stance: number) {
    const lead = swing + stance * .5;
    forecast(cmd, lead, predicted);
    restWorld(leg, predicted, cmd, yawRate * lead, target);
    // Mid-stance is where the leg's room is centred, which is not always its stance point (a rear leg has more room behind).
    if (!cmd.rest) target.addScaledVector(right, leg.dirX * leg.centre * S).addScaledVector(basisF, leg.dirZ * leg.centre * S);
    chooseFoothold(leg, cmd, swing, stance);
    leg.from.copy(leg.foot); leg.fromNormal.copy(leg.normal);
    leg.to.copy(contact.point); leg.toNormal.copy(contact.normal);
    let span = leg.from.distanceTo(leg.to);
    const duration = cmd.reachSpeed ? clamp(span / cmd.reachSpeed, swing, .85) : currentPace < 1.8 ? clamp(span / 7, swing, .9) : swing;
    if (cmd.reachSpeed && duration > swing) {
      // An unhurried reach must aim where the hip will be when it arrives, not when it set off.
      predicted.copy(cmd.anchor).addScaledVector(velocity, duration + stance * .5);
      restWorld(leg, predicted, cmd, yawRate * lead, target);
      if (!cmd.rest) target.addScaledVector(right, leg.dirX * leg.centre * S).addScaledVector(basisF, leg.dirZ * leg.centre * S);
      cmd.surface(target, contact, leg.foot);
      leg.to.copy(contact.point); leg.toNormal.copy(contact.normal);
      span = leg.from.distanceTo(leg.to);
    }
    // Standing still, a step that would land where the foot already is (a trunk leaves it no better place) is
    // not taken: otherwise that leg lifts and sets down again for ever.
    if (resting && span < .32 * K) { leg.pending = false; leg.settled = true; leg.cooldown = 1.5; return false; }
    leg.swinging = true; leg.pending = false; leg.urgent = false; leg.t = 0; leg.duration = duration; leg.cooldown = .4; leg.settled = false;
    if (liftHandler) {
      const e = plantEvent; e.leg = legs.indexOf(leg); e.label = leg.label; e.x = leg.from.x; e.y = leg.from.y; e.z = leg.from.z;
      e.nx = leg.fromNormal.x; e.ny = leg.fromNormal.y; e.nz = leg.fromNormal.z; e.speed = smoothSpeed; liftHandler(e);
    }
    let need = 0;
    // Clear what is underneath, allowing for how low the arc is at each point.
    // Sampled every 12 cm or so: a longer stride must not step over a narrow ridge unseen.
    const samples = Math.max(10, Math.min(48, Math.ceil(span / .07)));
    if (!cmd.rest) for (let i = 1; i < samples; i++) {
      const t = i / samples;
      tmp.lerpVectors(leg.from, leg.to, smoother(t));
      cmd.surface(tmp, trial);
      const above = (trial.point.x - tmp.x) * trial.normal.x + (trial.point.y - tmp.y) * trial.normal.y + (trial.point.z - tmp.z) * trial.normal.z;
      // Fade toe clearance at contact: a constant margin divided by the tiny
      // end-of-swing arc used to force high lifts even on perfectly flat ground.
      const hump = arc(t);
      need = Math.max(need, (above + (above > .01 * K ? .1 * K : .035 * K * hump)) / Math.max(hump, .08));
    }
    // Use actual smoothed body speed, not the requested speed when blocked.
    // Lock the height at lift-off so acceleration cannot pop a foot mid-swing.
    const paceLift = sstep(smoothSpeed, .25, 9);
    const strideLift = sstep(span / K, .15, 2.5);
    const naturalLift = K * (.055 + .34 * paceLift) * (.65 + .35 * strideLift)
      + .012 * K * leg.seedLift * strideLift;
    leg.lift = Math.max(naturalLift, Math.min(need, 1.8 * K));
    return true;
  }
  function placeAll(cmd: SpiderCommand) {
    for (const leg of legs) {
      restWorld(leg, cmd.anchor, cmd, 0, target);
      if (leg.index === 0) cmd.braceFront?.(leg.side, target);
      cmd.surface(target, contact);
      leg.foot.copy(contact.point); leg.normal.copy(contact.normal); leg.from.copy(contact.point); leg.to.copy(contact.point);
      leg.fromNormal.copy(contact.normal); leg.toNormal.copy(contact.normal); leg.swinging = false; leg.pending = false; leg.t = 1; leg.planted = 1; leg.outPlant.copy(leg.outNow);
    }
  }
  return {
    legs,
    get speed() { return smoothSpeed; },
    /** Called the moment a swinging foot lands (not for the first placing of the feet). The event object is reused: read it, do not keep it. */
    onPlant(handler: ((plant: FootPlant) => void) | undefined) { plantHandler = handler; },
    /** Called the moment a planted foot lifts off to swing (the claw leaving the ground). Same reused event object as onPlant. */
    onLift(handler: ((plant: FootPlant) => void) | undefined) { liftHandler = handler; },
    get limitedBy() { return limitedBy; },
    get frequency() { return frequency; },
    /** The fastest the body can travel in a straight line with the legs it has room to swing now, metres per second. */
    get capacity() { return capacity; },
    reset() {
      ready = false; phase = speed = smoothSpeed = yawRate = frequency = currentPace = 0; capacity = 30; wasMoving = false;
      pitch = roll = rise = heave = sprint = 0;
      for (const leg of legs) { leg.pending = false; leg.mark = NaN; leg.poleYaw = leg.lean = leg.leanSide = leg.deflection = 0; leg.upReady = false; leg.settled = false; }
    },
    /**
     * How much of this frame's body motion the planted legs allow, 0 to 1. Steps are planned so that this is 1: it is the
     * safety for what planning cannot see (a shove, a sudden turn). A leg past SOFT slows the body progressively and it
     * stops only at HARD, so the answer changes smoothly from frame to frame instead of snapping to zero.
     */
    movementAllowance(dx: number, dy: number, dz: number, turn: number) {
      if (!ready) return 1;
      let fraction = 1;
      limitedBy = undefined;
      const co = Math.cos(turn), si = Math.sin(turn);
      body.updateWorldMatrix(true, false);
      toBody.copy(body.matrixWorld).invert();
      for (const leg of legs) {
        if (leg.swinging) continue;
        // Measured in the body's own frame, exactly as the lift rule measures it, so the two can never disagree.
        localFoot.copy(leg.foot).applyMatrix4(toBody).sub(leg.hip);
        const before = strain(Math.hypot(localFoot.x, localFoot.z), -localFoot.y), insideBefore = localFoot.x * leg.outPlant.x + localFoot.z * leg.outPlant.z;
        // The body moving by (dx, dy, dz) and turning is the foot moving the other way about it.
        const x = leg.foot.x - root.position.x - dx, z = leg.foot.z - root.position.z - dz;
        localFoot.set(root.position.x + x * co - z * si, leg.foot.y - dy, root.position.z + z * co + x * si).applyMatrix4(toBody).sub(leg.hip);
        const after = strain(Math.hypot(localFoot.x, localFoot.z), -localFoot.y), insideAfter = localFoot.x * leg.outPlant.x + localFoot.z * leg.outPlant.z;
        if (after > SOFT_REACH && after > before + 1e-6) {
          const f = Math.min(clamp((HARD_REACH - after) / (HARD_REACH - SOFT_REACH), 0, 1), clamp((HARD_REACH - before) / (after - before), 0, 1));
          if (f < fraction) { fraction = f; limitedBy = { leg: leg.label, why: 'reach', value: after, pending: leg.pending, cooldown: leg.cooldown }; }
        }
        if (insideAfter < SOFT_INSIDE && insideAfter < insideBefore - 1e-6) {
          const f = Math.min(clamp((insideAfter - HARD_INSIDE) / (SOFT_INSIDE - HARD_INSIDE), 0, 1), clamp((insideBefore - HARD_INSIDE) / (insideBefore - insideAfter), 0, 1));
          if (f < fraction) { fraction = f; limitedBy = { leg: leg.label, why: 'inward', value: insideAfter, pending: leg.pending, cooldown: leg.cooldown }; }
        }
      }
      return fraction;
    },
    /** Lift a planted leg toward a world point, for slow probing. */
    hover(i: number, weight: number, point: V3) { legs[i].hover = weight; legs[i].hoverPoint.copy(point); },
    /** Worst limb clearance this frame, excluding the claw that must touch. */
    minimumClearance() { return legs.reduce((v, l) => Math.min(v, l.clear), Infinity); },
    update(dt: number, time: number, cmd: SpiderCommand) {
      // Keep contact and IK integration steady through a slow rendered frame.
      // Normal 60 Hz frames perform one solve, with no extra surface queries.
      if (ready && dt > 1 / 40) {
        const steps = Math.ceil(dt * 40), step = dt / steps;
        stepFrom.copy(prevAnchor); stepTo.copy(cmd.anchor);
        forwardFrom.copy(basisF); forwardTo.copy(cmd.forward);
        upFrom.copy(prevUp); upTo.copy(cmd.up);
        for (let i = 1; i <= steps; i++) {
          const blend = i / steps;
          cmd.anchor.lerpVectors(stepFrom, stepTo, blend);
          cmd.forward.lerpVectors(forwardFrom, forwardTo, blend).normalize();
          cmd.up.lerpVectors(upFrom, upTo, blend).normalize();
          this.update(step, time - dt + step * i, cmd);
        }
        cmd.anchor.copy(stepTo); cmd.forward.copy(forwardTo); cmd.up.copy(upTo);
        return;
      }
      if (!ready) tiltUp.copy(cmd.up).normalize();
      else if ((cmd.follow ?? 0) > 0) tiltUp.lerp(surfaceUp(fitUp), 1 - Math.exp(-dt / TILT_TAU)).normalize();   // exponential in time: 30 and 144 fps arrive together
      else tiltUp.copy(cmd.up).normalize();
      prevUp.copy(cmd.up);
      setFrame(cmd);
      if (!ready) { poseStance(cmd); placeAll(cmd); if ((cmd.follow ?? 0) > 0) { tiltUp.copy(surfaceUp(fitUp)); setFrame(cmd); } prevAnchor.copy(cmd.anchor); ready = true; prevForwardAngle = Math.atan2(basisF.x, basisF.z); frequency = 0; }
      dt = Math.max(dt, 1e-4);
      velocity.subVectors(cmd.anchor, prevAnchor).divideScalar(dt);
      prevAnchor.copy(cmd.anchor);
      speed = velocity.length();
      smoothSpeed = damp(smoothSpeed, speed, 10, dt);
      const plannedPace = Math.max(speed, cmd.pace ?? 0);
      if (plannedPace > speed) {
        if (speed > .05) velocity.multiplyScalar(plannedPace / speed);
        else velocity.copy(basisF).multiplyScalar(plannedPace);
      }
      const angle = Math.atan2(basisF.x, basisF.z), turn = wrap(angle - prevForwardAngle);
      prevForwardAngle = angle;
      yawRate = damp(yawRate, Math.abs(basisU.y) > .6 ? turn / dt : 0, 8, dt);

      // Scale: long, slow strides at speed. Each foot covers ground, not vibrates.
      const pace = Math.max(plannedPace, smoothSpeed);
      currentPace = pace;
      sprint = damp(sprint, sstep(pace, 1.4, 6.5), 5, dt);
      const moving = smoothSpeed > .14 || speed > .3 || Math.abs(yawRate) > .3;
      resting = !moving;
      if (moving) for (const leg of legs) leg.settled = false;

      // What the ground does under each leg: the body's own travel, plus its turning about the thorax. A leg on the outside
      // of a turn is carried faster than the body moves, and it is the fastest-carried leg that sets the rhythm.
      poseStance(cmd);
      const planned = !cmd.rest, vx = velocity.dot(right), vz = velocity.dot(basisF);
      let carried = pace;
      for (const leg of legs) {
        const lx = vx + yawRate * leg.restNow.z * S, lz = vz - yawRate * leg.restNow.x * S, l = Math.hypot(lx, lz);
        leg.drive = Math.max(l, 0);
        if (l > .05) { leg.dirX = lx / l; leg.dirZ = lz / l; } else { leg.dirX = 0; leg.dirZ = 1; }
        carried = Math.max(carried, l);
      }
      // Stride and duty as measured on running spiders (spider-rhythm.ts): faster by stepping faster more than longer.
      const run = runShare(carried);
      const stride = strideAt(run);
      const duty = dutyAt(carried);
      // Each leg carries its foot `travel` metres back under the body per step. The stride asks for stride * duty; a leg
      // with less room than that (a tall ride, a turn that sweeps it sideways) takes shorter, quicker steps instead of
      // running out of leg.
      const hipLift = (cmd.ride - (cmd.crouch ?? 0)) / S - 1.9, travel = stride * duty;
      let wanted = 0, limit = 30;
      for (const leg of legs) {
        if (planned) legWindow(leg, hipLift); else { leg.windowLo = -4; leg.windowHi = 4; }
        const room = (leg.windowHi - leg.windowLo) * S * WINDOW_USE;
        wanted = Math.max(wanted, leg.drive * duty / Math.max(.05, Math.min(travel, room)));
        limit = Math.min(limit, MAX_STEP_RATE * Math.max(.05, Math.min(3.4 * .5, room)) / .5);
      }
      capacity = limit;
      wanted = moving ? clamp(wanted, .5, MAX_STEP_RATE) : 0;
      // Setting off, the first tetrapod steps at once rather than after most of a cycle.
      if (moving && !wasMoving) { phase = Math.ceil(phase) + duty - .01; for (const leg of legs) leg.mark = NaN; }
      wasMoving = moving;
      frequency = damp(frequency, wanted, wanted > frequency ? 16 : 5, dt);
      const beat = Math.max(frequency, .45);
      const stance = duty / beat, swing = clamp((1 - duty) / beat * .94, lerp(.16, .085, sstep(pace, 5, 13)), lerp(.5, .28, sstep(pace, .8, 6)));
      for (const leg of legs) {
        // Sit the step in the middle of the leg's room when it fits about the stance point, else as near to it as fits.
        const used = leg.drive * stance / S, room = leg.windowHi - leg.windowLo, slack = room - used;
        if (slack <= 0) leg.centre = (leg.windowLo + leg.windowHi) / 2;
        else { const margin = Math.min(slack / 2, .12 * room); leg.centre = clamp(0, leg.windowLo + used / 2 + margin, leg.windowHi - used / 2 - margin); }
      }
      const previous = phase;
      phase += frequency * dt;
      wander.advance(frequency * dt);

      root.position.copy(cmd.anchor);
      root.updateMatrixWorld(true);
      body.updateWorldMatrix(true, false);
      toBody.copy(body.matrixWorld).invert();
      for (const leg of legs) leg.cooldown -= dt;
      // The rhythm calls each leg. A call that finds the foot in the air, or only just down, is passed over.
      for (const leg of legs) {
        // The tetrapods half a cycle apart, a short wave from the back legs forward within each, one side a little behind, and the
        // scatter: each leg a little early or late, the front pair drifting against the hind (spider-rhythm.ts).
        const shift_ = legShift(leg.index, leg.side, run, wander);
        const b = fract(phase + shift_);
        leg.phase = b;
        if (!leg.swinging) leg.planted += dt;
        const at = phase + shift_ - duty, from = Number.isNaN(leg.mark) ? previous + shift_ - duty : leg.mark;
        if (frequency > .05 && Math.floor(from) < Math.floor(at)) {
          if (!leg.swinging && leg.planted > stance * .25) leg.pending = true;
          wander.kick(leg.index, leg.side);
        }
        leg.mark = Math.max(from, at);
      }
      let airborne = legs.filter(l => l.swinging).length;
      due.length = 0;
      for (const leg of legs) {
        if (leg.swinging || leg.hover > .01) continue;
        localFoot.copy(leg.foot).applyMatrix4(toBody).sub(leg.hip);
        // Judged a frame and a half ahead, so a fast body cannot carry a leg from fine to overstretched between two looks.
        const ahead = leg.drive * dt * 1.5 / S;
        localFoot.x -= leg.dirX * ahead; localFoot.z -= leg.dirZ * ahead;
        const stretch = strain(Math.hypot(localFoot.x, localFoot.z), -localFoot.y), inside = localFoot.x * leg.outPlant.x + localFoot.z * leg.outPlant.z;
        leg.urgent = stretch > URGENT_REACH || inside < URGENT_INSIDE;
        let lift = leg.pending || leg.urgent;
        if (!lift && airborne < 4 && !neighbourSwinging(leg) && leg.cooldown <= 0 && cmd.clearance && !cmd.rest && leg.clear < 1) {
          // Look a moment ahead: step before the moving body drags this limb into a trunk.
          hipW.copy(leg.hip).applyMatrix4(body.matrixWorld).addScaledVector(velocity, .28);
          lift = cmd.clearance(hipW, tmp.copy(hipW).lerp(leg.foot, .96)) < .14;
        }
        if (lift) { leg.liftPriority = (leg.urgent ? 2 : 0) + stretch + (leg.pending ? .08 : 0) + Math.max(0, URGENT_INSIDE - inside); due.push(leg); }
      }
      // The most stretched leg steps first. Four in the air is the rule; a leg that cannot wait may join them, down to two on the ground.
      due.sort(liftOrder);
      for (const leg of due) {
        if (airborne >= (leg.urgent ? 6 : 4)) continue;
        if (startSwing(leg, cmd, swing, stance)) airborne++;
      }
      // Coming to rest: settle slowly, one foot at a time, and only if it needs to.
      if (!moving) {
        nextIdleStep -= dt;
        if (nextIdleStep <= 0 && !legs.some(l => l.swinging)) {
          for (let i = 0; i < legs.length; i++) {
            const leg = legs[idleOrder[(idleCursor + i) % legs.length]];
            if (leg.hover > .01 || leg.settled) continue;
            restWorld(leg, cmd.anchor, cmd, 0, target);
            if (target.distanceTo(leg.foot) > .55 * K) {
              if (!startSwing(leg, cmd, .42, .3)) continue;   // nowhere better to stand: leave it, try the next leg
              idleCursor = (idleCursor + i + 1) % legs.length; nextIdleStep = .12;
              break;
            } else leg.settled = true;
          }
        }
      }
      for (const leg of legs) {
        if (!leg.swinging) continue;
        if (pace > 1.8) leg.duration = damp(leg.duration, Math.min(leg.duration, swing), 10, dt);
        leg.t = Math.min(1, leg.t + dt / leg.duration);
        const t = leg.t;
        if (cmd.swingPath) cmd.swingPath(leg.from, leg.to, smoother(t), leg.foot);
        else leg.foot.lerpVectors(leg.from, leg.to, smoother(t));
        // Turn the claw at a steady angular rate, even between opposite sides of a trunk.
        turn_.setFromUnitVectors(leg.fromNormal, leg.toNormal);
        leg.normal.copy(leg.fromNormal).applyQuaternion(none.identity().slerp(turn_, smoother(t))).addScaledVector(basisU, .35 * Math.sin(Math.PI * t)).normalize();
        leg.foot.addScaledVector(leg.normal, leg.lift * arc(t));
        if (t === 1) {
          // A body slowed by another support foot can arrive short of the
          // predicted landing. Plant within reach once, then lock that contact.
          hipW.copy(leg.hip).applyMatrix4(body.matrixWorld);
          const dx = leg.to.x - hipW.x, dz = leg.to.z - hipW.z, horizontal = Math.hypot(dx, dz);
          const reach = LEG_MAX_TARSAL * S * .94, height = hipW.y - leg.to.y;
          const available = Math.sqrt(Math.max(.25, reach * reach - height * height));
          if (horizontal > available) {
            target.set(hipW.x + dx * available / horizontal, leg.to.y, hipW.z + dz * available / horizontal);
            cmd.surface(target, contact, leg.foot);
            leg.to.copy(contact.point); leg.toNormal.copy(contact.normal);
          }
          leg.foot.copy(leg.to); leg.normal.copy(leg.toNormal); leg.swinging = false; leg.planted = 0; leg.outPlant.copy(leg.outNow);
          if (plantHandler) {
            const e = plantEvent; e.leg = legs.indexOf(leg); e.label = leg.label; e.x = leg.foot.x; e.y = leg.foot.y; e.z = leg.foot.z;
            e.nx = leg.normal.x; e.ny = leg.normal.y; e.nz = leg.normal.z; e.speed = smoothSpeed; plantHandler(e);
          }
        }
      }

      // The thorax rides the average of where its feet are and are going.
      invRoot.copy(root.quaternion).invert();
      let front = 0, rear = 0, left = 0, rightH = 0, frontN = 0, rearN = 0, avg = 0;
      for (const leg of legs) {
        localFoot.copy(leg.swinging ? leg.to : leg.foot).sub(root.position).applyQuaternion(invRoot);
        const y = localFoot.y; avg += y;
        if (leg.index < 2) { front += y; frontN++; } else { rear += y; rearN++; }
        if (leg.side < 0) left += y; else rightH += y;
      }
      avg /= legs.length;
      pitch = damp(pitch, clamp(Math.atan2(front / frontN - rear / rearN, 3.4 * S), -.3, .3), 3.5, dt);
      roll = damp(roll, clamp(Math.atan2(rightH / 4 - left / 4, 5 * S), -.2, .2), 3.5, dt);
      rise = damp(rise, avg, 4.5, dt);
      heave = damp(heave, Math.sin(phase * Math.PI * 4) * (.4 + run * .6) * sstep(frequency, .3, 1), 14, dt);
      const breath = Math.sin(time * 1.1) * .007 * (1 - run);
      body.rotation.set(-pitch + run * .035, 0, -roll + heave * .006, 'YXZ');
      // The thorax tilts about its own middle, between the hips. Tilting it about the ground underneath swung the whole
      // body fore and aft (and side to side) by most of a metre every time the slope under the feet changed.
      pivot.copy(PIVOT).applyEuler(body.rotation);
      body.position.set(PIVOT.x - pivot.x, (cmd.ride - 1.9 * S + rise + heave * .018 * S + breath - (cmd.crouch ?? 0)) / S + PIVOT.y - pivot.y, PIVOT.z - pivot.z);
      root.updateMatrixWorld(true);
      body.updateWorldMatrix(true, false);
      worldQ.copy(body.getWorldQuaternion(bodyQ)).invert();
      // One inverse serves all eight feet and all nearby trunks.
      toBody.copy(body.matrixWorld).invert();

      for (let i = 0; i < legs.length; i++) {
        const leg = legs[i];
        rendered.copy(leg.foot);
        if (leg.hover > 0) rendered.lerp(leg.hoverPoint, leg.hover * leg.hoverAllowed);
        rendered.addScaledVector(leg.normal, -CLAW_SINK * (leg.swinging ? 1 - arc(leg.t) : 1));
        leg.tip.copy(rendered);
        localFoot.copy(rendered).applyMatrix4(toBody);
        localUp.copy(leg.normal).applyQuaternion(worldQ).normalize();
        previousKnee.copy(leg.upReady ? leg.joints.knee : leg.hip);
        // The claw is the lightest bone: filter its aim so a landing cannot flick it.
        if (!leg.upReady) { leg.smoothUp.copy(localUp); leg.upReady = true; }
        leg.smoothUp.lerp(localUp, 1 - Math.exp(-24 * dt)).normalize();
        localUp.copy(leg.smoothUp);
        kneePole(leg, localFoot, leg.swinging ? arc(leg.t) : 0, cmd, dt, pole);
        leanAround(leg, localFoot, cmd, dt);
        if (Math.abs(leg.lean) > 1e-3) {
          tmp.subVectors(localFoot, leg.hip).normalize();
          pole.sub(leg.hip).applyAxisAngle(tmp, leg.lean).add(leg.hip);
        }
        leg.pole.copy(pole);
        solveSpiderLeg(leg.hip, localFoot, pole, localUp, leg.joints);
        // If a foot ever gets out of reach, draw it in rather than let the chain break apart.
        leg.reachRatio = leg.hip.distanceTo(leg.joints.tarsal) / LEG_MAX_TARSAL;
        if (leg.reachRatio > .995) {
          localFoot.lerp(leg.hip, 1 - .99 / leg.reachRatio);
          solveSpiderLeg(leg.hip, localFoot, pole, localUp, leg.joints);
          leg.tip.copy(localFoot); body.localToWorld(leg.tip);
        }
        const clear = clearFoldedLimb(leg, cmd, dt);
        leg.clear = clear;
        leg.hoverAllowed = damp(leg.hoverAllowed, clear < CLEAR_MARGIN ? 0 : 1, clear < CLEAR_MARGIN ? 12 : 2, dt);
        rig.setLeg(i, leg.hip, leg.joints, localFoot);
      }
    },
  };
}
export type SpiderGait = ReturnType<typeof createSpiderGait>;
