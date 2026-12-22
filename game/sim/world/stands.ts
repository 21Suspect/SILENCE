/**
 * Which forest stands where (docs/forest.md section 1). A stand is a patch of wood 50 to 150 m across that grew up together
 * on one kind of ground: the site (site.ts) picks it, patch noise breaks the ties between like ground, and its borders are
 * warped into ragged 8 to 20 m seams where the species mix. From the stand come the age of the wood, the gaps where old trees
 * fell, the way the wind threw them, and what the ground is made of (floorAt), so the trees, the plants and the ground's
 * material agree.
 *
 * Pure, and built only on site.ts and noise: the same on every thread and on every height grid.
 */
import { beachWidth, coastDistance, lakeDistance } from './coastal-geography';
import { roadGap } from './road-geometry';
import { ROAD } from './road-profile';
import { blankGround, groundAt, type Ground } from './site';
import { WORLD_V2 } from './world-flags';
import { channelOffset, hash, noise, smooth, treeDensity, WORLD_SEED } from './world-noise';

export const STAND_KINDS = ['pine', 'spruce', 'wet', 'oak', 'young', 'heath'] as const;
export type StandKind = typeof STAND_KINDS[number];
export type Stand = Record<StandKind, number> & {   // weights, sum 1
  kind: StandKind;        // the leading one
  age: number;            // 0 just disturbed .. 1 old growth; patches 40-90 m across
  gap: number;            // 0 closed .. 1 the middle of an opening where a giant fell (6-14 m across, more in old stands)
  storm: number;          // direction the wind threw the trees here (radians: towards (sin, cos) in x, z, as yaw)
};
/** What the ground is made of here, 0..1 each: the terrain bakes it per vertex and the plants read it too. */
export type Floor = { needles: number; leaves: number; moss: number; heather: number; shade: number };
export type StandWeights = Record<StandKind, number> & { kind: StandKind };
/** An opening where a giant fell: its middle and its radius. */
export type Gap = { x: number; z: number; r: number; age: number; id: number };

// The patches move with the seed; value noise itself does not.
const SX = WORLD_SEED * .1931 % 613, SZ = WORLD_SEED * .3717 % 587;
const clamp = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v;
/** How far below the strongest a stand's score may lie and still hold a share: the width of the borders. */
const BAND = .27;

const ground = blankGround(), aside = blankGround();
const scores = new Float64Array(6);
/** A stand answers to the ground some 15 m round a spot, not to the spot alone: at a single point the water along a bank changes
 * so fast that a border would be 3 m wide, where stands meet over 8 to 20 m. Averages into `out` what the scores read. */
function around(x: number, z: number, out: Ground) {
  groundAt(x, z, out);
  out.wet *= .36; out.soil *= .36; out.height *= .36; out.south *= .36; out.exposed *= .36; out.elevation *= .36;
  for (let k = 0; k < 4; k++) {
    const s = groundAt(x + (k === 0 ? 11 : k === 1 ? -11 : 0), z + (k === 2 ? 11 : k === 3 ? -11 : 0), aside);
    out.wet += s.wet * .16; out.soil += s.soil * .16; out.height += s.height * .16; out.south += s.south * .16;
    out.exposed += s.exposed * .16; out.elevation += s.elevation * .16;
  }
  return out;
}
let warpX = 0, warpZ = 0;

