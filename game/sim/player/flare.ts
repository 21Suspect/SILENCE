/**
 * Road flares: the design's third rule, light holds it, in the hand (docs/next-level.md section 3). Pure: the throw, where
 * the stick comes to rest, and how hard it burns at any age. Who carries what is flare-pocket.ts; what the light does to the
 * Listener is sim/creature/light-rings.ts.
 */
export type Position = { x: number; y: number; z: number };

export const FLARE = {
  /** Two in a hiker's pocket, five on an island. */
  carry: 2, island: 5,
  /** Seconds from the strike until it is out, and the radius (m) of the ring it holds clear. */
  burn: 28, ring: 7,
  /** Metres per second out of the hand and the upward flick with it: thrown level from the eye it lands about 4 m off. */
  speed: 5, lift: 2,
  /** Seconds between two strikes: the cap comes off and the head is scraped. */
  cooldown: 1.2,
  /** Longest flight, seconds: enough to fall off the fire tower. */
  flight: 2.5,
  /** Seconds the head takes to catch, and how long it gutters before it dies. */
  catch: .4, gutter: 4.5,
} as const;

const GRAVITY = 9.81, STEP = 1 / 240;

/**
 * Where a thrown flare comes to rest and how long it was in the air. Substeps keep it on this side of a wall or a closed
 * door: against one it drops to the floor. Run once, on the thrower's screen: everyone else is told where it landed.
 */
export function throwFlare(from: Position, direction: Position, solid: (p: Position) => boolean) {
  const p = { x: from.x, y: from.y, z: from.z };
  let vx = FLARE.speed * direction.x, vy = FLARE.speed * direction.y + FLARE.lift, vz = FLARE.speed * direction.z, t = 0, stopped = false;
  while (t < FLARE.flight - STEP) {
    const { x, y, z } = p;
    p.x += vx * STEP; p.y += (vy - GRAVITY / 2 * STEP) * STEP; p.z += vz * STEP; vy -= GRAVITY * STEP; t += STEP;
    if (!solid(p)) continue;
    p.x = x; p.y = y; p.z = z;
    // Straight down from where it struck. Blocked that way too, it is lying there.
    if (stopped && vy <= 0) break;
    stopped = true; vx = vz = 0; vy = Math.min(0, vy);
  }
  return { x: p.x, y: p.y, z: p.z, flight: t };
}

/** Where the stick is at an age: the ballistic arc from the hand to where it came to rest, then there. Writes into `out`. */
export function flarePosition(f: Position & { from: Position; flight: number }, age: number, out: Position) {
  const T = f.flight, s = T > 0 ? Math.max(0, Math.min(1, age / T)) : 1;
  out.x = f.from.x + (f.x - f.from.x) * s;
  out.y = f.from.y + (f.y - f.from.y) * s + GRAVITY / 2 * T * T * s * (1 - s);
  out.z = f.from.z + (f.z - f.from.z) * s;
  return out;
}

/** How hard it burns, 0 to 1: the head catches, a long steady roar, then it gutters and dies. 0 once it is out. */
export function flareStrength(age: number) {
  if (!(age >= 0) || age >= FLARE.burn) return 0;
  const left = FLARE.burn - age;
  return Math.min(1, .15 + .85 * age / FLARE.catch) * (left < FLARE.gutter ? .2 + .8 * left / FLARE.gutter : 1);
}
