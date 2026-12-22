/**
 * Thin growth gives way to a hiker (docs/forest.md section 8). Each stem near a walker is a damped spring: it leans away where
 * the body meets the stem between knee and chest, is held there while the body is, and swings back with a small overshoot when
 * it has gone. Passing through the crown without touching the stem only stirs it, a fifth as much. Stems that nothing touches
 * have no state and cost nothing. Pure (no three.js): render/world/walk-bend.ts draws the result, tests run it in Node.
 */
import { LOCOMOTION } from '../player/locomotion';

/**
 * A standing tree whose bark is this thin at hip height (radius, m) gives way to a hiker instead of stopping them. Measured over
 * the whole island (seed 7741's layout, 7,803 trees): the thinnest is 6.6 cm, only one is under 7 cm, 47 are under 9 cm and 120
 * (1.5 %) under 10 cm. A stem 14 cm through can be shouldered aside; at 10 cm of radius a hiker walked straight through a trunk that
 * filled a third of the view and hardly moved. What crowds a run is the young growth, which has no collider and bends.
 */
export const YIELD_RADIUS = .07;

export const SWAY = {
  /** Seconds: the longest step integrated at once, and the longest frame taken. */
  substep: 1 / 120, maxStep: .1,
  /** How far from a walker stems are looked for (m), and the most of a crown that can be stirred. */
  query: 2.2, reach: 1.8,
  /** A crown passed through pushes the stem this share of what meeting the stem would. */
  crown: .2,
  /** The fastest a stem is carried by a body (m/s at contact height): just over a sprint, so it never jumps. */
  speed: 6,
  /** Below this (m and m/s) a stem nobody touches is at rest and forgotten. */
  still: .004,
} as const;

/** A stem that can give way: its foot, its height and its thickness at hip height (radius), how far its crown reaches. */
export type Stem = { x: number; y: number; z: number; height: number; radius: number; reach: number; standing?: boolean; /** Many stems fanning from one foot. */ bush?: boolean };
export type Walker = { id: string; x: number; y: number; z: number; crouch?: boolean; /** Poses that arrive in steps (the network). */ remote?: boolean; body?: number };
/** What is drawn: the push at contact height (dx, dz) and the lagging one of the upper stem (qx, qz), metres. */
export type StemBend = { x: number; z: number; contact: number; spread: number; dx: number; dz: number; qx: number; qz: number };
/** A stem first met: where, and how hard (0..1), for the sound of it. */
export type StemBrush = { x: number; y: number; z: number; strength: number; walker: string };