/** The weights at (x, z), into `out`. Leaves the warped spot's averaged site in `ground`. */
function weigh(x: number, z: number, out: StandWeights) {
  // Borders are drawn on a warped map: broad tongues some 45 m long, frayed again every 12 m.
  warpX = x + (noise(x * .021 + 17.3 + SX, z * .021 - 4.1 + SZ) - .5) * 26 + (noise(x * .085 - 8.2, z * .085 + 3.7) - .5) * 6;
  warpZ = z + (noise(x * .021 - 31.9 + SX, z * .021 + 12.7 + SZ) - .5) * 26 + (noise(x * .085 + 5.4, z * .085 - 9.6) - .5) * 6;
  const s = around(warpX, warpZ, ground);
  // Each kind has its own patches, some 90 m from one to the next.
  const u = warpX * .0108 + SX, v = warpZ * .0108 + SZ;
  const thin = 1 - s.soil, south = s.south;
  const shorewind = s.coast < 140 ? 1 - smooth(s.coast, beachWidth(warpX, warpZ) + 14, beachWidth(warpX, warpZ) + 85) : 0;
  // Two octaves, so a windthrow or a felling has a ragged outline and not a round one.
  const felled = noise(warpX * .0122 - SZ, warpZ * .0122 + SX) * .76 + noise(warpX * .034 + SZ, warpZ * .034 - SX) * .24;
  // Some shores are bare to the wind, on others the wood comes down to the beach.
  const windward = shorewind > 0 ? .25 + 1.3 * smooth(noise(warpX * .0075 - 13 + SZ, warpZ * .0075 + 29 - SX), .3, .7) : 0;
  // pine: ridges, knolls, thin soil, the coast.
  scores[0] = .11 + smooth(s.height, .1, .75) * .46 + thin * .52 + s.exposed * .2 + smooth(south, .2, .9) * .08
    + (noise(u + 3.7, v + 9.1) - .5) * .6 - s.wet * .45;
  // spruce: the default, mid and north slopes.
  scores[1] = .6 + (noise(u + 41.3, v - 17.9) - .5) * .56 - south * .14 + s.soil * .06 - s.exposed * .22;
  // wet: hollows, streamsides, the lake's shore.
  scores[2] = smooth(s.wet, -.08, .95) * 1.12 - .03 + (noise(u - 23.1, v + 61.7) - .5) * .3;
  // oak: sheltered south slopes and low ground with deep soil.
  scores[3] = .265 + smooth(south, -.1, .45) * .28 + smooth(s.soil, .55, .95) * .2 - s.exposed * .45 - s.wet * .25
    - smooth(s.height, .2, .7) * .32 - smooth(s.elevation, 20, 45) * .6 + (noise(u + 77.9, v + 33.3) - .5) * 1.0;
  // young: a windthrow, burn or felling, on ground that can carry a thick new wood.
  scores[4] = smooth(felled, .57, .84) * 1.3 - thin * .32 - s.wet * .35 - s.exposed * .25;
  // heath: wind-cut coast and high ground.
  scores[5] = -.06 + s.exposed * .5 + thin * .22 + shorewind * windward * .34 + smooth(s.elevation, 26, 55) * .55 - s.wet * .35
    + (noise(u - 57.2, v - 71.4) - .5) * .4;
  let top = -Infinity, lead = 0;
  for (let k = 0; k < 6; k++) if (scores[k] > top) { top = scores[k]; lead = k; }
  let sum = 0;
  for (let k = 0; k < 6; k++) { const w = scores[k] - top + BAND; scores[k] = w > 0 ? w * w : 0; sum += scores[k]; }
  out.pine = scores[0] / sum; out.spruce = scores[1] / sum; out.wet = scores[2] / sum;
  out.oak = scores[3] / sum; out.young = scores[4] / sum; out.heath = scores[5] / sum;
  out.kind = STAND_KINDS[lead];
  return out;
}

const blankStand = (): Stand => ({ pine: 0, spruce: 0, wet: 0, oak: 0, young: 0, heath: 0, kind: 'spruce', age: 0, gap: 0, storm: 0 });

/** Age of the wood, from 55 m patches; freshly disturbed where the stand is young. Uses the warped spot of the last weigh(). */
function ageAt(young: number) {
  const a = smooth(noise(warpX * .018 + 91.7 - SX, warpZ * .018 - 44.2 + SZ), .2, .8);
  return a + (.07 + .2 * noise(warpX * .03 - 3, warpZ * .03 + 8) - a) * young;
}

/** The island's prevailing wind blows in from the sea (-Z) and throws trees towards +Z and a little to +X. */
const WIND = Math.atan2(.45, .9) + (hash(WORLD_SEED * .071 + 3.3, 7.7) - .5) * .5;
/** Turned a little by the land, over hundreds of metres. Uses the warped spot's gradient of the last weigh(). */
function stormFrom(x: number, z: number, s: Ground) {
  const across = Math.sin(WIND) * s.gz - Math.cos(WIND) * s.gx;
  return WIND + (noise(x * .0045 + SX, z * .0045 - SZ) - .5) * .9 + Math.max(-.25, Math.min(.25, across * 1.1));
}
const stormGround = blankGround();
export function stormAt(x: number, z: number) { return stormFrom(x, z, groundAt(x, z, stormGround)); }

/** 0 closed wood .. 1 a glade: a natural opening some 15 to 30 m across with grass and young growth, where the wood is thin
 * (treeDensity, which the mist reads too), on about a tenth of the land. The trees and floorAt both read it. */
