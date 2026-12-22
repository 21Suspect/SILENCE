/**
 * The roots of a standing tree, as they lie in the ground of the very spot it stands on. The trunk's model ends in the swellings its big
 * roots leave from (tree-parts.ts buttress); everything beyond is worked out here, in the world, so a root follows the real slope, keeps
 * clear of the next trunk and never lies on the floor like a leg (the arms that were part of the model did, on every tree alike).
 *
 * One rule makes them look grown instead of placed. A root rides up and down in the soil and swells as it ages, and the soil over it is
 * lifted with it, but only so far: loose needles and crumbs hold a few centimetres, no more. As long as its back stays under that, all
 * there is to see is a ridge in the floor. Where it rises further it breaks the surface by itself, first a sliver, then its back between
 * two banks of earth, and goes under again. Nothing decides "here a piece shows", and wood and soil always know each other's height.
 *
 * Pure numbers, no three.js: root-mesh.ts makes the wood and the raised soil of it. Visual only, nothing in the simulation moves.
 */
import { noise, smooth } from '../../sim/world/world-noise';

/** A species' way of rooting. Lengths in the foot's radius, heights in the root's own half height. */
export type RootHabit = {
  /** How far the big roots run (times the foot's radius, half a metre more). */
  reach: readonly [number, number];
  /** What is left of a root's thickness once it is past the foot: it tapers fast over the first metre, then runs on like a rope. */
  rope: number;
  /** Where its back lies against the plain ground beyond the foot (1: half of it stands out, 0: just under), and how far it rides up and down. */
  lie: number; swing: number;
  /** How high the soil is held against its flank before it breaks through. */
  hold: number;
  /** Forks a metre, and how many roots leave the stem out of sight and come up only further out. */
  fork: number; hidden: number;
  /** Height against width out there: a spruce's are flat. */
  flat: number;
};
/** Pine (a tap root: short, soon deep), spruce (a shallow plate, far and often bare), birch, oak: forest.ts speciesOf. */
export const HABITS: readonly RootHabit[] = [
  { reach: [2.8, 4.6], rope: .46, lie: .1, swing: 1.6, hold: .5, fork: .4, hidden: 1, flat: .95 },
  { reach: [4.4, 7.6], rope: .54, lie: .45, swing: 1.5, hold: .42, fork: .55, hidden: 1, flat: .8 },
  { reach: [4.6, 7.4], rope: .5, lie: .2, swing: 1.6, hold: .46, fork: .5, hidden: 1, flat: .95 },
  { reach: [3.2, 5.6], rope: .54, lie: .3, swing: 1.5, hold: .45, fork: .5, hidden: 1, flat: .9 },
];

export type RootTree = {
  x: number; z: number; seed: number;
  /** 0 pine, 1 spruce, 2 birch, 3 oak. */
  species: number;
  /** The stem's radius at the soil, between the swellings (m). */
  stem: number;
  /** Where the stem swells into a big root: the way it runs (world, atan2(z, x)), its half width there, and how far from the stem's
   *  middle the bark stands that way, a hand over the soil (m; `stem` where not given). */
  starts: readonly { angle: number; half: number; bark?: number }[];
};
export type RootGround = {
  /** The ground as it is drawn. */
  ground(x: number, z: number): number;
  /** How trodden it is, 0..1: feet carry the soil off a path's roots. */
  worn?(x: number, z: number): number;
  /** Where no root may show: a road, water, a floor. */
  blocked?(x: number, z: number): boolean;
  /** The other stems near by. */
  others?: readonly { x: number; z: number; r: number }[];
};
export type RootNode = {
  x: number; z: number;
  /** The plain ground there, the height of the root's back over it, its half width and half height. */
  g: number; top: number; r: number; h: number;
  /** How high the soil stands along it (over the plain ground). */
  bank: number;
  /** How much it is still part of the stem it leaves, 1 at the bark to 0 a step further out. */
  near: number;
  /** Metres from its start, and the way it runs. */
  s: number; dx: number; dz: number;
};
export type Root = { nodes: RootNode[]; order: number; seed: number; u: number; v: number };
export type RootSystem = {
  roots: Root[];
  /** How far the soil is lifted over the plain ground at a spot, by all the roots together (m). */
  lift(x: number, z: number): number;
  /** Nothing is lifted further out than this (m from the stem). */
  radius: number;
};

