/**
 * Where every tree, young tree, snag, log, stump, boulder and branch stands (docs/forest.md section 2). The stands
 * (stands.ts) say what kind of wood a spot is, how old, whether an old tree has fallen there and which way the wind threw it;
 * this turns that into objects, oldest first: giants, knots of veteran pines, canopy trees in groups with the suppressed
 * trees under them, knots that close the canopy where the floor says it is closed, then the dead wood that came from them
 * and the young growth in the light they left.
 *
 * Deterministic and independent of streaming order: everything a cell holds comes from lattices of the whole island hashed
 * with their own indices, and a priority process over the nine neighbouring cells decides who stays.
 */
import { ROOT_PLATE, windfallOf } from './windfall-kind';
import { WORLD_V2 } from './world-flags';
import { coastDistance, lakeDistance, beachWidth, SEA_LEVEL } from './coastal-geography';
import { noise, pathX, roadLowerBound, WORLD_SEED } from './world-noise';
import { roadGap, roadMarkerSpot, ROAD } from './road-geometry';
import { pathDistance, structureClearance, trailDistanceV2, trailPresence } from './world';
import { POI_PLACEMENTS, SCATTER_PLACEMENTS } from './world-layout';
import { floorAt, gapsIn, gladeAt, standAt, stormAt, STAND_KINDS, type Stand, type StandKind } from './stands';
import { blankGround, groundAt, SUNWARD } from './site';

export type LayoutTree = {
  x: number; z: number; y: number; height: number; width: number; yaw: number; kind: number; seed: number;
  /** The direction (radians, towards (sin, cos) in x, z) it leans or grows: a gap, downhill, or away from the sea wind. */
  lean?: number;
  /** A giant. */
  old?: boolean;
};
/** `kind` 0-7: pine, pine, spruce, spruce, birch whip, birch, oak, hazel: each pair is two shapes of one species, picked by `seed`. */
export type YoungTree = { x: number; z: number; y: number; tall: number /* metres */; kind: number; yaw: number; seed: number; dense: number /* 0 thin .. 1 bushy */ };
/** A snag: size = height in metres, variant = trunk radius. A log: size = length, variant = radius, yaw = the way it fell. */
export type LayoutScatter = { x: number; z: number; y: number; size: number; yaw: number; variant: number };
/** `group`: footprints of one thing (a log and its root plate, the boulders of one family), which may lean on each other. */
export type Footprint = { ax: number; az: number; bx: number; bz: number; radius: number; priority: number; id: string; kind: string; group?: string };
export type LayoutCell = {
  trees: LayoutTree[]; young: YoungTree[]; snags: LayoutScatter[]; scatter: LayoutScatter[]; rubble: LayoutScatter[]; deadfall: LayoutScatter[];
  sticks: LayoutScatter[]; stumps: LayoutScatter[]; river: LayoutScatter[]; footprints: Footprint[];
};
type Biome = { forest: number; grove: number; heath: number; alpine: number };
type Geography = { heightAt: (x: number, z: number) => number; exclusion: (x: number, z: number) => number; biomeAt: (x: number, z: number) => Biome; riverX: (z: number) => number; riverPresence: (z: number) => number; roadZ: (x: number) => number; radius: number };

type ListName = 'trees' | 'snags' | 'rubble' | 'deadfall' | 'sticks' | 'stumps' | 'river';
type Part = { list: ListName; item: LayoutTree | LayoutScatter };
// Who was there first. A tree keeps the others of its age out of `space`; only footprints (root plate, stone, log) keep out all.
const GIANT = 0, VETERAN = 1, CANOPY = 2, SUPPRESSED = 3, OTHER = 4;
type Candidate = {
  parts: Part[]; shapes: Footprint[]; priority: number; id: string; layer: number; space: number; luck: number; group?: string;
  /** Centre and reach of everything it covers, for a quick no. */
  x: number; z: number; reach: number;
};
type RawCell = { candidates: Candidate[]; scatter: LayoutScatter[] };

