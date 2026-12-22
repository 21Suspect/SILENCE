/**
 * What a piece of ground is like to grow on (docs/forest.md section 1): slope, aspect, relief, water, soil and exposure. The
 * forest's chain of causes starts here: stands.ts reads it, and through the stands the trees, the floor's plants and the
 * ground's material, so a fern, a moss patch and the moss in the ground shader stand in the same hollow for one reason.
 *
 * Built only from landform() (never heightAt: the far forest bakes on another height grid and must get the same stands), pure
 * noise and the analytic distances to the sea, the lake and the rivers. Sampled on an 8 m lattice in cached tiles and read
 * bilinearly. landform() costs about 4 us, so its values are kept on the same lattice and shared by every point whose slope
 * or surrounding means need them.
 */
import { beachWidth, coastDistance, lakeDistance, LAKE_LEVEL } from './coastal-geography';
import { WORLD_V2 } from './world-flags';
import { landform } from './world-landform';
import { channelOffset, noise, rockMask, smooth, warped, waterHeightAt, WORLD_SEED } from './world-noise';

export type Site = {
  slope: number;      // rise over run
  south: number;      // -1 north-facing .. 1 south-facing, scaled by the slope
  height: number;     // -1 hollow or valley floor .. 0 mid-slope .. 1 ridge or knoll (landform against its means at 24 and 70 m)
  wet: number;        // 0 dry .. 1 waterlogged: hollows, flat ground low over the river and lake; less on slopes and ridges
  soil: number;       // 0 bare rock .. 1 deep (rockMask, slope, ridges)
  exposed: number;    // 0 sheltered .. 1 open to the sea wind (coast distance, height, ridge)
};
/** What stands.ts also needs from the same raster: the land's own height, metres inland and its gradient. */
export type Ground = Site & { elevation: number; coast: number; gx: number; gz: number };

/** Towards the noon sun on this island (render/world/sky.ts solarDirection turns it 35 degrees from -Z towards -X). "South" is
 * this way: the slopes it faces are the warm ones. */
export const SUNWARD = { x: -Math.sin(35 * Math.PI / 180), z: -Math.cos(35 * Math.PI / 180) };