const clamp = (v: number, a: number, b: number) => v < a ? a : v > b ? b : v;
const ease = (v: number, a: number, b: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Natural frequency, Hz: a 1.5 m sapling whips back in about half a second, a 7 m one sways slowly. */
export const stemFrequency = (height: number) => clamp(2 * Math.pow(1.5 / Math.max(height, .3), .8), .45, 2.6);
/** The height on the stem where a body meets it, m: the hip and chest, lower on what is lower. */
export const stemContact = (height: number) => clamp(height * .62, .35, 1.1);
/** How much further than at contact height the top of the stem goes (the profile below). Standing trees only nod. */
export const stemSpread = (stem: Stem) => stem.standing ? 1 : stem.bush ? .7 : clamp(stem.height * .32, .7, 2.2);
/**
 * The bend's shape, as a share of the push at contact height: a cantilever from the foot (no slope there), straight on above
 * with the same slope, levelling off `spread` past it so that the top of a tall stem does not travel metres. The vertex shader
 * (walk-bend.ts) has the same.
 */
export function stemProfile(h: number, contact: number, spread: number) {
  if (h <= 0) return 0;
  if (h < contact) { const k = h / contact; return .5 * k * k * (3 - k); }
  return 1 + spread * (1 - Math.exp(-1.5 * (h - contact) / (contact * spread)));
}
/** How near the walker's middle the stem's axis may come, m: a whippy one is carried clear of the whole capsule, round a stiff
 *  one a shoulder turns (.07 m less by 6 cm), so a thick young tree moves less at hip height and still misses the chest. */
export const stemClear = (stem: Stem, body: number) => body - .07 * ease(stem.radius, .02, .06) + stem.radius;
/** The furthest a stem is pushed at contact height, m: thin ones lay over to 40 degrees, a 6 cm one to 20 (and always clear of the chest). */
function stemMost(stem: Stem, body: number) {
  const clear = stemClear(stem, body);
  if (stem.standing) return clear * 1.1;
  // A bush is drawn as one: tipped far it reads as a prop knocked over, so it only shifts.
  if (stem.bush) return .2;
  const angle = (40 - 20 * ease(stem.radius, .02, .06)) * Math.PI / 180;
  return Math.min(.55, Math.max(clear * 1.2, stemContact(stem.height) * Math.tan(angle)));
}

const out = { x: 0, v: 0 };
/** A damped spring `h` seconds on (offset from rest and velocity), exact for any step, so every frame rate swings alike. */
function spring(x: number, v: number, w: number, z: number, h: number) {
  const e = Math.exp(-z * w * h);
  if (z >= 1) { const b = v + w * x; out.x = (x + b * h) * e; out.v = (v - w * b * h) * e; return out; }
  const wd = w * Math.sqrt(1 - z * z), c = Math.cos(wd * h), s = Math.sin(wd * h);
  out.x = e * (x * c + (v + z * w * x) / wd * s);
  out.v = e * (v * c - (w * w * x + z * w * v) / wd * s);
  return out;
}

type Track = { id: string; x: number; y: number; z: number; fromX: number; fromZ: number; vx: number; vz: number; speed: number; crouch: boolean; body: number; seen: boolean };
type State = {
  stem: Stem; dx: number; dz: number; vx: number; vz: number; qx: number; qz: number;
  /** Which side of a walker's path it goes, kept while in contact so it cannot flicker across the chest. */
  side: number; touched: boolean; held: boolean; heard: number; rest: number;
};

/** Whether the walker's body, knee to chest, is at the stem's height at all (a bridge above it is not). */
const level = (t: Track, stem: Stem) => stem.y < t.y + (t.crouch ? 1 : 1.45) && stem.y + stem.height > t.y + (t.crouch ? .2 : .3);
const footKey = (x: number, z: number) => Math.round(x * 100) * 1000003 + Math.round(z * 100);

export function createStemSway(stemsNear: (x: number, z: number, radius: number, into: Stem[]) => void) {
  const states = new Map<number, State>(), tracks = new Map<string, Track>();
  const near: Stem[] = [], brushes: StemBrush[] = [];
  let time = 0, moving = false;

  function follow(dt: number, walkers: readonly Walker[]) {
    for (const t of tracks.values()) t.seen = false;
    for (const w of walkers) {
      let t = tracks.get(w.id);
      // A teleport, a wake or a new arrival starts still where it is: it sweeps nothing on the way.
      if (!t || (w.x - t.x) ** 2 + (w.z - t.z) ** 2 > 16) {
        t = { id: w.id, x: w.x, y: w.y, z: w.z, fromX: w.x, fromZ: w.z, vx: 0, vz: 0, speed: 0, crouch: false, body: 0, seen: false };
        tracks.set(w.id, t);
      }
      // Other hikers' poses arrive every 80 ms: followed, not jumped to.
      const k = w.remote ? 1 - Math.exp(-dt / .06) : 1, x = t.x + (w.x - t.x) * k, z = t.z + (w.z - t.z) * k, smooth = 1 - Math.exp(-dt / .08);
      t.vx += ((x - t.x) / dt - t.vx) * smooth; t.vz += ((z - t.z) / dt - t.vz) * smooth;
      t.speed = Math.hypot(t.vx, t.vz);
      t.fromX = t.x; t.fromZ = t.z; t.x = x; t.z = z; t.y = w.y; t.crouch = !!w.crouch; t.body = w.body ?? LOCOMOTION.bodyRadius; t.seen = true;
    }
    for (const [id, t] of tracks) if (!t.seen) tracks.delete(id);
  }

  function substep(s: State, h: number, along: number, calm: boolean) {
    const { stem } = s, contact = stemContact(stem.height), frequency = stemFrequency(stem.height), w = 2 * Math.PI * frequency;
    // Reduced motion: the same push, no bounce and no lag behind.
    const damping = calm ? 1 : stem.standing ? .55 : .36;
    const startX = s.dx, startZ = s.dz;
    // What the spring comes to rest at: moving through the crown leans it a little away, a still walker does not.
    let cx = 0, cz = 0;
    for (const t of tracks.values()) {
      if (t.speed < .2 || !level(t, stem)) continue;
      const rx = stem.x - (t.fromX + (t.x - t.fromX) * along), rz = stem.z - (t.fromZ + (t.z - t.fromZ) * along), d = Math.hypot(rx, rz);
      const clear = stemClear(stem, t.body), reach = Math.min(stem.reach, SWAY.reach);
      if (d >= reach || reach <= clear || d < 1e-4) continue;
      // Outer twigs barely count: the stir grows toward the stem. A run through shoves half as hard again.
      const push = SWAY.crown * clear * ease((reach - d) / (reach - clear), 0, 1) * ease(t.speed, .2, 1.6) * (1 + .5 * ease(t.speed, 2, 5));
      cx += rx / d * push; cz += rz / d * push;
    }
    const x = spring(s.dx - cx, s.vx, w, damping, h); s.dx = cx + x.x; s.vx = x.v;
    const z = spring(s.dz - cz, s.vz, w, damping, h); s.dz = cz + z.x; s.vz = z.v;
    for (const t of tracks.values()) {
      if (!level(t, stem)) continue;
      const rx = stem.x - (t.fromX + (t.x - t.fromX) * along), rz = stem.z - (t.fromZ + (t.z - t.fromZ) * along);
      // A runner's shoulders and arms take a few centimetres more.
      const clear = stemClear(stem, t.body) + .04 * ease(t.speed, 2, 5);
      let px = rx + s.dx, pz = rz + s.dz;
      const d = Math.hypot(px, pz);
      if (d >= clear) continue;
      const ux = t.speed > 1e-4 ? t.vx / t.speed : 0, uz = t.speed > 1e-4 ? t.vz / t.speed : 0;
      if (t.speed > .3) {
        // Which side of the walker's line the stem stands: it slides off that shoulder.
        const lateral = ux * rz - uz * rx;
        if (!s.side || Math.abs(lateral) > .12) s.side = Math.abs(lateral) > 1e-3 ? Math.sign(lateral) : (Math.round(stem.x * 91) + Math.round(stem.z * 37)) & 1 ? 1 : -1;
      }
      if (d > 1e-4) { px /= d; pz /= d; }
      else { const a = stem.x * 7.3 + stem.z * 3.1; px = Math.cos(a); pz = Math.sin(a); }
      // Met head on it would be driven straight ahead until the walker ran over it: the more central and the faster, the more it goes
      // sideways. Behind the walker there is nothing to steer round.
      if (s.side && t.speed > .3) {
        const k = 2 * ease(t.speed, .3, 2) * (1 - d / clear) * ease(px * ux + pz * uz, -.5, .2);
        px += -uz * s.side * k; pz += ux * s.side * k;
        const n = Math.hypot(px, pz) || 1; px /= n; pz /= n;
      }
      let tx = px * clear - rx, tz = pz * clear - rz;
      const most = stemMost(stem, t.body), length = Math.hypot(tx, tz);
      if (length > most) { tx *= most / length; tz *= most / length; }
      const step = Math.hypot(tx - startX, tz - startZ), limit = SWAY.speed * h;
      if (step > limit) { tx = startX + (tx - startX) * limit / step; tz = startZ + (tz - startZ) * limit / step; }
      s.dx = tx; s.dz = tz;
      // It leaves with the speed the body gave it (a run flings further than a walk), bounded so the swing back stays small.
      s.vx = (s.dx - startX) / h; s.vz = (s.dz - startZ) / h;
      const v = Math.hypot(s.vx, s.vz), cap = Math.min(3, w * most * .6);
      if (v > cap) { s.vx *= cap / v; s.vz *= cap / v; }
      if (!s.held && !s.touched && t.speed > .6 && time - s.heard > .8) {
        s.heard = time;
        brushes.push({ x: stem.x, y: stem.y + contact, z: stem.z, strength: ease(t.speed, .6, 5.6), walker: t.id });
      }
      s.touched = true;
    }
    // The upper stem and crown follow the push a moment behind.
    const lag = calm ? 1 : 1 - Math.exp(-h / clamp(.15 / frequency, .05, .3));
    s.qx += (s.dx - s.qx) * lag; s.qz += (s.dz - s.qz) * lag;
    s.rest = Math.hypot(cx, cz) + Math.hypot(s.dx - cx, s.dz - cz);
  }

  return {
    /** Advance by `dt` seconds with the walkers where they now are. Returns the stems newly met (reused array). */
    step(dt: number, walkers: readonly Walker[], calm = false): readonly StemBrush[] {
      brushes.length = 0; moving = false;
      if (!(dt > 0)) return brushes;
      const span = Math.min(dt, SWAY.maxStep);
      time += span;
      follow(dt, walkers);
      for (const t of tracks.values()) {
        near.length = 0;
        stemsNear(t.x, t.z, SWAY.query, near);
        for (const stem of near) {
          if (!level(t, stem)) continue;
          const d = Math.hypot(stem.x - t.x, stem.z - t.z);
          if (d >= stemClear(stem, t.body) + .08 && !(t.speed > .25 && d < Math.min(stem.reach, SWAY.reach))) continue;
          const key = footKey(stem.x, stem.z), known = states.get(key);
          if (known) known.stem = stem;
          else states.set(key, { stem, dx: 0, dz: 0, vx: 0, vz: 0, qx: 0, qz: 0, side: 0, touched: false, held: false, heard: -Infinity, rest: 0 });
        }
      }
      const steps = Math.ceil(span / SWAY.substep), h = span / steps;
      for (const [key, s] of states) {
        const wasX = s.dx, wasZ = s.dz, wasQx = s.qx, wasQz = s.qz;
        s.touched = false;
        for (let k = 1; k <= steps; k++) substep(s, h, k / steps, calm);
        s.held = s.touched;
        if (!s.touched) s.side = 0;
        if (Math.abs(s.dx - wasX) + Math.abs(s.dz - wasZ) + Math.abs(s.qx - wasQx) + Math.abs(s.qz - wasQz) > .001) moving = true;
        if (!s.touched && s.rest < SWAY.still && Math.hypot(s.vx, s.vz) < SWAY.still * 8 && Math.hypot(s.qx - s.dx, s.qz - s.dz) < SWAY.still) states.delete(key);
      }
      return brushes;
    },
    /** The bends to draw, at most `max`: the largest and nearest to the eye first. */
    bends(eyeX: number, eyeZ: number, max: number): StemBend[] {
      const list: (StemBend & { score: number })[] = [];
      for (const { stem, dx, dz, qx, qz } of states.values()) {
        const size = Math.max(Math.hypot(dx, dz), Math.hypot(qx, qz));
        if (size < .002) continue;
        list.push({ x: stem.x, z: stem.z, contact: stemContact(stem.height), spread: stemSpread(stem), dx, dz, qx, qz, score: size / (1 + Math.hypot(stem.x - eyeX, stem.z - eyeZ) / 6) });
      }
      list.sort((a, b) => b.score - a.score);
      if (list.length > max) list.length = max;
      return list;
    },
    /** Whether anything moved in the last step (the torch's shadow is redrawn then). */
    get moving() { return moving; },
    /** Stems with a spring running. */
    get size() { return states.size; },
    clear() { states.clear(); tracks.clear(); moving = false; },
  };
}

type Pose = { x: number; y: number; z: number; crouch?: boolean; bike?: boolean };
/** The hikers who can push things aside: this one (absent when flying or in a hide) and the others of the crew not in one. */
export function hikersAbout(me: string, local: Pose | undefined, others?: ReadonlyMap<string, Pose>, tucked?: readonly { hiker: string }[]): Walker[] {
  const list: Walker[] = [];
  const add = (id: string, p: Pose, remote: boolean) => list.push({ id, x: p.x, y: p.y, z: p.z, crouch: p.crouch, remote, body: p.bike ? .3 : LOCOMOTION.bodyRadius });
  if (local) add(me, local, false);
  if (others) for (const [id, p] of others) if (id !== me && !tucked?.some(h => h.hiker === id)) add(id, p, true);
  return list;
}
