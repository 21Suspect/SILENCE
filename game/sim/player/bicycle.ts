/**
 * The bicycle's rules (docs/game-design.md, "The whole island, and getting across it"). Pure: no world, no renderer. The engine
 * (wave 2) feeds it the key state and the ground under the wheels (surfaceAt in game/sim/world/surface.ts), moves the player by
 * the `speed` and `heading` it returns, and emits the `noise` it returns on the noise stream.
 *
 * In plain words:
 *  - Speeds scale with the sprint pace. Roads are fastest, paths are quieter than rough ground, and entering water forces a dismount.
 *  - Speed eases under power, coasting and braking. On leaving the road the bicycle sheds excess speed gradually.
 *  - Steering responds more slowly at speed and never turns the bike while standing still.
 *  - Backing up, for getting off a trunk or out of a corner: hold the brake at a standstill and, after a beat, the bicycle rolls
 *    backward at about two thirds of a walk. Pedalling stops it first, then rides on. It steers as a car does in reverse: the nose
 *    swings away from the way the bars are turned (`reverseSteer`). The rolling noise is the forward noise at that speed.
 *  - No sprint, crouch or jump while riding.
 *  - Noise: a repeating noise once a second while rolling: NOISE.bicyclePath (7 m) on road and path, NOISE.bicycleRough (45 m) off
 *    them. Loaded, the rack rattles: NOISE.loadedBicyclePath (25 m, "instead of 8") on road and path; off them the wheels' 45 m
 *    already drowns the rattle (NOISE.rattle is 25 m), so the louder of the two is used. Those are the figures at a ride's pace
 *    (`noiseSpeed`, a sprint); slower, the same noise scales down with speed to `noiseFloor` of it, so a crawl, a start or backing
 *    out of a thicket is not as loud as a full-speed ride. The bell is NOISE.bell (70 m), one ring per press, 1.5 s apart (a ring
 *    that is still sounding cannot be rung over).
 *  - A heavy part strapped to the rack slows the bicycle to x0.8. The part stays in the player's inventory. Dismounting or
 *    walking out of reach of a parked rack puts it back in the hand.
 *  - The bicycle does not move itself: the engine owns the position (collision, terrain). It tells the bicycle where it is with
 *    `place`, and `home()` puts it back at the cabin when the player wakes by the bed.
 */
import { STAMINA } from './stamina';
import { NOISE } from '../noise/noise-scale';
import type { Surface } from '../world/surface';

export type BicycleTuning = {
  /** Top speed (m/s) on the road, on a path, and off them. */
  roadSpeed: number;
  pathSpeed: number;
  roughSpeed: number;
  /** Speed multiplier with a heavy part strapped on. */
  loadedFactor: number;
  accel: number; coastDrag: number; brakeDecel: number; excessDecel: number;
  /** Turn rate (rad/s) at a crawl; the rate is turnRate / (1 + speed * turnSlowing). */
  turnRate: number; turnSlowing: number;
  /** Speed (m/s) at which steering is fully effective; below it the turn is scaled down to nothing at a standstill. */
  steerSpeed: number;
  /** Below this (m/s) the bicycle is standing, and makes no noise. */
  movingSpeed: number;
  /** Seconds between the repeats of the rolling noise, and between bell rings. */
  rollInterval: number; bellCooldown: number;
  /** The speed (m/s) from which the rolling noise is at its full figure, and the share of it left at the slowest roll. Between the
   * two it follows the speed in a straight line. */
  noiseSpeed: number; noiseFloor: number;
  /** How close (m) the player must be to mount. */
  reach: number;
  /** Backing up: the top speed (m/s), how fast it gathers it, how fast it stops when the brake is let go, and how long (s)
   * the brake is held at a standstill before the bicycle starts to roll back. */
  reverseSpeed: number; reverseAccel: number; reverseStop: number; reverseDelay: number;
  /** Which way the bars turn the bicycle while it backs up: -1 as a car does (the nose swings away from the bars), 1 as forward. */
  reverseSteer: number;
};

export const BICYCLE: Readonly<BicycleTuning> = {
  // Faster than running everywhere it can go, or there is no reason to fetch it: in play the first numbers (5.4 on tracks, 2.2 off
  // them) were slower than a sprint (5.6). On the road it is half again a sprint (30 km/h), on a path a little less, and through the
  // trees just over a sprint (and it costs no stamina). The Listener's charge (twice a sprint, 11.2) still outruns it.
  roadSpeed: 1.5 * STAMINA.sprintSpeed,
  pathSpeed: 1.25 * STAMINA.sprintSpeed,
  roughSpeed: 1.04 * STAMINA.sprintSpeed,
  loadedFactor: .8,
  accel: 2.6, coastDrag: 1.2, brakeDecel: 8.5, excessDecel: 5,
  turnRate: 2.2, turnSlowing: .49,
  steerSpeed: .8,
  movingSpeed: .5,
  rollInterval: 1, bellCooldown: 1.5,
  // Full noise from a sprint's pace, which any ride on the flat passes in its third second; a crawl keeps a quarter of it.
  noiseSpeed: STAMINA.sprintSpeed, noiseFloor: .25,
  reach: 2,
  // Slower than a walk (1.8 m/s): it is for getting unstuck, not for getting away.
  reverseSpeed: .75 * STAMINA.walkSpeed, reverseAccel: 2.4, reverseStop: 6, reverseDelay: .2,
  reverseSteer: -1,
};