const CELL = 32;
const random = (seed: number) => { let s = seed >>> 0; return () => { s = s + 0x6d2b79f5 >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
function mix32(a: number, b: number, salt: number) {
  let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(salt | 0, 1274126177) ^ Math.imul(WORLD_SEED | 0, 1911520717);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return (n ^ (n >>> 16)) >>> 0;
}
const clamp = (v: number, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const ease = (v: number, a: number, b: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** One jittered point in every square of `spacing` metres of the island; calls `each` for those inside the rectangle. */
function lattice(x0: number, z0: number, x1: number, z1: number, spacing: number, jitter: number, salt: number,
  each: (x: number, z: number, r: () => number, i: number, j: number) => void) {
  for (let i = Math.floor(x0 / spacing) - 1; i <= Math.floor(x1 / spacing) + 1; i++)
    for (let j = Math.floor(z0 / spacing) - 1; j <= Math.floor(z1 / spacing) + 1; j++) {
      const r = random(mix32(i, j, salt));
      const x = (i + .5 + (r() - .5) * jitter) * spacing, z = (j + .5 + (r() - .5) * jitter) * spacing;
      if (x >= x0 && x < x1 && z >= z0 && z < z1) each(x, z, r, i, j);
    }
}

const segmentDistance = (x: number, z: number, a: Footprint) => { const dx = a.bx - a.ax, dz = a.bz - a.az, l = dx * dx + dz * dz, t = l ? Math.max(0, Math.min(1, ((x - a.ax) * dx + (z - a.az) * dz) / l)) : 0; return Math.hypot(x - a.ax - dx * t, z - a.az - dz * t); };
export function footprintDistance(a: Footprint, b: Footprint) {
  const ax = a.bx - a.ax, az = a.bz - a.az, bx = b.bx - b.ax, bz = b.bz - b.az, den = ax * bz - az * bx;
  if (Math.abs(den) > 1e-10) { const dx = b.ax - a.ax, dz = b.az - a.az, t = (dx * bz - dz * bx) / den, u = (dx * az - dz * ax) / den; if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return 0; }
  return Math.min(segmentDistance(a.ax, a.az, b), segmentDistance(a.bx, a.bz, b), segmentDistance(b.ax, b.az, a), segmentDistance(b.bx, b.bz, a));
}
export function footprintsOverlap(a: Footprint, b: Footprint, margin = .12) {
  const reachA = Math.hypot(a.bx - a.ax, a.bz - a.az) * .5 + a.radius, reachB = Math.hypot(b.bx - b.ax, b.bz - b.az) * .5 + b.radius;
  if (Math.hypot((a.ax + a.bx - b.ax - b.bx) * .5, (a.az + a.bz - b.az - b.bz) * .5) > reachA + reachB + margin) return false;
  return footprintDistance(a, b) < a.radius + b.radius + margin;
}

/** Does `o`, placed before, keep `c` out? */
function keepsOut(o: Candidate, c: Candidate) {
  const dx = c.x - o.x, dz = c.z - o.z, d2 = dx * dx + dz * dz;
  // Trees crowd trees by their crowns. Near a giant the canopy is thinner; a suppressed tree stands close under it.
  if (c.layer < OTHER && o.layer < OTHER) {
    const need = o.layer === GIANT ? o.space * (c.layer === SUPPRESSED ? .34 : .5 + .5 * c.luck) : (c.space + o.space) * .5;
    if (d2 < need * need) return true;
  }
  const touch = c.reach + o.reach + .13;
  if (d2 > touch * touch || c.group !== undefined && c.group === o.group) return false;
  for (const a of c.shapes) for (const b of o.shapes) if (footprintsOverlap(a, b)) return true;
  return false;
}
/** Farther apart than this (m, along x) nothing keeps anything out: the widest crown rule and the longest logs end to end. */
const FARTHEST = 14;
/** The candidates placed before `c` that could keep it out, from a list sorted along x. */
function keptOut(sorted: Candidate[], c: Candidate) {
  let low = 0, high = sorted.length;
  while (low < high) { const mid = low + high >> 1; if (sorted[mid].x < c.x - FARTHEST) low = mid + 1; else high = mid; }
  for (let n = low; n < sorted.length; n++) {
    const o = sorted[n];
    if (o.x > c.x + FARTHEST) return false;
    if (o !== c && (o.priority < c.priority || o.priority === c.priority && o.id < c.id) && Math.abs(o.z - c.z) <= FARTHEST && keepsOut(o, c)) return true;
  }
  return false;
}

// ---- what grows where -----------------------------------------------------------------------------------------------------

const PINE = 0, SPRUCE = 1, BIRCH = 2, OAK = 3;
type Mix = readonly [number, number, number, number];
/** Share of pine, spruce, birch and oak in each stand. */
const MIX: Record<StandKind, Mix> = {
  pine: [.86, .07, .07, 0], spruce: [.1, .85, .05, 0], wet: [.04, .28, .68, 0], oak: [.02, .02, .16, .8], young: [.2, .36, .44, 0], heath: [.64, 0, .36, 0],
};
const share = [0, 0, 0, 0];
/** A species drawn from the mix of the stands at a spot: by the squares of their shares, so the leading stand reads as
 * itself and the two still mingle along a seam. */
function speciesOf(stand: Stand, u: number, alpine: number) {
  if (alpine > .55) return SPRUCE;
  share.fill(0);
  for (const k of STAND_KINDS) if (stand[k] > 0) { const w = stand[k] * stand[k]; for (let s = 0; s < 4; s++) share[s] += w * MIX[k][s]; }
  let sum = u * (share[0] + share[1] + share[2] + share[3]);
  for (let s = 0; s < 4; s++) if ((sum -= share[s]) <= 0) return s;
  return SPRUCE;
}
const pick = (mix: Mix, u: number) => { let s = 0; while (s < 3 && (u -= mix[s]) > 0) s++; return s; };
/** Canopy height and width of each species, in the renderer's units (height 1 is 31 m; girth, render/world/forest.ts). */
const HEIGHT = [[.73, 1.0], [.7, 1.0], [.5, .79], [.5, .8]] as const, WIDTH = [[.82, 1.28], [.68, 1.14], [.43, .77], [1.14, 1.8]] as const;
const between = (range: readonly [number, number], t: number) => range[0] + (range[1] - range[0]) * clamp(t);
/** 1 in a pole wood: spruce of one age, crowded, thin and short, that has not yet thinned itself. */
const poles = (age: number) => 1 - ease(age, .22, .46);

/** Young growth: the share of pine, spruce, birch and oak (hazel and oak bushes) in each sort of patch. */
const SEEDLINGS = {
  gap: [.08, .7, .22, 0], giant: [.2, .7, .1, 0], thicket: [.14, .42, .44, 0], wet: [.02, .14, .84, 0], oak: [0, .06, .22, .72],
  heath: [.82, 0, .18, 0], pine: [.85, .1, .05, 0], spruce: [0, .92, .08, 0], edge: [.06, .34, .42, .18],
} as const satisfies Record<string, Mix>;

/** The lattice the canopy's openings are searched on, and the room a filling tree asks for (m). */
const FILL_STEP = 5.6, FILL_SPACE = 9.8;
/** The old stones along the road, which nothing natural may stand on. Each is a spline evaluation, so they are found once. */
const MARKERS = Array.from({ length: 13 }, (_, i) => roadMarkerSpot(i));
/** Sites whose stumps were sawn: people felled round the places they lived and worked, and along the road. */
const WORKED = [...POI_PLACEMENTS.filter(p => p.id === 'cabin' || p.id === 'logging-camp' || p.asset === 'site_sawyard'), ...SCATTER_PLACEMENTS.filter(p => p.asset === 'site_sawyard')];
export const nearWorkings = (x: number, z: number) => WORKED.some(p => Math.hypot(p.x - x, p.z - z) < 120) || roadGap(x, z, 125) < 120;
/** Metres to the nearest footpath's middle (only known within some 6 m; Infinity beyond). */
const toPath = (x: number, z: number) => Math.min(WORLD_V2 ? trailDistanceV2(x, z) : Infinity, trailPresence(x, z) > .5 ? pathDistance(x, z) : Infinity);
/** Could a footpath come within 12 m of the square? Asked once a cell, so that away from the paths no point asks. */
function pathsNear(x0: number, z0: number, x1: number, z1: number) {
  for (let z = z0 - 12; z <= z1 + 12; z += 4) { const x = pathX(z); if (x > x0 - 14 && x < x1 + 14 && trailPresence(x, z) > .5) return true; }
  if (WORLD_V2) for (let x = x0 - 12; x <= x1 + 12; x += 8) for (let z = z0 - 12; z <= z1 + 12; z += 8) if (trailDistanceV2(x, z) < Infinity) return true;
  return false;
}

/** A deterministic priority process. All nine neighbour cells are considered before accepting anything, so streaming order
 * cannot create intersections or move a tree. `treesOnly` stops each cell after its trees, for the distant forest
 * (render/world/far-forest-bake.ts): trees rank below .9 and everything else from 1 up, so nothing else ever turns a tree
 * away and the trees come out exactly as the streamed forest's. `withYoung` false leaves out the young growth, which takes
 * nothing's place and which the far forest does not draw. */
export function createNaturalLayout(g: Geography, treesOnly = false, withYoung = !treesOnly) {
  const raw = new Map<string, RawCell>(), accepted = new Map<string, LayoutCell>();
  const slope = (x: number, z: number) => Math.hypot(g.heightAt(x + .6, z) - g.heightAt(x - .6, z), g.heightAt(x, z + .6) - g.heightAt(x, z - .6)) / 1.2;
  const reserved = (x: number, z: number, reach: number) => {
    // Nothing natural inside or against a building: the exclusion is tested at an item's centre, and a log or boulder centred
    // outside a hut could still reach in through its wall or floor.
    if (WORLD_V2 && structureClearance(x, z) < reach + .3) return true;
    if (Math.hypot(x + 18, z + 46) < 3.7 + reach || Math.hypot(x - 176, z + 214) < 6 + reach || Math.hypot(x + 224, z - 170) < 13 + reach || Math.hypot(x + 4, z + 18) < .4 + reach || Math.abs(z + 35) < 1.3 + reach && Math.abs(x - g.riverX(-35)) < 10 + reach) return true;
    for (let i = 0; i < 8; i++) if (Math.hypot(x + 10.8 + i * .57, z + 22 + i * 2.6) < .65 + reach) return true;
    for (const { x: px, z: pz } of MARKERS) if (Math.abs(x - px) < .4 + reach && Math.abs(z - pz) < .4 + reach && Math.abs(px - g.riverX(pz)) >= 9 && Math.hypot(x - px, z - pz) < .4 + reach) return true;
    return false;
  };
  const valid = (x: number, z: number, e: number) => Math.hypot(x, z) < g.radius - 55 && g.exclusion(x, z) < e;
  const ground = blankGround();

  /** The height a tree of this width stands on, or undefined where it cannot: paths and water, cliffs and their lips. */
  function foothold(x: number, z: number, width: number, alpine: number) {
    if (!valid(x, z, .42) || slope(x, z) > (alpine > .2 ? .95 : .68)) return undefined;
    // A flat centre at a cliff lip is not sufficient support for a root plate.
    // Keep the whole base on soil so the tree and its shadow meet the bank.
    const baseY = g.heightAt(x, z), rootRadius = 1.4 * width;
    for (let a = 0; a < 8; a++) if (Math.abs(g.heightAt(x + Math.cos(a * Math.PI / 4) * rootRadius, z + Math.sin(a * Math.PI / 4) * rootRadius) - baseY) > rootRadius * (alpine > .2 ? .98 : .72)) return undefined;
    return baseY;
  }
  /** Which way a tree at (x, z) reaches: into a gap beside it, down a steep bank, or away from the sea wind. */
  function leanOf(x: number, z: number) {
    let lean: number | undefined, near = 5.5;
    for (const gap of gapsIn(x - 13, z - 13, x + 13, z + 13)) {
      const d = Math.hypot(gap.x - x, gap.z - z) - gap.r;
      if (d > -gap.r * .5 && d < near) { near = d; lean = Math.atan2(gap.x - x, gap.z - z); }
    }
    if (lean !== undefined) return lean;
    const s = groundAt(x, z, ground);
    if (s.slope > .34) return Math.atan2(-s.gx, -s.gz);
    if (s.exposed > .56 && s.coast < 170) return Math.atan2(coastDistance(x + 3, z) - coastDistance(x - 3, z), coastDistance(x, z + 3) - coastDistance(x, z - 3));
    return undefined;
  }
  function makeTree(x: number, z: number, y: number, species: number, height: number, width: number, r: () => number, old = false): LayoutTree {
    const tree: LayoutTree = { x, z, y, height, width, yaw: r() * Math.PI * 2, kind: species * 2 + Math.floor(r() * 2), seed: Math.floor(r() * 900000) };
    const lean = leanOf(x, z);
    if (lean !== undefined) tree.lean = lean;
    if (old) tree.old = true;
    return tree;
  }
  /** Small and bent where the wind gets at them, smaller again up the mountain and on the heath. */
  const stature = (species: number, stand: Stand, exposed: number, alpine: number) =>
    (1 - alpine * .45 - stand.heath * .18) * (species === OAK ? 1 : 1 - Math.max(0, exposed - .55) * (species === SPRUCE ? .2 : .5));

  const rootPlate = (width: number) => .9 * width + .16;

  function rawCell(cx: number, cz: number): RawCell {
    const key = `${cx},${cz}`, cached = raw.get(key); if (cached) return cached;
    const x0 = cx * CELL, z0 = cz * CELL, x1 = x0 + CELL, z1 = z0 + CELL;
    const candidates: Candidate[] = [], scatter: LayoutScatter[] = [];
    let serial = 0;
    /** One thing, or several that belong together, with the ground it covers: [ax, az, bx, bz, radius] each. */
    const add = (parts: Part[], shapes: number[][], rank: number, spread: number, layer: number, space: number, luck: number, group?: string) => {
      const id = `${key}:${serial++}`;
      for (const [ax, az, bx, bz, radius] of shapes) if (reserved((ax + bx) * .5, (az + bz) * .5, radius + Math.hypot(bx - ax, bz - az) * .5)) return;
      const priority = rank + luck * spread, main = parts[0].item;
      let reach = 0;
      for (const [ax, az, bx, bz, radius] of shapes) reach = Math.max(reach, Math.max(Math.hypot(ax - main.x, az - main.z), Math.hypot(bx - main.x, bz - main.z)) + radius);
      const footprints = shapes.map(([ax, az, bx, bz, radius], n): Footprint => ({ ax, az, bx, bz, radius, priority, id: n ? `${id}.${n}` : id, kind: parts[Math.min(n, parts.length - 1)].list, ...(group !== undefined || shapes.length > 1 ? { group: group ?? id } : {}) }));
      candidates.push({ parts, shapes: footprints, priority, id, layer, space, luck, group, x: main.x, z: main.z, reach });
    };
    const disc = (x: number, z: number, radius: number) => [x, z, x, z, radius];
    const along = (x: number, z: number, yaw: number, length: number, radius: number) => { const dx = Math.sin(yaw) * length * .5, dz = Math.cos(yaw) * length * .5; return [x - dx, z - dz, x + dx, z + dz, radius]; };
    const inside = (x: number, z: number) => x >= x0 && x < x1 && z >= z0 && z < z1;

    // ---- giants: a few old trees that were here before the rest ------------------------------------------------------
    lattice(x0, z0, x1, z1, 20, .8, 101, (x, z, r) => {
      const chance = r(), stand = standAt(x, z), age = stand.age;
      const p = (.04 + .66 * age * age) * (stand.spruce * .85 + stand.pine * .8 + stand.oak * 1 + stand.wet * .35 + stand.young * .12) * (stand.gap < .3 ? 1 : 0);
      if (chance >= p) return;
      const alpine = g.biomeAt(x, z).alpine;
      if (alpine > .3) return;
      let species = speciesOf(stand, r(), alpine);
      // Birch does not grow that old: a wet or young wood's giant is the spruce or pine that outlasted it.
      if (species === BIRCH) species = r() < .65 ? SPRUCE : PINE;
      const u = r(), s = groundAt(x, z, ground);
      const height = (1.0 + .2 * u) * (1 - Math.max(0, s.exposed - .6) * .3), width = between(WIDTH[species], .84 + .16 * r());
      const y = foothold(x, z, width, alpine); if (y === undefined) return;
      add([{ list: 'trees', item: makeTree(x, z, y, species, height, width, r, true) }], [disc(x, z, rootPlate(width))], 0, .1, GIANT, 8 + 3 * u, r());
    });
    // ---- veterans: tall old pines left standing out of the younger wood round them ------------------------------------
    // In knots of one to three: seed fell together round a mother tree, and long stretches have none.
    lattice(x0 - 6, z0 - 6, x1 + 6, z1 + 6, 16.5, .8, 202, (gx, gz, r, i, j) => {
      const chance = r(), stand = standAt(gx, gz);
      const p = (stand.spruce * .95 + stand.wet * .82 + stand.oak * .34 + stand.pine * .34 + stand.young * .66 + stand.heath * .22);
      if (chance >= p) return;
      const u = r(), count = u < .45 ? 1 : u < .86 ? 2 : 3, turn = r() * Math.PI * 2;
      for (let k = 0; k < count; k++) {
        const m = random(mix32(i * 37 + k, j * 37 - k, 203));
        const off = k ? 3.2 + 2.2 * m() : 0, angle = turn + k * 2.5 + (m() - .5);
        const x = gx + Math.cos(angle) * off, z = gz + Math.sin(angle) * off;
        if (!inside(x, z) || standAt(x, z).gap > .32) continue;
        const alpine = g.biomeAt(x, z).alpine;
        if (alpine > .4) continue;
        const s = groundAt(x, z, ground), width = between(WIDTH[PINE], .28 + .7 * m());
        const height = between(HEIGHT[PINE], .35 + .65 * m()) * (1 - Math.max(0, s.exposed - .62) * .42);
        const y = foothold(x, z, width, alpine); if (y === undefined) continue;
        add([{ list: 'trees', item: makeTree(x, z, y, PINE, height, width, m) }], [disc(x, z, rootPlate(width))], .12, .15, VETERAN, 2.6, m());
      }
    });
    // ---- canopy: groups of a few, with lanes between -----------------------------------------------------------------
    // Spacing inside a group of each species.
    const inGroup = [6, 2.8, 3.3, 6];
    lattice(x0 - 9, z0 - 9, x1 + 9, z1 + 9, 12.4, .72, 303, (gx, gz, r, i, j) => {
      const stand = standAt(gx, gz), alpine = g.biomeAt(gx, gz).alpine;
      // Glades break the whole forest; heath and felled ground are open.
      if (r() >= (1 - stand.heath * .6 - stand.young * .8) * (1 - gladeAt(gx, gz) * .9) * (1 - alpine * .5) * 1.08) return;
      const lead = speciesOf(stand, r(), alpine), u = r(), phase = r() * Math.PI * 2;
      // A spruce wood's age is read from its groups: many thin stems shoulder to shoulder in a pole wood, few great ones in an old one.
      const pole = poles(stand.age), old = ease(stand.age, .6, .82);
      const size = lead === SPRUCE ? Math.round(2.9 + u * 3 + pole * 1.8 - old * .9) : lead === PINE ? (u < .78 ? 1 : 2) : lead === BIRCH ? 1 + Math.floor(u * 2.6) : u < .6 ? 1 : 2;
      const apart = inGroup[lead] * (lead === SPRUCE ? 1 - pole * .16 + old * .2 : 1), across = apart * Math.sqrt(Math.max(1, size - 1));
      for (let k = 0; k < size; k++) {
        const m = random(mix32(i * 131 + k, j * 131 - k, 304));
        const radius = apart * Math.sqrt(k) * (.86 + .3 * m()), angle = phase + k * 2.39996 + (m() - .5) * .8;
        const x = gx + Math.cos(angle) * radius, z = gz + Math.sin(angle) * radius;
        if (!inside(x, z)) continue;
        const here = standAt(x, z);
        if (here.gap > .3 || gladeAt(x, z) > .5) continue;
        let species = lead === OAK && k > 0 ? BIRCH : lead;
        // Now and then a stranger, and whatever the ground right here would grow along a seam.
        if (m() < .12 || lead !== OAK && here[stand.kind] < .5) species = speciesOf(here, m(), alpine);
        const s = groundAt(x, z, ground), outer = size > 1 ? Math.min(1, radius / across) : .9, v = m();
        // The middle ones raced for the light: tall and thin. The outer ones are shorter and stouter, crowned lower.
        const crowd = size > 1 ? 1.07 - .2 * outer : 1;
        let height = between(HEIGHT[species], .1 + .76 * here.age + (v - .5) * .46) * crowd;
        let width = between(WIDTH[species], .18 + .5 * outer + (size === 1 ? .2 : 0) + (m() - .5) * .45);
        const thin = species === SPRUCE ? poles(here.age) : 0;
        if (thin > 0) { height += ((.53 + .15 * v) * crowd - height) * thin; width += (.5 + .2 * outer + .07 * m() - width) * thin; }
        height *= stature(species, here, s.exposed, alpine);
        const open = species === PINE && here.pine > .5, space = species === OAK ? 8.5 : species === PINE ? (open ? 8 : 3) : species === SPRUCE ? 2.5 - .4 * thin : 2.3;
        if (species !== BIRCH) {
          const y = foothold(x, z, width, alpine); if (y === undefined) continue;
          // An oak was there before the birch round it, and ranks so: its crown keeps them off.
          add([{ list: 'trees', item: makeTree(x, z, y, species, height, width, m) }], [disc(x, z, rootPlate(width))], species === OAK ? .24 : .3, species === OAK ? .06 : .3, CANOPY, space, m());
          continue;
        }
        // Birch comes up in clumps of stems from one foot, thickest where the ground is wet.
        const stems = Math.min(4, 1 + Math.floor(m() * (1.3 + 2.6 * (here.wet + here.young * .5))));
        const parts: Part[] = [], turn = m() * Math.PI * 2;
        let extent = 0;
        for (let t = 0; t < stems; t++) {
          const off = t ? .28 + .42 * m() : 0, a = turn + t * 2.2 + (m() - .5);
          const sx = x + Math.sin(a) * off, sz = z + Math.cos(a) * off;
          if (!inside(sx, sz)) continue;
          const y = foothold(sx, sz, t ? width * .6 : width, alpine); if (y === undefined) continue;
          const stem = makeTree(sx, sz, y, species, height * (t ? .68 + .28 * m() : 1), t ? Math.max(.4, width * (.72 + .2 * m())) : width, m);
          // Stems of one foot splay away from each other.
          if (t) stem.lean = Math.atan2(sx - x, sz - z);
          parts.push({ list: 'trees', item: stem });
          extent = Math.max(extent, off);
        }
        if (parts.length) add(parts, [disc(x, z, Math.max(rootPlate(width), extent + .42))], .3, .3, CANOPY, space, m());
      }
      // ---- suppressed: what came up under this group and never got the light: thin, half its height ------------------
      const under = random(mix32(i, j, 404)), dark = lead === SPRUCE ? 1.7 - 1.15 * pole : lead === OAK ? 1.3 : lead === BIRCH ? .8 : .35;
      for (let k = 0, n = Math.floor(under() * dark + .45 * dark); k < n; k++) {
        const radius = Math.sqrt(under()) * (across + 3.2), angle = under() * Math.PI * 2, u = under(), tall = under(), thin = under(), luck = under();
        const x = gx + Math.cos(angle) * radius, z = gz + Math.sin(angle) * radius;
        const m = random(mix32(i * 131 + k, j * 131 - k, 405));
        if (!inside(x, z)) continue;
        const here = standAt(x, z);
        if (here.gap > .3 || alpine > .4) continue;
        const species = here.oak > .5 ? (u < .76 ? BIRCH : OAK) : u < .74 ? SPRUCE : u < .88 ? BIRCH : PINE;
        // Under half to seven tenths of the canopy over it.
        const canopy = species === BIRCH || species === OAK ? .56 + .2 * here.age : .66 + .3 * here.age;
        const height = canopy * (.45 + .25 * tall), width = species === BIRCH ? .43 + .09 * thin : species === OAK ? 1.12 + .2 * thin : height * (.78 + .2 * thin);
        const y = foothold(x, z, width, alpine); if (y === undefined) continue;
        add([{ list: 'trees', item: makeTree(x, z, y, species, height, width, m) }], [disc(x, z, rootPlate(width))], .65, .2, SUPPRESSED, 1.8, luck);
      }
    });
    // ---- closing the canopy: where the floor says closed and the groups left an opening, a knot of two or three fills it --
    // It ranks after every other tree and asks for room, so it only ever takes where nothing else stands within some 6 m.
    lattice(x0, z0, x1, z1, FILL_STEP, .8, 707, (x, z, r) => {
      const chance = r(), stand = standAt(x, z);
      const closed = ease(stand.spruce + stand.oak * .8 + stand.wet * .65 + stand.pine * .15, .3, .7);
      if (chance >= closed || stand.gap > .2 || gladeAt(x, z) > .3) return;
      // A tree of this cell already standing near would turn the knot away whatever else: ask before asking the ground.
      for (const o of candidates) {
        const need = o.layer === GIANT ? o.space * .5 : (FILL_SPACE + o.space) * .5;
        if (o.layer < OTHER && (o.x - x) ** 2 + (o.z - z) ** 2 < need * need) return;
      }
      const alpine = g.biomeAt(x, z).alpine;
      if (alpine > .3) return;
      let species = speciesOf(stand, r(), alpine);
      // Between wide oaks it is birch that comes up.
      if (species === OAK) species = BIRCH;
      const parts: Part[] = [], shapes: number[][] = [], turn = r() * Math.PI * 2, count = r() < .5 ? 2 : 3;
      for (let k = 0; k < count; k++) {
        const a = turn + k * 2.2 + (r() - .5), off = k ? 2.4 + 1.1 * r() : 0;
        const sx = x + Math.cos(a) * off, sz = z + Math.sin(a) * off, v = r(), w = r();
        if (!inside(sx, sz)) continue;
        const s = groundAt(sx, sz, ground);
        const height = between(HEIGHT[species], .06 + .62 * stand.age + (v - .5) * .4) * (k ? .9 : 1) * stature(species, stand, s.exposed, alpine);
        const width = between(WIDTH[species], .22 + .45 * w);
        const y = foothold(sx, sz, width, alpine); if (y === undefined) continue;
        parts.push({ list: 'trees', item: makeTree(sx, sz, y, species, height, width, r) });
        shapes.push(disc(sx, sz, Math.min(rootPlate(width), 1.05)));
      }
      if (parts.length) add(parts, shapes, .86, .03, CANOPY, FILL_SPACE, r());
    });
    if (treesOnly) { const result = { candidates, scatter }; raw.set(key, result); return result; }

    // ---- snags: dead standing, in wet and old wood -------------------------------------------------------------------
    lattice(x0, z0, x1, z1, 13, .8, 505, (x, z, r) => {
      const chance = r(), stand = standAt(x, z);
      const p = stand.wet * .4 + ease(stand.age, .55, .92) * .2 * (stand.spruce + stand.pine + stand.oak);
      if (chance >= p || !valid(x, z, .3) || slope(x, z) > .6) return;
      const u = r(), size = 3 + 9 * u * u + 4 * stand.age * r(), radius = .13 + .17 * u + .08 * stand.age;
      add([{ list: 'snags', item: { x, z, y: g.heightAt(x, z), size, yaw: r() * Math.PI * 2, variant: radius } }], [disc(x, z, radius + .25)], 1, .8, OTHER, 0, r());
    });
    // ---- boulders: families out of thin soil and the feet of slopes --------------------------------------------------
    lattice(x0 - 5, z0 - 5, x1 + 5, z1 + 5, 17, .8, 606, (fx, fz, r, i, j) => {
      const chance = r(), s = groundAt(fx, fz, ground), b = g.biomeAt(fx, fz);
      const p = .05 + ease(1 - s.soil, .22, .8) * .58 + ease(s.slope, .12, .4) * ease(-s.height, -.2, .5) * .4 + b.alpine * .3;
      if (chance >= p * (1 - ease(s.wet, .6, .9) * .6)) return;
      const downhill = s.slope > .05 ? Math.atan2(-s.gx, -s.gz) : r() * Math.PI * 2;
      const bare = b.alpine > .4 || b.heath > .4, family = `rock:${i},${j}`;
      const big = .62 + .8 * r() * r();
      const stone = (x: number, z: number, size: number, rank: number, m: () => number) => {
        if (!inside(x, z) || !valid(x, z, .58) || slope(x, z) > .7) return;
        const u = m(), variant = bare ? 1 + u * 2 : u < .76 ? m() : 1 + m() * 2;
        add([{ list: 'rubble', item: { x, z, y: g.heightAt(x, z), size, yaw: m() * Math.PI * 2, variant } }],
          [disc(x, z, size * (Math.floor(variant) === 2 ? 1.72 : 1.45))], rank, .2, OTHER, 0, m(), family);
      };
      stone(fx, fz, big, 1, r);
      const medium = 2 + (r() < .5 ? 1 : 0), small = 2 + Math.floor(r() * 3.5);
      for (let k = 0; k < medium; k++) {
        const m = random(mix32(i * 17 + k, j * 17 + k, 607)), size = .3 + .3 * m();
        const angle = downhill + (k - (medium - 1) / 2) * .85 + (m() - .5) * .6, d = (big + size) * (.98 + .25 * m());
        stone(fx + Math.sin(angle) * d, fz + Math.cos(angle) * d, size, 1.25, m);
      }
      for (let k = 0; k < small; k++) {
        const m = random(mix32(i * 19 + k, j * 19 - k, 608)), size = .12 + .14 * m();
        const angle = m() * Math.PI * 2, d = big * (1.55 + 1.3 * m()) + .2;
        stone(fx + Math.sin(angle) * d, fz + Math.cos(angle) * d, size, 1.5, m);
      }
    });
    // Shore outcrops are sparse clusters, not a uniform border of boulders.
    // They share footprint rejection and grounded mesh seating with forest rocks.
    const shore = random(mix32(cx, cz, 609));
    if (WORLD_V2) for (let n = 0; n < 12; n++) {
      const x = (cx + shore()) * CELL, z = (cz + shore()) * CELL, size = .22 + Math.pow(shore(), 2) * 2.3, variant = 1 + shore(), yaw = shore() * Math.PI * 2, luck = shore();
      const d = coastDistance(x, z), lake = lakeDistance(x, z);
      const coastal = d > -3 && d < beachWidth(x, z) + 5, lakeside = lake > -2 && lake < 8;
      if (!(coastal || lakeside) || noise(x * .025 + 12, z * .025) < .56 || slope(x, z) > .72) continue;
      const y = g.heightAt(x, z);
      if (y < SEA_LEVEL - .5) continue;
      add([{ list: 'rubble', item: { x, z, y, size, yaw, variant } }], [disc(x, z, size * 1.55)], 1, .9, OTHER, 0, luck);
    }

    // ---- logs: each from a tree that stood where its root plate is, lying the way the wind threw it --------------------
    /** A fallen trunk from its foot, with the root plate or broken stump it left. */
    const fallen = (footX: number, footZ: number, dir: number, length: number, radius: number, plate: number, rank: number, r: () => number, more?: { dir: number; at: number; length: number; radius: number }) => {
      const dx = Math.sin(dir), dz = Math.cos(dir), x = footX + dx * length * .5, z = footZ + dz * length * .5;
      if (!inside(x, z) || !valid(x, z, .3) || slope(x, z) > .45) return;
      const tipX = footX + dx * length, tipZ = footZ + dz * length;
      if (!valid(footX, footZ, .3) || !valid(tipX, tipZ, .3) || slope(footX, footZ) > .55 || slope(tipX, tipZ) > .55) return;
      const parts: Part[] = [{ list: 'deadfall', item: { x, z, y: g.heightAt(x, z), size: length, yaw: dir, variant: radius } }];
      const shapes = [along(x, z, dir, length, radius * 1.2)];
      if (windfallOf(x, z) === 'uprooted') {
        // It tipped over with its roots: a wall of earth across its foot (forest.ts dressWindfall), which no other trunk may stand in,
        // and no stump left behind.
        const size = radius * (ROOT_PLATE[0] + ROOT_PLATE[1]), px = footX - dx * radius * .2, pz = footZ - dz * radius * .2;
        shapes.push(along(px, pz, dir + Math.PI / 2, size * 1.8, radius * 1.3));
      } else if (plate > 0) {
        const px = footX - dx * plate * .7, pz = footZ - dz * plate * .7;
        // Stump variants from .34 up are the broken ones: a splintered stub or a hollow, rotten plate.
        parts.push({ list: 'stumps', item: { x: px, z: pz, y: g.heightAt(px, pz), size: plate, yaw: r() * Math.PI * 2, variant: .34 + r() * .65 } });
        shapes.push(disc(px, pz, plate));
      }
      // In a windthrow one trunk sometimes came down across another.
      if (more) {
        const mx = footX + dx * length * more.at, mz = footZ + dz * length * more.at;
        if (valid(mx, mz, .3)) {
          parts.push({ list: 'deadfall', item: { x: mx, z: mz, y: g.heightAt(mx, mz), size: more.length, yaw: more.dir, variant: more.radius } });
          shapes.push(along(mx, mz, more.dir, more.length, more.radius * 1.2));
        }
      }
      add(parts, shapes, rank, .5, OTHER, 0, r());
    };
    // The giant that made each gap.
    for (const gap of gapsIn(x0 - 14, z0 - 14, x1 + 14, z1 + 14)) {
      const r = random(mix32(gap.id, gap.id >>> 7, 700));
      if (r() > .94) continue;
      const stand = standAt(gap.x, gap.z), dir = stand.storm + (r() - .5) * .62;
      const length = clamp(gap.r * 1.45 + 2 + 2.5 * gap.age, 5, 11.5), radius = .21 + .12 * gap.age + .07 * stand.wet + .04 * r();
      const back = gap.r * .8 + .3;
      fallen(gap.x - Math.sin(dir) * back, gap.z - Math.cos(dir) * back, dir, length, radius, .46 + .3 * r() + radius * .4, 1, r);
    }
    // A windthrow's trunks, thick on the ground and all one way.
    lattice(x0 - 5, z0 - 5, x1 + 5, z1 + 5, 8.5, .8, 701, (x, z, r) => {
      const chance = r(), stand = standAt(x, z);
      if (chance >= stand.young * .52) return;
      const dir = stand.storm + (r() - .5) * .3, length = 3.6 + 3.8 * r(), radius = .15 + .12 * r();
      const crossing = r() < .14 ? { dir: dir + (r() < .5 ? -.36 : .36), at: .35 + .3 * r(), length: length * .75, radius: radius * .8 } : undefined;
      fallen(x, z, dir, length, radius, r() < .7 ? .3 + .25 * r() : 0, 1.2, r, crossing);
    });
    // And the odd old one rotting in old and wet woods.
    lattice(x0 - 5, z0 - 5, x1 + 5, z1 + 5, 16, .8, 702, (x, z, r) => {
      const chance = r(), stand = standAt(x, z);
      const p = ease(stand.age, .42, .86) * .42 * (stand.spruce + stand.pine + stand.oak) + stand.wet * .24;
      if (chance >= p) return;
      fallen(x, z, stormAt(x, z) + (r() - .5) * .74, 4 + 4.5 * r(), .19 + .13 * stand.age + .07 * r(), r() < .55 ? .34 + .28 * r() : 0, 3, r);
    });

    // ---- stumps: sawn where people worked, broken elsewhere ------------------------------------------------------------
    lattice(x0, z0, x1, z1, 9.5, .85, 800, (x, z, r) => {
      const chance = r();
      if (chance >= .48) return;
      const stand = standAt(x, z), sawn = nearWorkings(x, z);
      const p = sawn ? stand.young * .42 + stand.spruce * .13 + stand.pine * .1 + .05 : ease(stand.age, .5, .9) * .06 + stand.wet * .06 + stand.young * .09 + .008;
      if (chance >= p || !valid(x, z, .5) || slope(x, z) > .5) return;
      const size = .28 + .48 * r();
      add([{ list: 'stumps', item: { x, z, y: g.heightAt(x, z), size, yaw: r() * Math.PI * 2, variant: sawn ? r() * .33 : .34 + r() * .65 } }], [disc(x, z, size * 1.12)], 2, .9, OTHER, 0, r());
    });

    // ---- branches: under the crowns they fell from, and round the logs ------------------------------------------------
    const stick = (x: number, z: number, r: () => number) => {
      if (!inside(x, z) || !valid(x, z, .7) || slope(x, z) > .6) return;
      const size = .35 + r() * 1.2, variant = .45 + r() * .6, yaw = r() * Math.PI * 2;
      add([{ list: 'sticks', item: { x, z, y: g.heightAt(x, z), size, yaw, variant } }], [along(x, z, yaw, size, variant * .04)], 4, .9, OTHER, 0, r());
    };
    const own = candidates.length;
    for (let n = 0; n < own; n++) {
      const c = candidates[n], r = random(mix32(cx * 4099 + n, cz * 7919 - n, 900));
      if (c.layer === CANOPY || c.layer === GIANT || c.layer === VETERAN) {
        const tree = c.parts[0].item as LayoutTree;
        for (let k = c.layer === GIANT ? 3 : 1; k > 0; k--) {
          if (r() > .56) continue;
          const a = r() * Math.PI * 2, d = rootPlate(tree.width) + .3 + r() * 2.4;
          stick(tree.x + Math.cos(a) * d, tree.z + Math.sin(a) * d, r);
        }
      } else if (c.parts[0].list === 'deadfall') {
        const log = c.parts[0].item as LayoutScatter, dx = Math.sin(log.yaw), dz = Math.cos(log.yaw);
        for (let k = 0; k < 4; k++) {
          const t = (r() - .5) * log.size, off = (r() < .5 ? -1 : 1) * (log.variant + .45 + r() * .8);
          stick(log.x + dx * t + dz * off, log.z + dz * t - dx * off, r);
        }
      }
    }
    // ---- leaf litter: drifts under broadleaves, little elsewhere -------------------------------------------------------
    const leaf = random(mix32(cx, cz, 901)), drifts = new Float32Array(25);
    for (let n = 0; n < 25; n++) drifts[n] = .05 + .72 * floorAt(x0 + (n % 5) * 8, z0 + Math.floor(n / 5) * 8).leaves;
    for (let n = 0; n < 190; n++) {
      const x = (cx + leaf()) * CELL, z = (cz + leaf()) * CELL, roll = leaf(), size = .5 + leaf() * 1.3, variant = leaf(), yaw = leaf() * Math.PI * 2;
      const u = (x - x0) / 8, v = (z - z0) / 8, a = Math.min(3, Math.floor(u)), b = Math.min(3, Math.floor(v)), k = b * 5 + a, fu = u - a, fv = v - b;
      if (roll > (drifts[k] * (1 - fu) + drifts[k + 1] * fu) * (1 - fv) + (drifts[k + 5] * (1 - fu) + drifts[k + 6] * fu) * fv || !valid(x, z, .84) || slope(x, z) > .65) continue;
      scatter.push({ x, z, y: g.heightAt(x, z), size, yaw, variant });
    }
    // River gravel participates in the SAME placement test as trees and logs.
    // The photographic bed texture supplies fine pebbles; meshes are sparse.
    const gravel = random(mix32(cx, cz, 902));
    for (let n = 0; n < 82; n++) {
      const x = (cx + gravel()) * CELL, z = (cz + gravel()) * CELL;
      if (g.riverPresence(z) < .8 || Math.abs(x - g.riverX(z)) > 4.7 || slope(x, z) > 1.0) continue;
      const size = .045 + Math.pow(gravel(), 2.2) * (WORLD_V2 && z > 290 ? 1.15 : .30), yaw = gravel() * 6.283, variant = gravel();
      add([{ list: 'river', item: { x, z, y: g.heightAt(x, z), size, yaw, variant } }], [disc(x, z, size * 1.4)], 1, .9, OTHER, 0, gravel());
    }
    const result = { candidates, scatter }; raw.set(key, result); return result;
  }

  // ---- young growth: in patches, where something let the light in --------------------------------------------------------
  /** A patch: a disc, or a band along (x, z)-(bx, bz). `tall` is at its middle. */
  type Patch = { x: number; z: number; r: number; bx?: number; bz?: number; strength: number; tall: number; dense: number; mix: Mix };
  const YOUNG_STEP = 1.75, YOUNG_LIMIT = 220;
  function patchesAround(cx: number, cz: number, near: Candidate[], paths: boolean) {
    const x0 = cx * CELL, z0 = cz * CELL, x1 = x0 + CELL, z1 = z0 + CELL, out: Patch[] = [];
    // In the gap a fallen giant left, most on the side the sun reaches, and on round its rim.
    for (const gap of gapsIn(x0 - 10, z0 - 10, x1 + 10, z1 + 10)) {
      const r = random(mix32(gap.id, gap.id >>> 9, 910));
      out.push({ x: gap.x - SUNWARD.x * gap.r * .2, z: gap.z - SUNWARD.z * gap.r * .2, r: gap.r * (1.04 + .24 * r()), strength: .86, tall: 2 + 4.2 * r(), dense: .64, mix: SEEDLINGS.gap });
    }
    for (const c of near) {
      const main = c.parts[0];
      if (c.layer === GIANT) {
        // A ring of its own young beyond its crown, in two or three clumps.
        const tree = main.item as LayoutTree, r = random(mix32(Math.round(tree.x * 8), Math.round(tree.z * 8), 911)), species = tree.kind >> 1, turn = r() * Math.PI * 2;
        for (let k = 0, n = 2 + (r() < .45 ? 1 : 0); k < n; k++) {
          const a = turn + k * 2.3 + r() * .7, d = 5.6 + 2.6 * r();
          out.push({ x: tree.x + Math.cos(a) * d, z: tree.z + Math.sin(a) * d, r: 1.9 + 1.3 * r(), strength: .84, tall: .9 + 2.6 * r(), dense: .6,
            mix: species === OAK ? SEEDLINGS.oak : species === PINE ? SEEDLINGS.pine : SEEDLINGS.spruce });
        }
      } else if (main.list === 'deadfall') {
        // Seedlings in a row along a rotting trunk.
        const log = main.item as LayoutScatter, r = random(mix32(Math.round(log.x * 8), Math.round(log.z * 8), 912));
        if (r() > .55) continue;
        const dx = Math.sin(log.yaw) * log.size * .42, dz = Math.cos(log.yaw) * log.size * .42;
        out.push({ x: log.x - dx, z: log.z - dz, bx: log.x + dx, bz: log.z + dz, r: log.variant + 1.5, strength: .52, tall: .8 + 1.6 * r(), dense: .5, mix: SEEDLINGS.spruce });
      }
    }
    // Thickets: all over a young stand, here and there in the others, and more where a walker passes within 15 m.
    lattice(x0 - 6, z0 - 6, x1 + 6, z1 + 6, 7.2, .85, 914, (x, z, r) => {
      const chance = r(), stand = standAt(x, z);
      // In a glade there is light, so something young is coming up all through it, whatever the seed year.
      const lit = .6 * gladeAt(x, z) * (1 - stand.heath * .7);
      let p = stand.young * .93 + stand.wet * .24 + stand.oak * .27 + stand.heath * .17 + stand.pine * .055 + stand.spruce * .045;
      if (chance >= p * 2.4 + .14 + lit) return;
      const passed = paths && (toPath(x, z) < 6 || toPath(x + 9, z) < 5 || toPath(x - 9, z) < 5 || toPath(x, z + 9) < 5 || toPath(x, z - 9) < 5);
      if (passed) p = p * 2 + stand.spruce * .12;
      // Seed falls unevenly: thickets stand close together in one place and leave the next bare.
      if (stand.young < .5) p *= 2.1 * ease(noise(x * .047 + 19, z * .047 - 23), .34, .68);
      if (chance >= p + lit) return;
      const u = r();
      if (stand.kind === 'young') out.push({ x, z, r: 3 + 2.6 * r(), strength: .66, tall: 2.2 + 5.6 * u, dense: .42, mix: SEEDLINGS.thicket });
      else if (stand.kind === 'wet') out.push({ x, z, r: 1.8 + 1.5 * r(), strength: .7, tall: 1.2 + 3.2 * u, dense: .55, mix: SEEDLINGS.wet });
      else if (stand.kind === 'oak') out.push({ x, z, r: 2 + 1.6 * r(), strength: .72, tall: 1.1 + 2.6 * u, dense: .94, mix: SEEDLINGS.oak });
      else if (stand.kind === 'heath') out.push({ x, z, r: 2.4 + 1.8 * r(), strength: .6, tall: .7 + 1.5 * u, dense: .9, mix: SEEDLINGS.heath });
      else if (stand.kind === 'pine') out.push({ x, z, r: 2.4 + 1.6 * r(), strength: .64, tall: .9 + 2.8 * u, dense: .75, mix: SEEDLINGS.pine });
      else out.push({ x, z, r: 1.8 + 1.2 * r(), strength: .72, tall: 1 + 2.6 * u, dense: .6, mix: SEEDLINGS.spruce });
      // Out in the open of a glade the thickets spread wider and close up.
      if (lit > .3) { const patch = out[out.length - 1]; patch.r *= 1.45; patch.strength = .84; }
    });
    return out;
  }
  /** A path's margin is light and nobody clears it: young growth all along it, low at the front and taller behind, thick in
   * some stretches and thin in others but nowhere a bare row of trunks. The road's banks the same, beyond its cleared verge. */
  function edgeAt(x: number, z: number, paths: boolean, road: boolean): { value: number; patch: Patch } | undefined {
    let d = paths ? toPath(x, z) : Infinity;
    // Measured from where the verge ends (ROAD.clearTo), as a path's margin is from its trodden edge.
    if (road) d = Math.min(d, roadGap(x, z, 20) - ROAD.clearTo + 1.5);
    if (d < 1.2 || d > 9) return undefined;
    const window = ease(d, 1.2, 2.1) * (1 - ease(d, 5.2, 9));
    const value = window * (.48 + .38 * ease(noise(x * .13 + 31, z * .13 - 17), .32, .68));
    if (value <= .02) return undefined;
    const stand = standAt(x, z);
    const tall = (.9 + 3.3 * ease(d, 2.2, 6)) * (.5 + 1.05 * noise(x * .095 - 5, z * .095 + 12));
    const mix = stand.kind === 'spruce' ? SEEDLINGS.gap : stand.kind === 'wet' ? SEEDLINGS.wet : stand.kind === 'oak' ? SEEDLINGS.oak : stand.kind === 'pine' || stand.kind === 'heath' ? SEEDLINGS.pine : SEEDLINGS.edge;
    return { value: value * (1 - stand.heath * .45), patch: { x, z, r: 1, strength: 1, tall, dense: .8, mix } };
  }
  function growYoung(cx: number, cz: number, near: Candidate[]): YoungTree[] {
    const x0 = cx * CELL, z0 = cz * CELL, paths = pathsNear(x0, z0, x0 + CELL, z0 + CELL), road = roadLowerBound(x0 + CELL / 2, z0 + CELL / 2) < 34;
    const patches = patchesAround(cx, cz, near, paths);
    // The global lattice's points over this cell and two rows round it, so a plant's company counts across the border.
    const i0 = Math.ceil(x0 / YOUNG_STEP) - 1, j0 = Math.ceil(z0 / YOUNG_STEP) - 1, i1 = Math.floor((x0 + CELL) / YOUNG_STEP) + 1, j1 = Math.floor((z0 + CELL) / YOUNG_STEP) + 1;
    const wide = i1 - i0 + 1, deep = j1 - j0 + 1, grown = new Array<{ x: number; z: number; patch: Patch; t: number; seed: number } | undefined>(wide * deep);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      // Three hashes for where it would stand and whether it does; a generator only for those that do.
      const seed = mix32(i, j, 920), x = (i + .5 + (seed / 4294967296 - .5) * .72) * YOUNG_STEP;
      const z = (j + .5 + (mix32(i, j, 921) / 4294967296 - .5) * .72) * YOUNG_STEP, chance = mix32(i, j, 922) / 4294967296;
      let best = 0, lead: Patch | undefined, t = 0, ragged = -1;
      for (const p of patches) {
        const reach = p.r * 1.45;
        let px = p.x, pz = p.z;
        if (p.bx !== undefined) {
          const dx = p.bx - p.x, dz = p.bz! - p.z, k = clamp(((x - p.x) * dx + (z - p.z) * dz) / (dx * dx + dz * dz || 1));
          px += dx * k; pz += dz * k;
        }
        if (Math.abs(x - px) > reach || Math.abs(z - pz) > reach) continue;
        if (ragged < 0) ragged = 1 + (noise(x * .55 + 3, z * .55 - 9) - .5) * .6;
        const d = Math.hypot(x - px, z - pz) / p.r * ragged, value = p.strength * (1 - ease(d, .62, 1.12));
        if (value > best) { best = value; lead = p; t = d; }
      }
      // A margin's value is under .87: where a patch already takes the point there is nothing to ask the paths.
      const edge = (paths || road) && chance >= best && chance < .87 ? edgeAt(x, z, paths, road) : undefined;
      if (edge && edge.value > best) { best = edge.value; lead = edge.patch; t = 0; }
      if (lead && chance < best) grown[(i - i0) * deep + (j - j0)] = { x, z, patch: lead, t, seed };
    }
    // Trunks, stones, stumps and logs the young must stand clear of.
    const solid: Footprint[] = [];
    const stems: { x: number; z: number; r: number }[] = [];
    for (const c of near) {
      if (c.x < x0 - 8 || c.x > x0 + CELL + 8 || c.z < z0 - 8 || c.z > z0 + CELL + 8) continue;
      if (c.layer < OTHER) for (const part of c.parts) stems.push({ x: part.item.x, z: part.item.z, r: .5 * (part.item as LayoutTree).width + .5 });
      else if (c.parts[0].list !== 'sticks') for (const s of c.shapes) solid.push(s);
    }
    const out: YoungTree[] = [];
    for (let i = 1; i < wide - 1; i++) for (let j = 1; j < deep - 1; j++) {
      const p = grown[i * deep + j];
      if (!p || p.x < x0 || p.x >= x0 + CELL || p.z < z0 || p.z >= z0 + CELL) continue;
      // Never a lone one: young trees come up in company.
      let company = 0;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if ((a || b) && grown[(i + a) * deep + j + b]) company++;
      if (company < 2) continue;
      if (stems.some(s => (p.x - s.x) ** 2 + (p.z - s.z) ** 2 < s.r * s.r)) continue;
      if (solid.some(f => segmentDistance(p.x, p.z, f) < f.radius * .85 + .2)) continue;
      if (!valid(p.x, p.z, .42) || slope(p.x, p.z) > .8 || reserved(p.x, p.z, .5)) continue;
      const { patch } = p, r = random(p.seed);
      const species = pick(patch.mix, r());
      // Tallest in the middle of the patch.
      const tall = clamp(patch.tall * (1 - .58 * Math.min(1, p.t) ** 2) * (.72 + .56 * r()), .6, 8);
      const seed = Math.floor(r() * 900000);
      out.push({ x: p.x, z: p.z, y: g.heightAt(p.x, p.z), tall, kind: species * 2 + (seed & 1), yaw: r() * Math.PI * 2, seed, dense: clamp(patch.dense + (r() - .5) * .34) });
      if (out.length >= YOUNG_LIMIT) return out;
    }
    return out;
  }

  function rememberCell(key: string, cell: LayoutCell) {
    accepted.set(key, cell);
    if (accepted.size > 180) accepted.delete(accepted.keys().next().value!);
  }
  return {
    cacheCell(cx: number, cz: number, cell: LayoutCell) {
      const key = `${cx},${cz}`;
      if (!accepted.has(key)) rememberCell(key, cell);
    },
    cell(cx: number, cz: number): LayoutCell {
      const key = `${cx},${cz}`, cached = accepted.get(key); if (cached) return cached;
      const source = rawCell(cx, cz), neighbors: Candidate[] = [];
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) neighbors.push(...rawCell(cx + dx, cz + dz).candidates);
      const cell: LayoutCell = { trees: [], young: [], snags: [], scatter: source.scatter, rubble: [], deadfall: [], sticks: [], stumps: [], river: [], footprints: [] };
      neighbors.sort((a, b) => a.x - b.x);
      for (const c of source.candidates) {
        if (keptOut(neighbors, c)) continue;
        for (const part of c.parts) (cell[part.list] as (LayoutTree | LayoutScatter)[]).push(part.item);
        for (const shape of c.shapes) cell.footprints.push(shape);
      }
      if (withYoung && !treesOnly) cell.young = growYoung(cx, cz, neighbors);
      rememberCell(key, cell);
      if (raw.size > 324) for (const k of raw.keys()) { const [x, z] = k.split(',').map(Number); if (Math.abs(x - cx) > 8 || Math.abs(z - cz) > 8) raw.delete(k); }
      return cell;
    },
    stats() { return { rawCells: raw.size, acceptedCells: accepted.size }; },
  };
}

const sharedLayouts = new WeakMap<Geography['heightAt'], ReturnType<typeof createNaturalLayout>>();
export function naturalLayout(g: Geography) { let layout = sharedLayouts.get(g.heightAt); if (!layout) { layout = createNaturalLayout(g); sharedLayouts.set(g.heightAt, layout); } return layout; }

/** Lowest transformed underside samples are embedded across their footprint,
 * not merely placed relative to terrain at the object's centre. */
export function groundedOrigin(samples: { x: number; y: number; z: number }[], x: number, z: number, heightAt: (x: number, z: number) => number, embed = .025) {
  let y = Infinity; for (const p of samples) y = Math.min(y, heightAt(x + p.x, z + p.z) - p.y - embed); return y;
}