const TAU = Math.PI * 2, mix = (a: number, b: number, t: number) => a + (b - a) * t;
const around = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** The smaller of two, rounded where they meet over `k`. */
const softMin = (a: number, b: number, k: number) => { const t = Math.max(0, k - Math.abs(a - b)) / k; return Math.min(a, b) - t * t * k * .25; };
function stream(seed: number) {
  let s = (Math.imul(seed | 0, 2654435761) ^ 0x9e3779b9) >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** How far to each side of a root the soil is lifted: about twice as wide as it is high, no steeper than crumbs lie. */
export const bankWidth = (r: number, bank: number) => r * .75 + r * .5 + .04 + bank * 2.2;

type Start = { x: number; z: number; heading: number; half: number; length: number; top: number; order: number;
  /** Over what distance it loses its thickness, and its height at the start; how far along it leaves the bark. */
  taper: number; sink: number; bark: number;
  /** Where its bark's picture starts, round it and along it (m): a fork's runs on from its parent's. */
  u: number; v: number; seed: number };

export function growRoots(tree: RootTree, on: RootGround): RootSystem {
  const habit = HABITS[tree.species] ?? HABITS[1], rnd = stream(tree.seed * 31 + 7), roots: Root[] = [], queue: Start[] = [];
  const foot = tree.stem, reach = () => .5 + foot * mix(habit.reach[0], habit.reach[1], rnd());
  for (const start of tree.starts) {
    // It starts inside the stem and climbs it: at the bark its back is as high as two thirds of the stem's radius, and it falls from
    // there in one sweep, steepest at the bark, so stem and root are one line.
    const bark = start.bark ?? foot, from = Math.min(foot * .45, bark * .55);
    queue.push({ x: tree.x + Math.cos(start.angle) * from, z: tree.z + Math.sin(start.angle) * from, heading: start.angle, half: start.half * 1.15, length: reach() * (.8 + .5 * Math.min(1, start.half / .2)),
      top: foot * .36 + start.half * .7, order: 0, taper: foot * .6 + .14, sink: foot * .42 + .06, bark: bark - from, u: rnd() * 7, v: 0, seed: Math.floor(rnd() * 1e6) });
  }
  // Between the big ones, roots that leave the stem deeper and are seen only further out, if at all.
  const taken = tree.starts.map(s => s.angle);
  for (let k = 0; k < habit.hidden + (rnd() < .5 ? 1 : 0); k++) {
    let best = rnd() * TAU, gap = -1;
    for (let i = 0; i < 5; i++) { const a = rnd() * TAU, d = taken.reduce((m, b) => Math.min(m, Math.abs(around(a - b))), 9); if (d > gap) { gap = d; best = a; } }
    taken.push(best);
    const half = Math.max(.028, foot * (.1 + .08 * rnd()));
    queue.push({ x: tree.x + Math.cos(best) * foot * .8, z: tree.z + Math.sin(best) * foot * .8, heading: best, half, length: reach() * .85, top: -.06 - half, order: 0, taper: foot + .3, sink: .55, bark: 0, u: rnd() * 7, v: 0, seed: Math.floor(rnd() * 1e6) });
  }
  while (queue.length && roots.length < 40) grow(queue.shift()!);

  function grow(start: Start) {
    const wander = stream(start.seed), lane = (start.seed % 9973) * .713, nodes: RootNode[] = [];
    let { x, z, heading, length } = start, thin = 1, s = 0, forks = 0;
    // Most go under soon after they leave the foot, before they show again further out.
    const wave = .75 + wander() * .5, set = start.heading, dip = start.order === 0 && wander() < .8 ? 1.1 + wander() * .7 : 0, dipAt = start.bark + start.sink * (2.6 + wander() * 1.4), dipWide = start.sink + .1;
    for (let guard = 0; guard < 90 && s <= length; guard++) {
      const f = s / length, g = on.ground(x, z), dx = Math.cos(heading), dz = Math.sin(heading);
      const near = Math.exp(-s / start.taper), high = Math.min(3.2, Math.exp((start.bark - s) / start.sink)), stem = start.bark > 0 ? Math.min(1, high) : 0;
      const r = Math.max(.007, start.half * thin * mix(habit.rope, 1, near) * (1 - .75 * f ** 1.7) * (.86 + .28 * noise(s * 2.7 + lane, 3.1)) / (1 + .55 * Math.max(0, high - 1)));
      const round = r * mix(habit.flat, 1.15, stem);
      const ride = Math.max(-1, Math.min(1, (noise(s / wave + lane, 11.7) - .5) * 3.2)), trodden = on.worn?.(x, z) ?? 0;
      // Uphill it soon runs under the slope, downhill the slope falls away from it.
      const ahead = Math.max(-.6, Math.min(.6, (on.ground(x + dx * .45, z + dz * .45) - g) / .45));
      const plain = round * (habit.lie + habit.swing * 1.35 * ride) + trodden * round * .35 - dip * round * Math.exp(-(((s - dipAt) / dipWide) ** 2)) - ahead * .09 * (1 - smooth(f, .3, .8)) - smooth(f, .6, 1) * (round * 2.2 + .04);
      const top = mix(plain, start.top, high);
      // Where it leaves the stem it stands like a plank on edge, down into the soil; out there it is round or flat.
      const plank = start.bark > 0 ? smooth(high, .02, .12) : 0, h = Math.max(round, (top + .05) * .74 * plank);
      const cover = .008 + .016 * noise(s * 1.7 + lane, 29.3);
      const holds = (habit.hold * round + .004 + .026 * noise(s * .9 + lane, 47.1)) * (1 - .55 * trodden) * (1 + .5 * ahead);
      // Never so low that there is air under the wood.
      const bank = Math.max(0, softMin(top + cover, holds, .014), top - h * (1.05 + .27 * plank));
      nodes.push({ x, z, g, top, r, h, bank, near: stem, s, dx, dz });
      // Thinner than a finger it is lost in the litter.
      if (r < .009) break;

      // Closer together where it bends up into the stem.
      const step = Math.max(.06, Math.min(.13, r * 1.6)) * (stem > .15 ? .6 : 1);
      if (start.order < 2 && forks < 3 && f > .1 && f < .62 && r > .017 && s > start.bark + start.sink && wander() < habit.fork * step * 1.4) {
        // A fork shares the wood out: what the one takes the other lacks. The smaller turns away wide, the bigger gives way a little.
        const share = .5 + .32 * wander(), side = wander() < .5 ? -1 : 1;
        queue.push({ x: x - dx * r * .5, z: z - dz * r * .5, heading: heading + side * (.45 + .55 * wander()), half: r * share * 1.05, length: (length - s) * (.5 + .4 * wander()), top: top - round * .3,
          order: start.order + 1, taper: .5, sink: .3, bark: 0, u: start.u, v: start.v + s, seed: Math.floor(wander() * 1e6) });
        thin *= Math.sqrt(1 - share * share * .75); heading -= side * (.12 + .2 * wander()); forks++;
      }
      // It wanders, slowly and in small turns, now and then sharply (a stone in the way), and always on the whole away from the stem.
      heading += ((noise(s * 2.1 + lane, 61.3) - .5) * 3.4 + (noise(s * .7 + lane, 83.9) - .5) * 2.2 - around(heading - set) * .55) * step;
      if (s > start.bark + start.sink && wander() < .32 * step) heading += (wander() < .5 ? -1 : 1) * (.3 + .4 * wander());
      for (const other of on.others ?? []) {
        const ox = other.x - x, oz = other.z - z, d = Math.hypot(ox, oz), room = other.r + .6;
        if (d < room && ox * dx + oz * dz > 0) heading += (dx * oz - dz * ox > 0 ? -1 : 1) * 3 * (1 - d / room) * step / .1;
      }
      const nx = x + Math.cos(heading) * step, nz = z + Math.sin(heading) * step;
      // At a road or a floor it goes down, over its last half metre.
      if (length > s + .5 && on.blocked?.(nx + Math.cos(heading) * .4, nz + Math.sin(heading) * .4)) length = s + .5;
      if (on.blocked?.(nx, nz)) break;
      x = nx; z = nz; s += step;
    }
    if (nodes.length > 2) roots.push({ nodes, order: start.order, seed: start.seed, u: start.u, v: start.v });
  }

  // ---- The soil over them all: each stretch of root in the half-metre squares it reaches into.
  const CELL = .5, squares = new Map<number, number[]>(), key = (i: number, j: number) => (i + 512) * 1024 + (j + 512), stretch: [RootNode, RootNode, number][] = [];
  let radius = 0;
  roots.forEach((root, n) => {
    for (let i = 0; i + 1 < root.nodes.length; i++) {
      const a = root.nodes[i], b = root.nodes[i + 1];
      if (a.bank <= 0 && b.bank <= 0) continue;
      const wide = Math.max(bankWidth(a.r, a.bank), bankWidth(b.r, b.bank)), id = stretch.push([a, b, n]) - 1;
      radius = Math.max(radius, Math.hypot(a.x - tree.x, a.z - tree.z) + wide + .15);
      for (let p = Math.floor((Math.min(a.x, b.x) - wide - tree.x) / CELL); p <= Math.floor((Math.max(a.x, b.x) + wide - tree.x) / CELL); p++)
        for (let q = Math.floor((Math.min(a.z, b.z) - wide - tree.z) / CELL); q <= Math.floor((Math.max(a.z, b.z) + wide - tree.z) / CELL); q++) {
          const k = key(p, q), list = squares.get(k);
          if (list) list.push(id); else squares.set(k, [id]);
        }
    }
  });
  const best = new Float64Array(roots.length), seen: number[] = [];
  return {
    roots, radius,
    lift(x, z) {
      const list = squares.get(key(Math.floor((x - tree.x) / CELL), Math.floor((z - tree.z) / CELL)));
      if (!list) return 0;
      seen.length = 0;
      for (const id of list) {
        const [a, b, n] = stretch[id], ex = b.x - a.x, ez = b.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez || 1)));
        const bank = mix(a.bank, b.bank, t), r = mix(a.r, b.r, t), flat = r * .75;
        const q = Math.max(0, Math.hypot(x - a.x - ex * t, z - a.z - ez * t) - flat) / (bankWidth(r, bank) - flat);
        if (q >= 1 || bank <= 0) continue;
        const up = bank * (1 - q * q) ** 2;
        if (!best[n]) seen.push(n);
        if (up > best[n]) best[n] = up;
      }
      // Two roots side by side fill up between them; one root over another adds little.
      let sum = 0;
      for (const n of seen) { sum += best[n] ** 3; best[n] = 0; }
      return Math.cbrt(sum);
    },
  };
}