export const gladeAt = (x: number, z: number) =>
  (1 - smooth(treeDensity(x, z), .36, .62)) * smooth(noise(x * .042 + 57.3 + SX, z * .042 - 21.9 + SZ), .49, .68);

/** Is a disc of radius r at (x, z) over water, beach or the road, where nothing grew that could have fallen? */
function barren(x: number, z: number, r: number) {
  if (Math.abs(z) < 570 && channelOffset(x, z) < 5 + r * .5) return true;
  if (WORLD_V2 && (lakeDistance(x, z) < r || coastDistance(x, z) < beachWidth(x, z) + r * .5)) return true;
  return roadGap(x, z, 20) < ROAD.clearTo + r * .5;
}

// Gaps: at most one in each 22 m square, where an old tree has come down. Cached by square.
const GAP_CELL = 22, gapCells = new Map<number, Gap | null>();
const gapWeights = blankStand();
function gapIn(i: number, j: number) {
  const k = (i + 4096) * 8192 + (j + 4096);
  let gap = gapCells.get(k);
  if (gap !== undefined) return gap;
  const roll = (n: number) => hash(i * 1.618 + n * 17.13 + SX, j * 2.414 - n * 9.71 + SZ);
  const x = (i + .18 + .64 * roll(1)) * GAP_CELL, z = (j + .18 + .64 * roll(2)) * GAP_CELL;
  const w = weigh(x, z, gapWeights), age = ageAt(w.young);
  // Old closed woods lose the most giants; heath has none to lose and a young stand is open already. In closed spruce a
  // walker comes on a lit opening within sight every 40 to 70 m.
  const chance = (.14 + .36 * age * age) * (w.spruce + w.oak * .75 + w.pine * .45 + w.wet * .6);
  gap = roll(3) < chance ? { x, z, r: 3 + roll(4) * (1.4 + 2.6 * age), age, id: k } : null;
  if (gap && barren(x, z, gap.r)) gap = null;
  gapCells.set(k, gap);
  if (gapCells.size > 4000) gapCells.delete(gapCells.keys().next().value!);
  return gap;
}
function gapAt(x: number, z: number) {
  const ci = Math.floor(x / GAP_CELL), cj = Math.floor(z / GAP_CELL);
  let open = 0, frayed = -1;
  for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
    const g = gapIn(i, j);
    if (!g) continue;
    const dx = x - g.x, dz = z - g.z;
    if (Math.abs(dx) > g.r * 1.6 || Math.abs(dz) > g.r * 1.6) continue;
    if (frayed < 0) frayed = 1 + (noise(x * .24 + 11, z * .24 - 6) - .5) * .6;
    open = Math.max(open, 1 - smooth(Math.hypot(dx, dz) / (g.r * frayed), .5, 1.2));
  }
  return open;
}
/** The openings whose middle lies in the rectangle. */
export function gapsIn(x0: number, z0: number, x1: number, z1: number) {
  const out: Gap[] = [];
  for (let i = Math.floor(x0 / GAP_CELL); i <= Math.floor(x1 / GAP_CELL); i++)
    for (let j = Math.floor(z0 / GAP_CELL); j <= Math.floor(z1 / GAP_CELL); j++) {
      const g = gapIn(i, j);
      if (g && g.x >= x0 && g.x < x1 && g.z >= z0 && g.z < z1) out.push(g);
    }
  return out;
}

/** Only the stands' weights, for half the price of the whole stand. */
export function standWeightsAt(x: number, z: number, out: StandWeights = blankStand()) { return weigh(x, z, out); }

