/**
 * How the player moves on foot: a small pure model (no three.js, no DOM) that the engine steps once a frame
 * (game/core/engine.ts) and that the playtest bots share (tools/playtest/bot.mjs, walk.mjs), so a bot has exactly the
 * legs a player has. The engine still owns the keys, the collision (sim/world/collision.ts) and the falling.
 *
 * The rules, in plain words:
 *  - Full speed forwards and on the forward diagonals, a little less sideways, less again backwards. Only a sprint that
 *    points mostly forwards is a sprint.
 *  - Uphill costs speed, downhill gives a little back. Stairs, decks and floors are level, whatever lies under them.
 *  - Speed is never switched: it eases towards what the keys ask, quickly into and out of a walk, slower for a sprint.
 *    In the air there is little to push against, so momentum is kept.
 *  - A jump pressed just before landing, or just after stepping off an edge, still happens.
 *  - A hard landing costs speed for a moment, and nobody stands up into a ceiling.
 */
import { characterSupportAt, solidContact, type createCollisionWorld } from '../world/collision';
import { gaitSpeed, STAMINA } from './stamina';

export const LOCOMOTION = {
  /** Metres a second. The walk and the sprint are the stamina model's (stamina.ts). */
  crouchSpeed: .95,
  carrySpeed: 1.65,
  /** Off the trails, where the ground cover's exclusion is under `offTrailBelow`, the cover gives soft resistance. */
  offTrail: .88,
  offTrailBelow: .25,
  /** Shares of the forward speed straight sideways and straight back. */
  sideways: .9,
  backwards: .75,
  /** A sprint needs more than this share of the input pointing forwards: within 60 degrees of straight ahead. */
  sprintForward: .5,
  /** Slope is rise over run across `slopeSpan` metres along the way walked, the span moveCharacter measures over. */
  uphillCost: .3,
  downhillGain: .06,
  slopeFrom: .08,
  slopeFull: .7,
  slopeSpan: .7,
  /**
   * Time constants of the exponential easing, seconds: after one, 1/e of the difference is left. The sprint's are short because the breath
   * model (stamina.ts) already ramps the wanted speed over .25 s in and .4 s out: at .26 and .17 a sprint took .9 s to arrive and coasted .94 m.
   */
  walkStart: .13,
  sprintStart: .13,
  walkStop: .09,
  sprintStop: .1,
  sprintTurn: .15,
  /** Share of the ground's steering there is in the air. */
  airControl: .15,
  jumpSpeed: 4.3,
  gravity: 12,
  /** Seconds a press waits for the ground, and seconds after stepping off an edge in which a press still counts. */
  jumpBuffer: .12,
  coyote: .1,
  /** A fall faster than `hardLanding` m/s (a jump lands at 4.3) leaves `landingShare` of the speed, won back over `landingRecovery` seconds. */
  hardLanding: 6,
  landingShare: .6,
  landingRecovery: .45,
  standHeight: 1.69,
  crouchHeight: 1.05,
  bodyRadius: .24,
} as const;