// Facing out from the left of the cabin steps. The row leaves the approach to
// the door (x = -.7) and the board (x = -5.7) free on every rotated layout.
const BAYS: [number,number][] = [[-1.74,6.9],[-2.73,7.04],[-3.72,6.94],[-4.71,7.04]];
export const cabinBikeBay = (slot: number) => BAYS[slot] ?? BAYS[0];

export type BicycleInput = { throttle: number; brake: number; steer: number };
export type BicycleEvent = 'dismounted-water' | 'started' | 'stopped';
export type BicycleResult = {
  mounted: boolean;
  /** m/s, never negative: along `heading`, or against it while `reversing`. */
  speed: number;
  /** Backing up: the bicycle rolls opposite to the way it faces. */
  reversing: boolean;
  /** Radians. A positive steer raises it; the caller maps it onto the player's yaw. */
  heading: number;
  /** The loudness to emit this frame (a noise event's `loudness`), or 0: the rolling noise on its once-a-second frame. */
  noise: number;
  /** The loudness of the rolling now, continuously (0 when standing), for anything that wants to show or compare it. */
  loudness: number;
  events: BicycleEvent[];
};
export type RideAction = 'sprint' | 'crouch' | 'jump';
export type Point = { x: number; z: number };

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const MAX_STEP = .1;
const onTrack = (s: Surface) => s === 'road' || s === 'path';