// The shares of grove (oak and wet) and heath (heath, and thinly the open pine ridges) that biomeAt asks for, on a 16 m
// lattice read bilinearly: the ground bake asks at every vertex, and its biomes must change without a step (a metre shifts a
// share by .06 at most).
const WOOD = 16, WOOD_SIDE = 8, WOOD_POINTS = WOOD_SIDE + 1, woodTiles = new Map<number, Float32Array>();
const woodWeights = blankStand(), woodCorner = new Int32Array(4);
export function groveHeathAt(x: number, z: number, out: [number, number]) {
  const u = x / WOOD, v = z / WOOD, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
  const tx = Math.floor(i / WOOD_SIDE), tz = Math.floor(j / WOOD_SIDE), k = (tx + 4096) * 8192 + (tz + 4096);
  let tile = woodTiles.get(k);
  if (!tile) {
    tile = new Float32Array(WOOD_POINTS * WOOD_POINTS * 2).fill(NaN);
    woodTiles.set(k, tile);
    if (woodTiles.size > 400) woodTiles.delete(woodTiles.keys().next().value!);
  }
  woodCorner[0] = ((j - tz * WOOD_SIDE) * WOOD_POINTS + (i - tx * WOOD_SIDE)) * 2; woodCorner[1] = woodCorner[0] + 2;
  woodCorner[2] = woodCorner[0] + WOOD_POINTS * 2; woodCorner[3] = woodCorner[2] + 2;
  for (let c = 0; c < 4; c++) {
    const at = woodCorner[c];
    if (tile[at] === tile[at]) continue;
    const w = weigh((i + (c & 1)) * WOOD, (j + (c >> 1)) * WOOD, woodWeights);
    tile[at] = w.oak + w.wet * .85; tile[at + 1] = w.heath + w.pine * .3;
  }
  const w0 = (1 - fu) * (1 - fv), w1 = fu * (1 - fv), w2 = (1 - fu) * fv, w3 = fu * fv;
  const [a, b, c, d] = woodCorner;
  out[0] = Math.min(1, tile[a] * w0 + tile[b] * w1 + tile[c] * w2 + tile[d] * w3);
  out[1] = Math.min(1, tile[a + 1] * w0 + tile[b + 1] * w1 + tile[c + 1] * w2 + tile[d + 1] * w3);
  return out;
}

export function standAt(x: number, z: number): Stand {
  // The gap first: a square not yet cached weighs its own middle, which would overwrite this spot's scratch values.
  const gap = gapAt(x, z);
  const out = blankStand();
  weigh(x, z, out);
  out.age = ageAt(out.young);
  out.storm = stormFrom(x, z, ground);
  out.gap = gap;
  return out;
}

const floorStand = blankStand();
export function floorAt(x: number, z: number): Floor {
  const gap = gapAt(x, z), w = weigh(x, z, floorStand), age = ageAt(w.young), s = ground;
  const wet = s.wet, thin = 1 - s.soil;
  // Crowns overhead, as placement.ts plants them: closed by stand, closer in older wood, open in gaps and glades, and none on
  // rock too steep for a root or high on the mountain.
  const glade = gladeAt(x, z);
  const shade = clamp((w.spruce * .94 + w.oak * .74 + w.wet * .6 + w.pine * .4 + w.young * .34 + w.heath * .08)
    * (.78 + .26 * age) * (1 - glade * .85) * (1 - gap * .8) * (1 - smooth(s.slope, .55, .8)) * (1 - smooth(s.elevation, 44, 100) * .7));
  const soaked = smooth(wet, .42, .75);
  // A northern spruce wood stands in moss: feather moss in carpets of some 5 to 12 m, needles between them and wherever the crowns close.
  const carpet = w.spruce ? smooth(noise(x * .13 + 2.7, z * .13 - 7.3), .3, .56) * (1 - .55 * smooth(shade, .8, .97)) : 0;
  const needles = clamp((w.spruce * (.98 - .56 * carpet) + w.pine * .6 + w.young * .25 + w.wet * .12) * (1 - soaked * .7) * (1 - gap * .55) * (1 - glade * .55) * (1 - thin * .35));
  // (The wind clears a glade of its leaves: its floor is turf.)
  const leaves = clamp((w.oak * .98 + w.wet * .5 + w.young * .34 + w.spruce * .04 + w.heath * .08) * (.86 + .34 * smooth(-s.height, 0, .6)) * (1 - glade * .8));
  const moss = clamp(smooth(wet, .16, .62) * .72 + Math.max(0, -s.south) * .34 + w.spruce * (.34 + .44 * carpet) + w.wet * .24
    + Math.max(gap * .14, glade * .5) * (1 - w.heath) - s.exposed * .2 - w.oak * .12 - w.young * .1);
  const heather = clamp((w.heath * .92 + w.pine * .66 + w.young * .24 + w.spruce * .02) * (1 - smooth(wet, .22, .52))
    * (1 - shade * .34) * (.8 + .45 * thin));
  return { needles, leaves, moss, heather, shade };
}
export const standCacheStats = () => ({ gapSquares: gapCells.size });