type Solids = Pick<ReturnType<typeof createCollisionWorld>, 'nearby'>;
type Point = { x: number; y: number; z: number };
type Flat = { x: number; z: number };

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (t: number) => { const c = clamp01(t); return c * c * (3 - 2 * c); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** 0 at a walk or slower, 1 at a full sprint: which of the two time constants a speed has. */
const sprintness = (speed: number) => clamp01((speed - STAMINA.walkSpeed) / (STAMINA.sprintSpeed - STAMINA.walkSpeed));

/** Share of the forward speed for this input (x to the right, z forwards), blended by the angle from straight ahead. */
export function directionFactor(x: number, z: number): number {
  if (!x && !z) return 1;
  const angle = Math.atan2(Math.abs(x), z), eighth = Math.PI / 4;
  if (angle <= 2 * eighth) return mix(1, LOCOMOTION.sideways, smooth((angle - eighth) / eighth));
  return mix(LOCOMOTION.sideways, LOCOMOTION.backwards, smooth((angle - 2 * eighth) / (2 * eighth)));
}

/** Whether a sprint asked for with this input is one. Sideways and backwards the wish counts as walking. */
export function sprintsToward(x: number, z: number): boolean {
  const length = Math.hypot(x, z);
  return length > 0 && z / length > LOCOMOTION.sprintForward;
}

/** Share of speed on this gradient, positive uphill: nothing under .08, the whole cost or gain by .7. */
export function slopeFactor(gradient: number): number {
  const steep = smooth((Math.abs(gradient) - LOCOMOTION.slopeFrom) / (LOCOMOTION.slopeFull - LOCOMOTION.slopeFrom));
  return gradient > 0 ? 1 - LOCOMOTION.uphillCost * steep : 1 + LOCOMOTION.downhillGain * steep;
}

/** The slope share for someone at `at` setting out along (dirX, dirZ) in the world. */
export function slopeAlong(world: Solids, at: Point, dirX: number, dirZ: number, ground: (x: number, z: number) => number): number {
  const length = Math.hypot(dirX, dirZ);
  if (!(length > 0)) return 1;
  // Held up by a collider (stair, deck, floor), the terrain underneath says nothing about the walk. The sole is moveCharacter's.
  if (characterSupportAt(at.x, at.z, at.y, ground, world, LOCOMOTION.bodyRadius * .9) > ground(at.x, at.z) + .02) return 1;
  const x = dirX / length * LOCOMOTION.slopeSpan / 2, z = dirZ / length * LOCOMOTION.slopeSpan / 2;
  return slopeFactor((ground(at.x + x, at.z + z) - ground(at.x - x, at.z - z)) / LOCOMOTION.slopeSpan);
}

/** The speed to ease towards, on the flat unless told otherwise. `blend` is the stamina model's, `cover` the vegetation exclusion underfoot. */
export function targetSpeed(o: {
  blend: number; inputX: number; inputZ: number; cover: number;
  crouching?: boolean; carrying?: boolean; wade?: number; slope?: number; recovery?: number;
}): number {
  const pace = o.carrying ? LOCOMOTION.carrySpeed : o.crouching ? LOCOMOTION.crouchSpeed : gaitSpeed(o.blend);
  return pace * (o.wade ?? 1) * (o.cover < LOCOMOTION.offTrailBelow ? LOCOMOTION.offTrail : 1) *
    directionFactor(o.inputX, o.inputZ) * (o.slope ?? 1) * (o.recovery ?? 1);
}

/** The lowest underside between heights `from` and `to` that the body's circle is under: the jump's ceiling and the room to stand. */
export function lowestCeiling(world: Solids, x: number, z: number, from: number, to: number, radius: number = LOCOMOTION.bodyRadius): number | undefined {
  let lowest: number | undefined;
  for (const c of world.nearby(x, z, radius)) {
    // A slanted capsule's envelope starts at its low end; its underside here is below its centre line here.
    const middle = c.heightAt?.(x, z);
    const under = middle === undefined ? c.minY : middle - (c.kind === 'capsule' ? c.radius : Math.max(c.halfX, c.halfZ));
    if (under >= from && under < to && (lowest === undefined || under < lowest) && solidContact(c, x, z, radius).depth > 0) lowest = under;
  }
  return lowest;
}

/** Whether a crouched body with its feet at `at` could stand up. */
export const roomToStand = (world: Solids, at: Point) =>
  lowestCeiling(world, at.x, at.z, at.y + LOCOMOTION.crouchHeight - .02, at.y + LOCOMOTION.standHeight) === undefined;

export function createLocomotion() {
  // `slowFrom` is the speed the present slow-down began at, which picks its time constant; 0 while not slowing.
  let slowFrom = 0, buffer = 0, grace = 0, landed = Infinity, crouched = false;
  return {
    /**
     * Ease `velocity` towards the wanted one over `dt` seconds and return how far that carries the body. The distance is
     * the integral of the easing, not speed times dt, so it comes out the same at any frame rate.
     */
    steer(velocity: Flat, wantX: number, wantZ: number, dt: number, airborne = false): Flat {
      if (!(dt > 0)) return { x: 0, z: 0 };
      const speed = Math.hypot(velocity.x, velocity.z), want = Math.hypot(wantX, wantZ);
      // In the air with nothing asked there is nothing to brake against.
      if (airborne && want === 0) return { x: velocity.x * dt, z: velocity.z * dt };
      if (want < speed - .01) slowFrom ||= speed; else slowFrom = 0;
      let tau = slowFrom ? mix(LOCOMOTION.walkStop, LOCOMOTION.sprintStop, sprintness(slowFrom))
        : mix(LOCOMOTION.walkStart, LOCOMOTION.sprintStart, sprintness(want));
      if (want > 0 && speed > 0) {
        // Changing direction has its own pace, weighed in as the angle opens (wholly by 22.5 degrees) and as there is momentum to turn.
        const angle = Math.abs(Math.atan2(velocity.x * wantZ - velocity.z * wantX, velocity.x * wantX + velocity.z * wantZ));
        const turning = smooth(angle / (Math.PI / 8)) * smooth((speed - .2) / .6);
        // The faster of the two, so the dip in speed halfway round a sprinting turn does not quicken it.
        tau = mix(tau, mix(LOCOMOTION.walkStart, LOCOMOTION.sprintTurn, sprintness(Math.max(speed, want))), turning);
      }
      if (airborne) tau /= LOCOMOTION.airControl;
      const keep = Math.exp(-dt / tau), lag = tau * (1 - keep), offX = velocity.x - wantX, offZ = velocity.z - wantZ;
      velocity.x = wantX + offX * keep; velocity.z = wantZ + offZ * keep;
      return { x: wantX * dt + offX * lag, z: wantZ * dt + offZ * lag };
    },
    /** The jump key went down. It waits a moment for the ground (`jump`). */
    pressJump() { buffer = LOCOMOTION.jumpBuffer; },
    /** Forget a waiting press and the edge's grace: ladders, hides, menus. */
    clearJump() { buffer = grace = 0; },
    /** Once a frame: whether a jump starts now. `grounded` is standing on something, `allowed` is not crouched, swimming or held. */
    jump(dt: number, grounded: boolean, allowed: boolean): boolean {
      if (!(dt > 0)) return false;
      grace = grounded ? LOCOMOTION.coyote : grace - dt;
      // The hair's breadth keeps a rounding leftover from counting as one more frame.
      const go = allowed && buffer > 1e-6 && grace > 1e-6;
      buffer -= dt;
      if (go) buffer = grace = 0;
      return go;
    },
    /** Touching down at `fallSpeed` m/s. A hard landing takes its share of the speed at once. */
    land(velocity: Flat, fallSpeed: number): boolean {
      if (!(fallSpeed > LOCOMOTION.hardLanding)) return false;
      velocity.x *= LOCOMOTION.landingShare; velocity.z *= LOCOMOTION.landingShare; landed = 0;
      return true;
    },
    /** Share of speed still to be had after a hard landing, 1 otherwise. Call once a frame; it runs the recovery. */
    recovery(dt: number): number {
      if (landed >= LOCOMOTION.landingRecovery) return 1;
      // Taken at the middle of the frame, so the ground lost is the same at any frame rate.
      const share = mix(LOCOMOTION.landingShare, 1, smooth((landed + dt / 2) / LOCOMOTION.landingRecovery));
      landed += Math.max(0, dt);
      return share;
    },
    /** Whether the body is crouched: asked to be, or it was and there is no room to stand up. `allowed` false ends it (ladder, bike). */
    stance(world: Solids, at: Point, wants: boolean, allowed: boolean): boolean {
      crouched = allowed && (wants || crouched && !roomToStand(world, at));
      return crouched;
    },
    /** After a teleport, waking or a catch: standing still, nothing remembered. */
    reset() { slowFrom = buffer = grace = 0; landed = Infinity; crouched = false; },
  };
}

export type Locomotion = ReturnType<typeof createLocomotion>;