export function createBicycle(home: Point, tuning: BicycleTuning = BICYCLE) {
  let mounted = false, speed = 0, heading = 0, rollTimer = 0, bellWait = 0, load: string | null = null;
  let loadId: string | undefined;
  /** Rolling backward (speed is still the size of it), and how long the brake has been held at a standstill. */
  let reversing = false, standing = 0;
  const pos = { x: home.x, z: home.z };
  const homePos = { x: home.x, z: home.z };
  const topSpeed = (surface: Surface) => (surface === 'road' ? tuning.roadSpeed : surface === 'path' ? tuning.pathSpeed : tuning.roughSpeed) * (load ? tuning.loadedFactor : 1);
  const rolling = (surface: Surface) => {
    if (!mounted || speed < tuning.movingSpeed) return 0;
    // The ground and the load decide the figure at a ride's pace; the speed scales it down from there.
    const full = onTrack(surface) ? (load ? NOISE.loadedBicyclePath : NOISE.bicyclePath) : load ? Math.max(NOISE.bicycleRough, NOISE.rattle) : NOISE.bicycleRough;
    return full * clamp(speed / tuning.noiseSpeed, tuning.noiseFloor, 1);
  };
  const self = {
    /** Whether the player, standing at `at`, may get on: within reach, not in water, not on a ladder, not already riding. */
    canMount(at: Point, surface: Surface, onLadder = false) {
      return !mounted && !onLadder && surface !== 'water' && Math.hypot(at.x - pos.x, at.z - pos.z) <= tuning.reach;
    },
    /** Get on if allowed; the bicycle takes the player's place and facing. */
    mount(at: Point, surface: Surface, yaw: number, onLadder = false) {
      if (!self.canMount(at, surface, onLadder)) return false;
      mounted = true; speed = 0; reversing = false; standing = 0; heading = yaw; rollTimer = 0; pos.x = at.x; pos.z = at.z;
      return true;
    },
    /** Dismounting is always allowed, even at speed (the engine decides what a fall costs); the bicycle stays where it stands. */
    canDismount() { return mounted; },
    dismount() { if (!mounted) return false; mounted = false; speed = 0; reversing = false; standing = 0; self.unstrap(); return true; },
    /** What the player may do now: no sprint, crouch or jump on a bicycle; everything on foot. */
    allows(action: RideAction) { return !mounted && action.length > 0; },
    get mounted() { return mounted; },
    /** The engine's own position of the bicycle (it follows the player while ridden). */
    place(x: number, z: number) { pos.x = x; pos.z = z; },
    get position(): Readonly<Point> { return pos; },
    /** Waking by the bed: the bicycle is back at the cabin, unmounted, unloaded and standing. */
    home(): Readonly<Point> {
      pos.x = homePos.x; pos.z = homePos.z; mounted = false; speed = 0; reversing = false; standing = 0; self.unstrap(); rollTimer = 0; bellWait = 0;
      return homePos;
    },
    /** Move the cabin spot (the caller knows where the cabin is). */
    setHome(x: number, z: number) { homePos.x = x; homePos.z = z; },
    /** The engine found the way blocked (a wall, a trunk): the bicycle cannot be going faster than it actually moved. */
    limitSpeed(v: number) { if (speed > v) speed = Math.max(0, v); },
    get speed() { return speed; },
    get reversing() { return reversing; },
    get heading() { return heading; },
    /** Strap a heavy part (any label) to the rack: slower and it rattles. One at a time; false if the rack is taken. */
    strap(kind: string, id?: string) { if (load) return false; load = kind; loadId = id; return true; },
    /** Take the part off; returns its label, or null. */
    unstrap() { const k = load; load = null; loadId = undefined; return k; },
    get loadKind() { return load; },
    get loadId() { return loadId; },
    /** The inventory owns the item. A drop, repair or reconnect may replace it
     * even mid-ride, including with another can of the same kind. */
    syncRack(at: Point, held: string | undefined, heavyKind: string | undefined): 'hand' | 'rack' | undefined {
      if (load && (loadId !== held || load !== heavyKind)) self.unstrap();
      if (mounted && !load && held && heavyKind) {
        self.strap(heavyKind, held);
        return 'rack';
      }
      if (!mounted && load && Math.hypot(at.x - pos.x, at.z - pos.z) > tuning.reach) {
        self.unstrap();
        return 'hand';
      }
    },
    /** One press of the bell: its loudness, or 0 while the last ring is still sounding. It works standing or riding. */
    ring() { if (bellWait > 0) return 0; bellWait = tuning.bellCooldown; return NOISE.bell; },
    /** Advance by `dt` seconds on the ground `surface`. Off the bicycle, only the bell's cooldown runs. */
    update(dt: number, input: BicycleInput, surface: Surface): BicycleResult {
      const events: BicycleEvent[] = [];
      if (!(dt > 0)) return { mounted, speed, reversing, heading, noise: 0, loudness: rolling(surface), events };
      dt = Math.min(dt, MAX_STEP);
      bellWait = Math.max(0, bellWait - dt);
      if (!mounted) return { mounted, speed: 0, reversing: false, heading, noise: 0, loudness: 0, events };
      if (surface === 'water') {
        self.dismount(); rollTimer = 0;
        return { mounted, speed, reversing, heading, noise: 0, loudness: 0, events: ['dismounted-water'] };
      }
      const before = speed, cap = topSpeed(surface);
      const throttle = clamp(input.throttle, 0, 1), brake = clamp(input.brake, 0, 1), steer = clamp(input.steer, -1, 1);
      if (reversing) {
        // Backing up: holding the brake keeps it rolling back, letting go stops it, and pedalling stops it hard. Once it has
        // stopped the bicycle is a forward bicycle again.
        const back = tuning.reverseSpeed * (load ? tuning.loadedFactor : 1);
        const target = brake > 0 && throttle <= 0 ? back : 0;
        if (speed < target) speed = Math.min(target, speed + tuning.reverseAccel * dt);
        else speed = Math.max(target, speed - (throttle > 0 ? tuning.brakeDecel : tuning.reverseStop) * dt);
        if (speed <= 0 && target === 0) { reversing = false; standing = 0; }
      } else {
        // The brake overrides the throttle. Over the cap with the pedals turning (road to forest) sheds the excess hard.
        const target = brake > 0 ? 0 : cap * throttle;
        if (speed < target) speed = Math.min(target, speed + tuning.accel * dt);
        else speed = Math.max(target, speed - ((speed > cap && throttle > 0 ? tuning.excessDecel : tuning.coastDrag) + brake * tuning.brakeDecel) * dt);
        // Still braking after it has stopped (or blocked by a trunk or a wall): after a beat, back up. The beat keeps the end of an
        // ordinary stop from creeping backward.
        if (speed <= 0 && brake > 0 && throttle <= 0) {
          standing += dt;
          if (standing >= tuning.reverseDelay) { reversing = true; standing = 0; }
        } else standing = 0;
      }
      const grip = clamp(speed / tuning.steerSpeed, 0, 1);
      heading += (reversing ? tuning.reverseSteer : 1) * steer * grip * (tuning.turnRate / (1 + speed * tuning.turnSlowing)) * dt;
      const loudness = rolling(surface);
      let noise = 0;
      if (loudness > 0) {
        rollTimer += dt;
        if (rollTimer >= tuning.rollInterval) { rollTimer -= tuning.rollInterval; noise = loudness; }
      } else rollTimer = 0;
      if (before < tuning.movingSpeed && speed >= tuning.movingSpeed) events.push('started');
      if (before >= tuning.movingSpeed && speed < tuning.movingSpeed) events.push('stopped');
      return { mounted, speed, reversing, heading, noise, loudness, events };
    },
  };
  return self;
}

export type Bicycle = ReturnType<typeof createBicycle>;