const STEP = 8;
const clamp = (v: number, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const key = (a: number, b: number) => (a + 4096) * 8192 + (b + 4096);

// The land's height at lattice points, in tiles of 16 x 16 points (128 m), NaN until asked for.
const LAND = 16, landTiles = new Map<number, Float32Array>();
let landKey = NaN, landTile: Float32Array | undefined;
function land(i: number, j: number) {
  const tx = Math.floor(i / LAND), tz = Math.floor(j / LAND), k = key(tx, tz);
  let tile = k === landKey ? landTile : landTiles.get(k);
  if (!tile) {
    tile = new Float32Array(LAND * LAND).fill(NaN);
    landTiles.set(k, tile);
    if (landTiles.size > 320) landTiles.delete(landTiles.keys().next().value!);
  }
  landKey = k; landTile = tile;
  const at = (j - tz * LAND) * LAND + (i - tx * LAND);
  let h = tile[at];
  if (h !== h) h = tile[at] = Math.fround(landform(i * STEP, j * STEP));
  return h;
}

// Eight points round a lattice point at about 24 and 70 m.
const NEAR = [[3, 0], [-3, 0], [0, 3], [0, -3], [2, 2], [-2, 2], [2, -2], [-2, -2]] as const;
const FAR = [[9, 0], [-9, 0], [0, 9], [0, -9], [6, 6], [-6, 6], [6, -6], [-6, -6]] as const;
const SEEP_X = WORLD_SEED * .173 % 500, SEEP_Z = WORLD_SEED * .291 % 500;

const CHANNELS = 10;
function compute(i: number, j: number, out: Float32Array, at: number) {
  const x = i * STEP, z = j * STEP, h = land(i, j);
  const gx = (land(i + 1, j) - land(i - 1, j)) / (2 * STEP), gz = (land(i, j + 1) - land(i, j - 1)) / (2 * STEP);
  const slope = Math.hypot(gx, gz);
  // Downhill is -(gx, gz); how far it looks towards the sun, growing with the steepness.
  const south = slope > 1e-6 ? clamp(-(gx * SUNWARD.x + gz * SUNWARD.z) / slope, -1, 1) * smooth(slope, 0, .3) : 0;
  let near = 0, far = 0;
  for (const [a, b] of NEAR) near += land(i + a, j + b);
  for (const [a, b] of FAR) far += land(i + a, j + b);
  // Against the land 24 m round it (a knoll, a dip) and 70 m round it (a ridge, a valley). Across the island the first
  // difference is within 2 m for nineteen points in twenty, the second within 2 m for half of them.
  const rise = h - far / 8;
  const height = clamp(clamp((h - near / 8) / 1.8, -1, 1) * .55 + clamp(rise / 6, -1, 1) * .55, -1, 1);
  const hollow = smooth(-height, .05, .7), flat = 1 - smooth(slope, .05, .25);
  const coast = WORLD_V2 ? coastDistance(x, z) : 4000;
  // Water: low ground along the streams (side channels too) and round the lake, hollows, and perched seeps on the flats.
  let shore = 0;
  const river = channelOffset(x, z), presence = 1 - smooth(Math.abs(z), 548, 592);
  if (river < 34) shore = (1 - smooth(river, 7, 34)) * (1 - smooth(h - waterHeightAt(z), .7, 4.5)) * presence;
  if (WORLD_V2) {
    const lake = lakeDistance(x, z);
    if (lake < 50) shore = Math.max(shore, (1 - smooth(lake, 6, 50)) * (1 - smooth(h - LAKE_LEVEL, .8, 4.5)));
  }
  const seep = smooth(noise(x * .0125 + SEEP_X, z * .0125 - SEEP_Z), .56, .8);
  // The hollows behind the dunes drain through their sand: only inland of them does a dip hold water.
  const inland = WORLD_V2 && coast < 110 ? smooth(coast, beachWidth(x, z) + 8, beachWidth(x, z) + 70) : 1;
  const wet = clamp(shore * (.65 + .35 * flat) + hollow * inland * (.32 + .42 * flat) + seep * flat * (.3 + .35 * smooth(-height, -.2, .3))
    - smooth(slope, .2, .55) * .35 - smooth(height, 0, .5) * .4)
    // Under a mountain (the land 70 m round standing well above) lies talus, which drains.
    * (1 - smooth(-rise, 7, 16) * .55);
  const [u, v] = warped(x, z);
  const sand = WORLD_V2 && coast < 100 ? 1 - smooth(coast, beachWidth(x, z), beachWidth(x, z) + 45) : 0;
  const soil = clamp(1 - rockMask(u, v) * .8 - smooth(slope, .2, .7) * .55 - smooth(height, .15, .85) * .4
    - smooth(h, 34, 90) * .55 - sand * .45 + hollow * .15);
  const exposed = clamp((1 - smooth(coast, 25, 190)) * .72 + smooth(height, .1, .85) * .34 + smooth(h, 9, 24) * .12
    + smooth(h, 22, 75) * .5 - hollow * .25);
  out[at] = slope; out[at + 1] = south; out[at + 2] = height; out[at + 3] = wet; out[at + 4] = soil; out[at + 5] = exposed;
  out[at + 6] = h; out[at + 7] = coast; out[at + 8] = gx; out[at + 9] = gz;
}

// Site tiles: 8 x 8 lattice cells (64 m), with their far edges, so one bilinear read stays inside one tile.
const SIDE = 8, POINTS = SIDE + 1, tiles = new Map<number, Float32Array>();
let lastKey = NaN, lastTile: Float32Array | undefined;
/** More than the whole island's tiles, under 2 MB. */
const TILE_LIMIT = 520;
const corners = new Int32Array(4);

/** Fills `out` with the site at (x, z) and returns it. */
export function groundAt(x: number, z: number, out: Ground) {
  const u = x / STEP, v = z / STEP, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
  const tx = Math.floor(i / SIDE), tz = Math.floor(j / SIDE), k = key(tx, tz);
  let tile = k === lastKey ? lastTile! : tiles.get(k);
  if (!tile) {
    tile = new Float32Array(POINTS * POINTS * CHANNELS).fill(NaN);
    tiles.set(k, tile);
    if (tiles.size > TILE_LIMIT) tiles.delete(tiles.keys().next().value!);
  }
  lastKey = k; lastTile = tile;
  const li = i - tx * SIDE, lj = j - tz * SIDE;
  corners[0] = (lj * POINTS + li) * CHANNELS; corners[1] = corners[0] + CHANNELS;
  corners[2] = corners[0] + POINTS * CHANNELS; corners[3] = corners[2] + CHANNELS;
  for (let c = 0; c < 4; c++) if (tile[corners[c]] !== tile[corners[c]]) compute(i + (c & 1), j + (c >> 1), tile, corners[c]);
  const w0 = (1 - fu) * (1 - fv), w1 = fu * (1 - fv), w2 = (1 - fu) * fv, w3 = fu * fv;
  const a = corners[0], b = corners[1], c = corners[2], d = corners[3];
  out.slope = tile[a] * w0 + tile[b] * w1 + tile[c] * w2 + tile[d] * w3;
  out.south = tile[a + 1] * w0 + tile[b + 1] * w1 + tile[c + 1] * w2 + tile[d + 1] * w3;
  out.height = tile[a + 2] * w0 + tile[b + 2] * w1 + tile[c + 2] * w2 + tile[d + 2] * w3;
  out.wet = tile[a + 3] * w0 + tile[b + 3] * w1 + tile[c + 3] * w2 + tile[d + 3] * w3;
  out.soil = tile[a + 4] * w0 + tile[b + 4] * w1 + tile[c + 4] * w2 + tile[d + 4] * w3;
  out.exposed = tile[a + 5] * w0 + tile[b + 5] * w1 + tile[c + 5] * w2 + tile[d + 5] * w3;
  out.elevation = tile[a + 6] * w0 + tile[b + 6] * w1 + tile[c + 6] * w2 + tile[d + 6] * w3;
  out.coast = tile[a + 7] * w0 + tile[b + 7] * w1 + tile[c + 7] * w2 + tile[d + 7] * w3;
  out.gx = tile[a + 8] * w0 + tile[b + 8] * w1 + tile[c + 8] * w2 + tile[d + 8] * w3;
  out.gz = tile[a + 9] * w0 + tile[b + 9] * w1 + tile[c + 9] * w2 + tile[d + 9] * w3;
  return out;
}

export const blankGround = (): Ground => ({ slope: 0, south: 0, height: 0, wet: 0, soil: 0, exposed: 0, elevation: 0, coast: 0, gx: 0, gz: 0 });
const scratch = blankGround();
export function siteAt(x: number, z: number): Site {
  const s = groundAt(x, z, scratch);
  return { slope: s.slope, south: s.south, height: s.height, wet: s.wet, soil: s.soil, exposed: s.exposed };
}
/** For tests and the tools: how much is held. */
export const siteCacheStats = () => ({ tiles: tiles.size, landTiles: landTiles.size, bytes: tiles.size * POINTS * POINTS * CHANNELS * 4 + landTiles.size * LAND * LAND * 4 });
