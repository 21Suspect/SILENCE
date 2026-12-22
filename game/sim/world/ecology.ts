import { noise, smooth, structureClearance } from './world';
import { beachWidth, coastDistance } from './coastal-geography';
import { WORLD_V2 } from './world-flags';
import { floorAt, gladeAt, gapsIn, standAt, STAND_KINDS, type Gap, type Stand, type StandKind } from './stands';
import { siteAt, type Site } from './site';
import type { LayoutCell } from './placement';

/**
 * Where the forest-floor plants grow. Pure (no three.js): undergrowth.ts draws what this returns, far-plants-worker.ts bakes
 * the island's from it. Every layer comes from here, the grass too.
 *
 * Under everything lies a low layer of small plants (`HERBS`, `WISPS`): bilberry and lingonberry shoots, wood sorrel,
 * seedlings, little ferns and thin grass, each standing by itself a hand or two apart, in drifts that fade out over a metre or
 * two; the moss and needles they stand in are the ground's. Over it the floor grows in drifts (docs/forest.md section 5), not as a sprinkle:
 *   - the stand decides what (stands.ts): each has two or three plants of its own; a closed spruce wood is moss with bilberry and
 *     fern in half of it, and bare only where the crowns shut out the light;
 *   - a drift is a patch 4 to 15 m across round a seed on a 7.5 m lattice, closed inside, its plants biggest in the middle,
 *     its rim ragged with a few stragglers past it, and where two drifts meet their plants mix;
 *   - a gap where a giant fell (stands.ts gapsIn) takes a drift of its own, closed like a carpet round the opening;
 *   - light decides who can stand where: the actual crowns overhead and the stand's shade; grass only in the light;
 *   - anchors: nothing inside a trunk, rock, stump or log; bilberry round stumps, fern arched over logs, skirts at rocks;
 *   - paths: trodden ground stays bare, the margins in the light take grass and bracken, and what grows by a path leans off it.
 */
export const FLORA = ['bilberry', 'heather', 'bracken', 'sedge', 'bramble', 'lichen', 'fern', 'grass', 'tuft', 'marram', 'herb', 'wisp'] as const;
export type Flora = typeof FLORA[number];
/** The low layer's kinds: a plant of flora 'herb' or 'wisp' has its kind's place here as its variant
 * (render/world/floor-cards.ts builds them: herbs of the floor atlas's leaves, wisps painted by floor-textures.ts). */
export const HERBS = ['sprig', 'sprigb', 'lingon', 'heath', 'crowberry', 'seedling', 'frond'] as const;
export const WISPS = ['blades', 'bladesb', 'sorrel', 'daisy', 'hawkweed'] as const;
export type HerbKind = typeof HERBS[number];
export type WispKind = typeof WISPS[number];

export type GrownPlant = {
  flora: Flora; x: number; z: number; size: number; yaw: number; variant: number; tint: number;
  /** Autumn. Bracken: 1 a frond gone rust, else 0. Bilberry: the share of its leaves gone red. Grass: of its blades gone straw. */
  turn: number;
  /** The top's lean in radians, towards +x and +z: away from paths, over a log. */
  leanX: number; leanZ: number;
  /** The ground's own colour here (linear albedo), which the plant's foot takes. */
  soilR: number; soilG: number; soilB: number;
};

/** Over the atlas's colour, per low plant, in HERBS' and WISPS' order. */
const LOW_TINT: Record<'herb' | 'wisp', readonly (readonly [number, number, number])[]> = {
  herb: [[.52, .57, .55], [.6, .58, .5], [.38, .44, .55], [.66, .66, .6], [.4, .6, .42], [.68, .82, .55], [.38, .46, .34]],
  // Painted in their own colours (floor-textures.ts).
  wisp: [[1, 1, .96], [.96, .94, .88], [1, 1, 1], [1, 1, 1], [1, 1, 1]],
};
/** size: the render scale range (1 the modelled size); spacing: its lattice, m; light: what it needs; closure: how much of the
 * lattice a drift's middle fills; drift: radius range, m; maxExclusion: how far into paths and yards it goes. */
/** How many shapes each plant has (undergrowth.ts builds them; bracken's four green fronds, then its three rust ones). */
export const SHAPES: Record<Flora, number> = { bilberry: 4, heather: 4, bracken: 4, sedge: 3, bramble: 3, lichen: 2, fern: 4, grass: 4, tuft: 4, marram: 3, herb: HERBS.length, wisp: WISPS.length };
const RUST_SHAPES = 3;
/** Which shape a grown plant is drawn as. */
export function shapeOf(p: GrownPlant) {
  return p.flora === 'bracken' && p.turn ? SHAPES.bracken + p.variant % RUST_SHAPES : p.variant % SHAPES[p.flora];
}
/** The colour over the atlas (linear, 1 as photographed), drawn near and far alike: a drift shares a hue, grass and sedge lean
 * to straw as they die back. */
export function tintOf(p: GrownPlant): [number, number, number] {
  const t = p.tint;
  switch (p.flora) {
    // The low layer's own greens: the fern's hue, a third less saturated, at .06 to .1 (the atlas's leaves are .11 to .18).
    case 'herb': case 'wisp': {
      const [r, g, b] = LOW_TINT[p.flora][p.variant % SHAPES[p.flora]], warm = .09 * Math.sin(p.yaw * 5.3);
      return [t * r * (1 + warm), t * g, t * b * (1 - 1.5 * warm)];
    }
    case 'grass': case 'tuft': return [t, t, t * .95];
    case 'sedge': return [t, t, t * .94];
    // Sea-green with some straw in it; bleached whole (1.55, 1.34, .98) it stood out as pale tufts on dark soil.
    case 'marram': return [t * .98, t * 1.06, t * .84];
    // The scan is a winter heather, brown to the tips (.65 as green as it is red): in leaf it is a dark green.
    case 'heather': return [t * .72, t * 1.02, t * .92];
    // The atlas's bracken is half again as pale and yellower than its bilberry (.146 against .096 linear): brought to the
    // same green, or a drift of it far off stood out as a yellow band.
    case 'bracken': return [t * .7, t * .76, t * .74];
    // Pale, not white: under the torch a full-strength pad reads as paper.
    // Reindeer lichen is by far the palest thing on the floor (.225 linear in the atlas, the moss .06): at its full albedo it
    // stood out bone white under the torch.
    case 'lichen': return [t * .64, t * .67, t * .58];
    // Bilberry: the photographed leaf is .9 as red as it is green, and in the sun's warm light a drift of it went straw. In leaf it is
    // a fresh green.
    default: return [t * .62, t * .84, t * .72];
  }
}

/** The far plants (far-plants.ts): which are drawn past the streamed ring; one of every `every` of them, drawn `widen` times
 * as broad so the drift keeps its cover, gone over `out` metres. Lichen and short tufts are under a pixel by then. */
export const FAR: Partial<Record<Flora, { every: number; widen: number; out: readonly [number, number] }>> = {
  bilberry: { every: 6, widen: 2.3, out: [75, 105] }, heather: { every: 6, widen: 2.3, out: [75, 105] },
  bracken: { every: 2, widen: 1.35, out: [125, 165] }, sedge: { every: 2, widen: 1.4, out: [80, 110] }, marram: { every: 4, widen: 1.9, out: [80, 110] },
  bramble: { every: 1, widen: 1, out: [105, 145] }, fern: { every: 2, widen: 1.35, out: [125, 165] }, grass: { every: 2, widen: 1.7, out: [65, 90] },
};
/** A plant's height against its width, which its shape number varies. */
export const stretchOf = (p: GrownPlant) => p.flora === 'herb' || p.flora === 'wisp' ? 1 : (.86 + .28 * (p.variant % 8) / 7) * (p.flora === 'bilberry' || p.flora === 'heather' ? .8 : 1);

type Trait = { size: readonly [number, number]; spacing: number; light: number; closure: number; drift: readonly [number, number]; maxExclusion: number };
export const TRAITS: Record<Flora, Trait> = {
  // Ferns touch inside their drifts: a fern is 0.7 to 1.2 m across and they stand 0.85 m apart.
  bilberry: { size: [.72, 1.3], spacing: .38, light: .15, closure: .96, drift: [3.2, 6], maxExclusion: .34 },
  heather: { size: [.72, 1.26], spacing: .43, light: .34, closure: .93, drift: [3.2, 6], maxExclusion: .36 },
  bracken: { size: [.78, 1.12], spacing: .74, light: .22, closure: .9, drift: [2.8, 5.8], maxExclusion: .34 },
  sedge: { size: [.76, 1.28], spacing: .56, light: .12, closure: .88, drift: [3, 5.6], maxExclusion: .34 },
  bramble: { size: [.62, .96], spacing: 1.05, light: .26, closure: .86, drift: [2.2, 4.4], maxExclusion: .2 },
  lichen: { size: [1.25, 2.1], spacing: .36, light: .3, closure: .7, drift: [1.6, 3.6], maxExclusion: .34 },
  fern: { size: [1.08, 1.78], spacing: .85, light: 0, closure: .95, drift: [2.8, 5.6], maxExclusion: .34 },
  grass: { size: [.62, 1.35], spacing: .42, light: .42, closure: .9, drift: [2.4, 5.4], maxExclusion: .56 },
  tuft: { size: [.62, 1.35], spacing: .42, light: .36, closure: .7, drift: [2, 4], maxExclusion: .64 },
  marram: { size: [.62, 1.05], spacing: .6, light: 0, closure: .72, drift: [1.5, 3], maxExclusion: .9 },
  herb: { size: [.82, 1.2], spacing: .33, light: 0, closure: .93, drift: [0, 0], maxExclusion: .3 },
  wisp: { size: [.82, 1.2], spacing: .33, light: 0, closure: .93, drift: [0, 0], maxExclusion: .3 },
};

/** Low shrubs are drawn this much larger and flatter (stretchOf): the same height, a fifth broader, the carpet closes. */
const SPREAD: Partial<Record<Flora, number>> = { bilberry: 1.22, heather: 1.18 };
/** The plants that may stand alone past their drift's rim. A lone frond or cane reads as set there by hand. */
const STRAGGLES = new Set<Flora>(['bilberry', 'heather', 'lichen', 'grass', 'tuft', 'sedge']);

/** Each stand's drifts: the share of seeds that are each plant's (before the ground's suitability), `none` bare. */
export const MIX: Record<StandKind, Partial<Record<Flora, number>> & { none: number }> = {
  pine: { heather: .46, bilberry: .46, lichen: .2, grass: .12, none: .03 },
  // Five sixths of it was bare, and more than half the island is spruce: it read as empty brown ground between good trees.
  spruce: { bilberry: .33, fern: .21, bracken: .05, none: .47 },
  wet: { fern: .46, sedge: .5, none: .04 },
  oak: { bramble: .27, fern: .28, bracken: .28, none: .17 },
  young: { grass: .34, bilberry: .27, bracken: .33, none: .06 },
  heath: { heather: .5, grass: .36, bilberry: .12, none: .02 },
};
/** How wide each stand's drifts spread: the open floors close up, a shaded one keeps to its patches. */
export const FILL: Record<StandKind, number> = { pine: 1.2, spruce: 1.05, wet: 1.2, oak: 1.08, young: 1.06, heath: 1.2 };

/** How well a plant does on this ground, against the stand's share for it. */
function suits(f: Flora, site: Site, shade: number) {
  switch (f) {
    case 'bilberry': return 1 - smooth(site.wet, .6, .86);
    case 'heather': return (1 - smooth(site.wet, .34, .64)) * (1 - shade * .45);
    case 'lichen': return (.35 + 1.6 * smooth(1 - site.soil, .2, .65)) * (1 - smooth(site.wet, .3, .55));
    case 'fern': return .25 + 1.5 * smooth(site.wet, .3, .72);
    case 'sedge': return .3 + 1.35 * smooth(site.wet, .3, .7);
    case 'bracken': return (1 - smooth(site.wet, .55, .82)) * (.4 + .6 * smooth(site.soil, .2, .6));
    case 'bramble': return smooth(site.soil, .38, .68) * (1 - smooth(site.wet, .5, .8));
    case 'grass': case 'tuft': return 1 - smooth(shade, .42, .76);
    default: return 1;
  }
}

export type EcologyWorld = {
  heightAt: (x: number, z: number) => number;
  /** `beach` false: without the sea's shore, where this module has rules of its own. */
  exclusion: (x: number, z: number, beach?: boolean) => number;
  /** The forest layout (placement.ts): trees, rubble, deadfall and stumps, in 32 m cells. */
  layoutCell: (cx: number, cz: number) => LayoutCell;
  radius: number;
  /** For tests: the stands, floor, site and gaps in place of the world's (stands.ts, site.ts). */
  standAt?: typeof standAt; floorAt?: typeof floorAt; siteAt?: typeof siteAt; gapsIn?: typeof gapsIn; gladeAt?: typeof gladeAt;
};

/** Integer hash in 0..1, independent of streaming order. */
function roll(a: number, b: number, salt: number) {
  let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(salt, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
const clamp = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v;

/** Linear albedo of the ground's layers (measured on public/textures/ground), for the plants' feet. */
const GROUND = { bare: [.095, .07, .023], needles: [.086, .06, .028], leaves: [.112, .076, .029], moss: [.052, .068, .017], heather: [.074, .054, .032], turf: [.06, .074, .029] } as const;

type Drift = { x: number; z: number; r: number; flora: Flora | undefined; p1: number; p2: number; turn: number; tint: number; vigour: number; boost: number };
type Anchors = {
  trees: { x: number; z: number; r: number; crown: number; dense: number }[];
  logs: { ax: number; az: number; bx: number; bz: number; r: number }[];
  rocks: { x: number; z: number; r: number }[];
  stumps: { x: number; z: number; r: number }[];
};
const DRIFT = 7.5, MAX_DRIFT = 6.8;
/** Points per side of a cell's rasters: the fine one (paths, light) and the coarse one (ground colour, water, gaps). */
const FINE = 9, COARSE = 5;
/** `sun`: how much a pine heath's or a heath's spot is a heather spot (a knoll's top, a slope facing the sun, dry). */
type Raster = { e: Float32Array; light: Float32Array; soil: Float32Array; wet: Float32Array; sun: Float32Array; open: Float32Array;
  /** Coarse, for the low layer: the stands' weights (STAND_KINDS' order), the shade overhead and the glades. */
  kinds: Float32Array; shade: Float32Array; glade: Float32Array };

/** The small plants of each stand: `cover`, the share of its floor their drifts take, and which plant where (a second noise,
 * patches of 2 to 3 m with mixed borders: below each figure its plant). */
const UNDER: Record<StandKind | 'glade', { cover: number; patches: readonly (readonly [number, HerbKind | WispKind])[] }> = {
  pine: { cover: .84, patches: [[.36, 'heath'], [.47, 'crowberry'], [.6, 'lingon'], [1, 'sprig']] },
  spruce: { cover: .74, patches: [[.36, 'sorrel'], [.5, 'frond'], [.56, 'seedling'], [.8, 'sprig'], [1, 'lingon']] },
  wet: { cover: .8, patches: [[.42, 'sorrel'], [.56, 'blades'], [.64, 'frond'], [1, 'bladesb']] },
  oak: { cover: .78, patches: [[.46, 'sorrel'], [.54, 'seedling'], [.62, 'frond'], [1, 'blades']] },
  young: { cover: .72, patches: [[.42, 'sprig'], [.5, 'seedling'], [.58, 'sorrel'], [1, 'blades']] },
  heath: { cover: .86, patches: [[.42, 'heath'], [.56, 'crowberry'], [1, 'bladesb']] },
  glade: { cover: .92, patches: [[.42, 'blades'], [.62, 'bladesb'], [.7, 'sorrel'], [1, 'blades']] },
};
/** Flowers: the side of the square that holds one group at most. */
const FLOWERS = 15;

export function createEcology(world: EcologyWorld, cellSize = 6.4) {
  const LAYOUT = 32;
  const stands = world.standAt ?? standAt, floors = world.floorAt ?? floorAt, sites = world.siteAt ?? siteAt, gaps = world.gapsIn ?? gapsIn, glades = world.gladeAt ?? gladeAt;
  const rasters = new Map<string, Raster>();
  const drifts = new Map<number, Drift>();
  const gapDrifts = new Map<number, Drift[]>();

  function anchorsAround(x0: number, z0: number, x1: number, z1: number, margin: number): Anchors {
    const out: Anchors = { trees: [], logs: [], rocks: [], stumps: [] };
    const inside = (x: number, z: number, m: number) => x > x0 - m && x < x1 + m && z > z0 - m && z < z1 + m;
    for (let cx = Math.floor((x0 - margin) / LAYOUT); cx <= Math.floor((x1 + margin) / LAYOUT); cx++)
      for (let cz = Math.floor((z0 - margin) / LAYOUT); cz <= Math.floor((z1 + margin) / LAYOUT); cz++) {
        const cell = world.layoutCell(cx, cz);
        for (const t of cell.trees) {
          if (!inside(t.x, t.z, margin)) continue;
          // As atmosphere.ts's canopy map: a crown of radius 15% of the tree's height (2 to 5.5 m); some crowns let more through.
          const tall = 31 * t.height;
          // Blocked: the trunk and its root flare (the trunk collider is .44 x width + .08), not the whole reserved footprint.
          out.trees.push({ x: t.x, z: t.z, r: .55 * t.width + .12, crown: Math.min(5.5, Math.max(2, tall * .15)), dense: .72 + .28 * Math.abs(Math.sin(t.x * 12.9898 + t.z * 78.233) * 43758.5453 % 1) });
        }
        // Young trees and snags (placement.ts) stand on their own feet too.
        const more = cell as LayoutCell & { young?: { x: number; z: number; tall: number }[]; snags?: { x: number; z: number; variant: number }[] };
        for (const y of more.young ?? []) if (inside(y.x, y.z, margin)) out.trees.push({ x: y.x, z: y.z, r: Math.min(.5, .1 + y.tall * .05), crown: Math.min(2.2, .4 + y.tall * .28), dense: .9 });
        for (const s of more.snags ?? []) if (inside(s.x, s.z, margin)) out.stumps.push({ x: s.x, z: s.z, r: s.variant * 1.2 + .05 });
        for (const r of cell.rubble) if (inside(r.x, r.z, margin)) out.rocks.push({ x: r.x, z: r.z, r: r.size * 1.1 });
        for (const s of cell.stumps) if (inside(s.x, s.z, margin)) out.stumps.push({ x: s.x, z: s.z, r: s.size * 1.02 });
        for (const d of cell.deadfall) {
          if (!inside(d.x, d.z, margin + d.size * .5)) continue;
          const dx = Math.sin(d.yaw) * d.size * .5, dz = Math.cos(d.yaw) * d.size * .5;
          out.logs.push({ ax: d.x - dx, az: d.z - dz, bx: d.x + dx, bz: d.z + dz, r: d.variant + .08 });
        }
      }
    return out;
  }
  function canopy(x: number, z: number, trees: Anchors['trees']) {
    let cover = 0;
    for (const t of trees) {
      const dx = x - t.x, dz = z - t.z, d2 = dx * dx + dz * dz;
      if (d2 >= t.crown * t.crown) continue;
      const k = Math.min(1, (1 - Math.sqrt(d2) / t.crown) / .65);
      cover = Math.max(cover, t.dense * k * k * (3 - 2 * k));
    }
    return cover;
  }

  /** 1 on the beach's sand, 0 where turf has closed over it (the sand's own edge is the ground shader's: gone 8 m behind the beach). */
  const sand = (x: number, z: number) => 1 - smooth(coastDistance(x, z), beachWidth(x, z) + 1, beachWidth(x, z) + 7);

  function rasterFor(cx: number, cz: number, anchors?: Anchors) {
    const key = `${cx},${cz}`;
    let raster = rasters.get(key);
    if (raster) return raster;
    const x0 = cx * cellSize, z0 = cz * cellSize;
    anchors ??= anchorsAround(x0, z0, x0 + cellSize, z0 + cellSize, 6);
    raster = { e: new Float32Array(FINE * FINE), light: new Float32Array(FINE * FINE), soil: new Float32Array(COARSE * COARSE * 3), wet: new Float32Array(COARSE * COARSE), sun: new Float32Array(COARSE * COARSE), open: new Float32Array(COARSE * COARSE),
      kinds: new Float32Array(COARSE * COARSE * STAND_KINDS.length), shade: new Float32Array(COARSE * COARSE), glade: new Float32Array(COARSE * COARSE) };
    const shade = raster.shade, gap = new Float32Array(COARSE * COARSE), shoreward = WORLD_V2 && coastDistance(x0 + cellSize / 2, z0 + cellSize / 2) < 70;
    for (let j = 0; j < COARSE; j++) for (let i = 0; i < COARSE; i++) {
      const x = x0 + i * cellSize / (COARSE - 1), z = z0 + j * cellSize / (COARSE - 1), at = j * COARSE + i;
      const f = floors(x, z), s = stands(x, z);
      const total = f.needles + f.leaves + f.moss + f.heather, bare = Math.max(0, 1 - total), sum = total + bare, turf = 1 - smooth(f.shade, .1, .42);
      for (let k = 0; k < 3; k++) raster.soil[at * 3 + k] = (GROUND.needles[k] * f.needles + GROUND.leaves[k] * f.leaves + GROUND.moss[k] * f.moss + GROUND.heather[k] * f.heather + (GROUND.bare[k] + (GROUND.turf[k] - GROUND.bare[k]) * turf) * bare) / sum;
      const site = sites(x, z);
      raster.wet[at] = site.wet;
      raster.open[at] = s.pine;
      raster.sun[at] = clamp(.75 * smooth(site.height, .15, .8) + .65 * smooth(site.south, -.05, .5) - .6 * smooth(site.wet, .2, .5));
      shade[at] = f.shade; gap[at] = s.gap;
      for (let k = 0; k < STAND_KINDS.length; k++) raster.kinds[at * STAND_KINDS.length + k] = s[STAND_KINDS[k]];
      raster.glade[at] = glades(x, z);
    }
    for (let j = 0; j < FINE; j++) for (let i = 0; i < FINE; i++) {
      const x = x0 + i * cellSize / (FINE - 1), z = z0 + j * cellSize / (FINE - 1), at = j * FINE + i;
      const e = shoreward ? Math.max(world.exclusion(x, z, false), sand(x, z)) : world.exclusion(x, z), edge = smooth(e, .04, .2) * (1 - smooth(e, .4, .62));
      const s = sample(shade, COARSE, i / (FINE - 1) * (COARSE - 1), j / (FINE - 1) * (COARSE - 1), 1, 0);
      const g = sample(gap, COARSE, i / (FINE - 1) * (COARSE - 1), j / (FINE - 1) * (COARSE - 1), 1, 0);
      raster.e[at] = e;
      // The crowns actually overhead and the stand's own shade; a gap and a path's edge let more through.
      raster.light[at] = clamp(.55 * (1 - canopy(x, z, anchors.trees)) + .45 * (1 - s) + .35 * g + .3 * edge);
    }
    rasters.set(key, raster);
    if (rasters.size > 900) rasters.delete(rasters.keys().next().value!);
    return raster;
  }
  /** Bilinear read of a `side` x `side` raster at (u, v) in points. */
  function sample(data: Float32Array, side: number, u: number, v: number, stride: number, channel: number) {
    const i = Math.min(side - 2, Math.max(0, Math.floor(u))), j = Math.min(side - 2, Math.max(0, Math.floor(v))), fu = u - i, fv = v - j;
    const at = (j * side + i) * stride + channel, down = at + side * stride;
    return (data[at] * (1 - fu) + data[at + stride] * fu) * (1 - fv) + (data[down] * (1 - fu) + data[down + stride] * fu) * fv;
  }

  /** What a drift of a seed here would be: the stands' shares, weighed by the ground, with `u` picking among them. */
  const chosen = { flora: undefined as Flora | undefined, fill: 1 };
  function choose(x: number, z: number, u: number) {
    const stand: Stand = stands(x, z), site = sites(x, z), shade = floors(x, z).shade;
    const weight: number[] = new Array(FLORA.length).fill(0);
    let none = 0;
    chosen.fill = 0;
    for (const kind of STAND_KINDS) {
      const w = stand[kind];
      if (!w) continue;
      const mix = MIX[kind];
      none += w * mix.none;
      chosen.fill += w * FILL[kind];
      for (const f of Object.keys(mix) as (Flora | 'none')[]) if (f !== 'none') weight[FLORA.indexOf(f)] += w * mix[f]!;
    }
    // The drier rim of a wet wood goes to grass, not to bare ground.
    if (stand.wet) weight[FLORA.indexOf('grass')] += stand.wet * .8 * (1 - smooth(site.wet, .3, .62));
    // A glade is grass among whatever its stand grows, with little bare floor: the light's own carpet.
    const glade = glades(x, z);
    if (glade) { weight[FLORA.indexOf('grass')] += glade * .9 * (1 - smooth(site.wet, .55, .8)); none *= 1 - .7 * glade; }
    let total = none;
    for (let k = 0; k < FLORA.length; k++) { if (weight[k]) weight[k] *= suits(FLORA[k], site, shade); total += weight[k]; }
    let at = u * total;
    chosen.flora = undefined;
    for (let k = 0; k < FLORA.length; k++) { at -= weight[k]; if (at < 0) { chosen.flora = FLORA[k]; break; } }
    return chosen;
  }
  function seedOf(ix: number, iz: number) {
    return { x: (ix + .12 + .76 * roll(ix, iz, 601)) * DRIFT, z: (iz + .12 + .76 * roll(ix, iz, 602)) * DRIFT };
  }
  function turnOf(flora: Flora | undefined, x: number, z: number, u: number) {
    switch (flora) {
      // Rust comes first where the ground is wet and in young woods.
      case 'bracken': { const s = stands(x, z); return .06 + .34 * u + .2 * Math.max(s.young, s.wet); }
      case 'bilberry': return .02 + .2 * u * u;
      case 'grass': case 'tuft': return .12 + .32 * u;
      case 'marram': return .15 + .35 * u;
      default: return 0;
    }
  }
  function drift(ix: number, iz: number) {
    const key = (ix + 4096) * 8192 + (iz + 4096);
    let d = drifts.get(key);
    if (d) return d;
    const { x, z } = seedOf(ix, iz);
    // A third of the seeds take their west or south neighbour's choice, so drifts of one plant run together into larger ones.
    const copy = roll(ix, iz, 606);
    const from = copy < .17 ? seedOf(ix - 1, iz) : copy < .34 ? seedOf(ix, iz - 1) : { x, z };
    const { flora, fill } = choose(from.x, from.z, copy < .17 ? roll(ix - 1, iz, 603) : copy < .34 ? roll(ix, iz - 1, 603) : roll(ix, iz, 603));
    const t = flora ? TRAITS[flora] : undefined;
    d = { x, z, r: t ? Math.min(MAX_DRIFT, (t.drift[0] + (t.drift[1] - t.drift[0]) * roll(ix, iz, 604) ** 1.3) * fill) : 0, flora, p1: roll(ix, iz, 607) * 6.28, p2: roll(ix, iz, 608) * 6.28,
      turn: turnOf(flora, x, z, roll(ix, iz, 609)), tint: .9 + .2 * roll(ix, iz, 605), vigour: .88 + .24 * roll(ix, iz, 610), boost: 0 };
    drifts.set(key, d);
    if (drifts.size > 6000) drifts.delete(drifts.keys().next().value!);
    return d;
  }
  /** A gap's own drift, the carpet round the opening (and in a wide one a taller clump in its middle). */
  function gapDrift(g: Gap): Drift[] {
    let list = gapDrifts.get(g.id);
    if (list) return list;
    const s = stands(g.x, g.z), site = sites(g.x, g.z), ix = Math.floor(g.x * 3), iz = Math.floor(g.z * 3);
    const flora: Flora = site.wet > .55 || s.kind === 'wet' ? 'fern' : s.kind === 'heath' ? 'heather' : s.kind === 'young' ? 'grass' : s.kind === 'oak' ? 'bracken' : 'bilberry';
    const make = (f: Flora, r: number, boost: number, salt: number): Drift => ({ x: g.x, z: g.z, r, flora: f, p1: roll(ix, iz, salt) * 6.28, p2: roll(ix, iz, salt + 1) * 6.28,
      turn: turnOf(f, g.x, g.z, roll(ix, iz, salt + 2)), tint: .95 + .14 * roll(ix, iz, salt + 3), vigour: 1.05, boost });
    list = [make(flora, g.r * 1.2 + 1.2, .35, 620)];
    if (g.r > 4 && flora === 'bilberry' && roll(ix, iz, 630) < .6) list.push(make(roll(ix, iz, 631) < .5 ? 'bracken' : 'fern', g.r * .5, .9, 640));
    gapDrifts.set(g.id, list);
    if (gapDrifts.size > 2000) gapDrifts.delete(gapDrifts.keys().next().value!);
    return list;
  }

  /** The drifts that can reach the square. */
  function driftsNear(x0: number, z0: number, x1: number, z1: number) {
    const out: Drift[] = [];
    // A drift's ragged rim reaches 1.45 radii from its seed.
    const margin = MAX_DRIFT * 1.45;
    for (let ix = Math.floor((x0 - margin) / DRIFT); ix <= Math.floor((x1 + margin) / DRIFT); ix++)
      for (let iz = Math.floor((z0 - margin) / DRIFT); iz <= Math.floor((z1 + margin) / DRIFT); iz++) {
        const d = drift(ix, iz);
        if (d.flora && d.x + d.r * 1.45 > x0 && d.x - d.r * 1.45 < x1 && d.z + d.r * 1.45 > z0 && d.z - d.r * 1.45 < z1) out.push(d);
      }
    for (const g of gaps(x0 - 16, z0 - 16, x1 + 16, z1 + 16)) for (const d of gapDrift(g))
      if (d.x + d.r * 1.45 > x0 && d.x - d.r * 1.45 < x1 && d.z + d.r * 1.45 > z0 && d.z - d.r * 1.45 < z1) out.push(d);
    return out;
  }
  /** The drift a point belongs to and how deep in it: 1 at the seed, 0 at its ragged rim, below 0 outside. Where two drifts
   * overlap, `u` picks between them, the deeper the likelier, so one begins in the edge of the last. */
  const hit = { drift: undefined as Drift | undefined, depth: -1 };
  function pick(x: number, z: number, near: Drift[], u: number) {
    // The rim frays on a warped map.
    const wx = x + (noise(x * .33 + 5.1, z * .33) - .5) * 1.7, wz = z + (noise(x * .33, z * .33 + 9.3) - .5) * 1.7;
    let a: Drift | undefined, da = -.3, sa = -.3, b: Drift | undefined, db = -.3, sb = -.3;
    for (const d of near) {
      const dx = wx - d.x, dz = wz - d.z, d2 = dx * dx + dz * dz, reach = d.r * 1.62;
      if (d2 > reach * reach) continue;
      const th = Math.atan2(dz, dx), r = d.r * (1 + .2 * Math.sin(3 * th + d.p1) + .12 * Math.sin(5 * th + d.p2));
      const depth = 1 - Math.sqrt(d2) / r, score = depth + (depth > 0 ? d.boost : 0);
      if (score > sa) { b = a; db = da; sb = sa; a = d; da = depth; sa = score; }
      else if (score > sb) { b = d; db = depth; sb = score; }
    }
    if (b && da > 0 && db > 0 && sa - sb < .32) {
      const wa = sa * sa, wb = sb * sb;
      if (u * (wa + wb) > wa) { hit.drift = b; hit.depth = db; return hit; }
    }
    hit.drift = a; hit.depth = da;
    return hit;
  }

  /** What a drift grows at a spot. On a pine heath one patch holds heather on its top and sunny side, bilberry
   * on the shady one, and pale lichen in small pads on the dry crown: the three meet, none has a knoll to itself. */
  function grows(flora: Flora, x: number, z: number, open: number, sun: number): Flora {
    if (open < .5 || (flora !== 'bilberry' && flora !== 'heather' && flora !== 'lichen')) return flora;
    if (sun > .3 && noise(x * .55 - 7.3, z * .55 + 4.1) > .7 - .08 * sun) return 'lichen';
    const heathy = sun * 1.3 + (noise(x * .27 + 3.7, z * .27 - 1.9) - .5) * 1.3;
    return heathy > .62 ? 'heather' : heathy < .3 ? 'bilberry' : flora === 'lichen' ? 'heather' : flora;
  }

  const segment = (x: number, z: number, l: Anchors['logs'][number]) => {
    const dx = l.bx - l.ax, dz = l.bz - l.az, t = Math.max(0, Math.min(1, ((x - l.ax) * dx + (z - l.az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - l.ax - dx * t, z - l.az - dz * t);
  };
  /** Whether something solid stands there: 0 blocked, else how thinned by a trunk's roots and litter (1 not at all). */
  function room(x: number, z: number, a: Anchors, spare = 0) {
    let thin = 1;
    for (const t of a.trees) {
      const dx = x - t.x, dz = z - t.z, d2 = dx * dx + dz * dz, r = t.r + spare;
      if (d2 < r * r) return 0;
      if (d2 < (r + .6) * (r + .6)) thin = Math.min(thin, .5 + .83 * (Math.sqrt(d2) - r));
    }
    for (const r of a.rocks) if ((x - r.x) ** 2 + (z - r.z) ** 2 < (r.r + spare) ** 2) return 0;
    for (const s of a.stumps) if ((x - s.x) ** 2 + (z - s.z) ** 2 < (s.r + spare) ** 2) return 0;
    for (const l of a.logs) if (segment(x, z, l) < l.r + spare) return 0;
    return thin;
  }

  /** 1 against a stump, a log or a stone, 0 from 1.2 m off them: the small plants gather there. */
  function against(x: number, z: number, a: Anchors) {
    let d = 9;
    for (const r of a.rocks) d = Math.min(d, Math.hypot(x - r.x, z - r.z) - r.r);
    for (const s of a.stumps) d = Math.min(d, Math.hypot(x - s.x, z - s.z) - s.r);
    for (const l of a.logs) d = Math.min(d, segment(x, z, l) - l.r);
    return 1 - smooth(d, .3, 1.2);
  }

  /** The small plant at a spot and the chance of it there, or nothing: a drift of the stand's own kinds, or between the drifts
   * a thin, uneven scatter of blades and shoots. `u` picks the stand where two meet, `v` whether a glade's grass has it. */
  function under(x: number, z: number, u: number, v: number, kinds: (k: number) => number, shade: number, sun: number, glade: number, beside: number): readonly [HerbKind | WispKind, number] | undefined {
    let total = 0;
    for (let k = 0; k < STAND_KINDS.length; k++) total += kinds(k);
    let at = u * total, stand: StandKind | 'glade' = STAND_KINDS[0];
    for (let k = 0; k < STAND_KINDS.length; k++) { at -= kinds(k); if (at < 0) { stand = STAND_KINDS[k]; break; } }
    // A glade's own plants take over as the wood opens (a half-open knoll keeps its stand's).
    if (v < smooth(glade, .4, .9)) stand = 'glade';
    const { cover, patches } = UNDER[stand];
    // Less under the densest spruce crowns; a pine knoll thins towards its sunny top.
    const share = cover * (stand === 'spruce' ? 1 - .6 * smooth(shade, .66, .94) : stand === 'pine' ? 1 - .25 * smooth(sun, .7, .95) : 1);
    // Half of this noise lies above .5, a fifth above .65: the edge at which `share` of the ground is grown.
    const n = noise(x * .24 + 3.7, z * .24 - 9.1) * .72 + noise(x * .9 - 4, z * .9 + 2) * .28, edge = .5 + (.5 - share) * .52;
    // The lattice is fine enough for a glade, nine to the metre; a drift in the wood takes two in three of it.
    const drift = smooth(n, edge - .11, edge + .11) * (stand === 'glade' ? 1 : .68);
    const dark = stand === 'spruce' ? .8 * smooth(shade, .66, .94) : 0;
    const between = .3 * smooth(noise(x * .9 + 7.1, z * .9 - 3.3), .34, .72) * (1 - dark) * (1 - .6 * (stand === 'pine' ? smooth(sun, .7, .95) : 0));
    const chance = Math.max(drift, between) + .6 * beside * (1 - .8 * dark);
    if (chance <= .004) return undefined;
    const q = noise(x * .36 - 11.7, z * .36 + 5.3) * .78 + noise(x * 1.5 + 2.1, z * 1.5 - 6.4) * .22 - (stand === 'pine' ? (sun - .5) * .15 : 0);
    if (drift < between) return [stand === 'pine' ? (q < .5 ? 'lingon' : 'blades') : q < .4 ? 'blades' : q < .55 ? 'bladesb' : 'sprig', chance];
    return [(patches.find(([below]) => q < below) ?? patches[patches.length - 1])[1], chance];
  }

  /** Every plant of one cell. Deterministic: the same cell always grows the same plants. `distant`: only what the far plants
   * draw (the low layer is not seen past 36 m). */
  function grow(cx: number, cz: number, distant = false): GrownPlant[] {
    const x0 = cx * cellSize, z0 = cz * cellSize, x1 = x0 + cellSize, z1 = z0 + cellSize;
    const anchors = anchorsAround(x0, z0, x1, z1, 6);
    const raster = rasterFor(cx, cz, anchors);
    const plants: GrownPlant[] = [];
    const fine = (data: Float32Array, x: number, z: number) => sample(data, FINE, (x - x0) / cellSize * (FINE - 1), (z - z0) / cellSize * (FINE - 1), 1, 0);
    const coarse = (data: Float32Array, x: number, z: number, stride = 1, channel = 0) => sample(data, COARSE, (x - x0) / cellSize * (COARSE - 1), (z - z0) / cellSize * (COARSE - 1), stride, channel);
    // The shore: marram on the sand above the beach and nothing else; it thins out into the turf behind. It had that whole strip of
    // 18 m to itself, most of it soil: straw tufts dotted over bare brown ground.
    const middleCoast = WORLD_V2 ? coastDistance(x0 + cellSize / 2, z0 + cellSize / 2) : 1e4;
    const nearShore = middleCoast < 70;
    const dune = (x: number, z: number) => {
      if (!nearShore) return false;
      const c = coastDistance(x, z), w = beachWidth(x, z);
      return c > w * .78 && c < w + 3;
    };
    const near = driftsNear(x0, z0, x1, z1);

    /** Puts a plant down if the ground allows it; returns whether it stands. */
    function put(flora: Flora, x: number, z: number, grown: number, turn: number, tint: number, gx: number, gz: number, salt: number, lean?: readonly [number, number]) {
      if (Math.hypot(x, z) > world.radius - 55 || (Math.abs(x + 18) < 2.2 && Math.abs(z + 46) < 2.2 && Math.hypot(x + 18, z + 46) < 2.1)) return false;
      // (A low plant on untrodden ground is clear of every yard and wall already: the exclusion says so, and the search costs.)
      if (WORLD_V2 && ((flora !== 'herb' && flora !== 'wisp') || fine(raster.e, x, z) > .01) && structureClearance(x, z) < (flora === 'tuft' || flora === 'grass' ? .1 : .3)) return false;
      const t = TRAITS[flora], r0 = roll(gx, gz, salt + 3);
      // Away from paths: the top leans off the trodden side.
      let [leanX, leanZ] = lean ?? [0, 0];
      const e = fine(raster.e, x, z);
      if (!lean && e > .01) {
        const ex = fine(raster.e, Math.min(x1, x + .8), z) - fine(raster.e, Math.max(x0, x - .8), z);
        const ez = fine(raster.e, x, Math.min(z1, z + .8)) - fine(raster.e, x, Math.max(z0, z - .8));
        const g = Math.hypot(ex, ez);
        if (g > 1e-3) { const k = Math.min(.34, e * 1.6) / g; leanX = -ex * k; leanZ = -ez * k; }
      }
      const variant = Math.floor(roll(gx, gz, salt + 5) * 64);
      plants.push({ flora, x, z, size: (t.size[0] + (t.size[1] - t.size[0]) * r0) * grown * (SPREAD[flora] ?? 1), yaw: roll(gx, gz, salt + 4) * Math.PI * 2, variant,
        tint: tint * (.95 + .1 * roll(gx, gz, salt + 6)), turn: flora === 'bracken' ? +(roll(gx, gz, salt + 7) < turn) : turn, leanX, leanZ,
        soilR: coarse(raster.soil, x, z, 3, 0), soilG: coarse(raster.soil, x, z, 3, 1), soilB: coarse(raster.soil, x, z, 3, 2) });
      return true;
    }
    /** The share of a plant's chance left on trodden ground and in shade. */
    function ground(flora: Flora, x: number, z: number) {
      const t = TRAITS[flora], e = fine(raster.e, x, z);
      if (e >= t.maxExclusion) return 0;
      return (1 - smooth(e, t.maxExclusion * .3, t.maxExclusion)) * smooth(fine(raster.light, x, z), t.light - .12, t.light + .1);
    }
    /** Each lattice candidate of `flora` over the cell. */
    function lattice(flora: Flora, salt: number, each: (x: number, z: number, gx: number, gz: number) => void) {
      const n = Math.round(cellSize / TRAITS[flora].spacing), step = cellSize / n;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const gx = cx * n + i, gz = cz * n + j;
        each(x0 + (i + .5 + (roll(gx, gz, salt) - .5) * .9) * step, z0 + (j + .5 + (roll(gx, gz, salt + 1) - .5) * .9) * step, gx, gz);
      }
    }

    // The drifts.
    const species = new Set<Flora>();
    for (const d of near) species.add(d.flora!);
    if (species.has('grass')) species.add('tuft');
    if ((species.has('bilberry') || species.has('heather') || species.has('lichen')) && Math.max(...raster.open) >= .5)
      for (const f of ['bilberry', 'heather', 'lichen'] as const) species.add(f);
    for (const flora of FLORA) {
      if (!species.has(flora) || flora === 'marram') continue;
      // A grass drift's rim and thin places grow short tufts, its middle the tall swards.
      const source: Flora = flora === 'tuft' ? 'grass' : flora;
      const salt = 700 + FLORA.indexOf(flora) * 31;
      lattice(flora, salt, (x, z, gx, gz) => {
        const open = coarse(raster.open, x, z), sun = coarse(raster.sun, x, z);
        const h = pick(x, z, near, roll(gx, gz, salt + 8));
        let d = h.drift, depth = h.depth;
        const own = !!d && grows(d.flora!, x, z, open, sun) === source;
        if (!own) {
          // A few of the neighbouring drift stand half a metre to two metres inside this one.
          if (!d || depth <= 0 || roll(gx, gz, salt + 9) >= .24) return;
          const a = roll(gx, gz, salt + 10) * 6.283, r = .5 + 1.5 * roll(gx, gz, salt + 11);
          const o = pick(x + Math.cos(a) * r, z + Math.sin(a) * r, near, .5);
          if (!o.drift || o.depth <= 0 || grows(o.drift.flora!, x, z, open, sun) !== source) return;
          d = o.drift; depth = .16;
        }
        if (!d || (flora === 'tuft' && depth > .3)) return;
        if (flora === 'grass' && depth <= .08) return;
        // Closed in the middle, ragged at the rim, a few stragglers past it.
        let p = depth > 0 ? TRAITS[flora].closure * (.22 + .78 * smooth(depth, 0, .24)) : STRAGGLES.has(flora) ? .12 * (1 + depth / .22) : 0;
        // Sedge stands in knots of tussocks with moss between, not at even distances.
        if (flora === 'sedge') p *= .2 + 1.1 * smooth(noise(x * 1.15 + 3.3, z * 1.15 - 8.1), .34, .62);
        // Grass too, less: evenly spaced tufts of one size read as planted out.
        else if (flora === 'grass' || flora === 'tuft') p *= .35 + 1.1 * smooth(noise(x * 1.35 - 6.2, z * 1.35 + 4.9), .34, .62);
        if (p <= 0) return;
        p *= ground(flora, x, z);
        if (p <= 0) return;
        p *= room(x, z, anchors);
        if (p <= 0 || roll(gx, gz, salt + 2) >= p || dune(x, z)) return;
        // Biggest in the middle of its drift, down to half-size sprigs at the rim. A wet wood's sedge is short on its drier ground.
        const low = flora === 'sedge' ? .6 + .4 * smooth(coarse(raster.wet, x, z), .3, .65) : 1;
        // And no two neighbours alike: a metre or so of bigger plants, then of smaller. Lichen's pads stay pads to the rim.
        const rim = flora === 'lichen' ? .8 + .25 * smooth(depth, 0, .4) : .5 + .55 * smooth(depth, 0, .6);
        put(flora, x, z, rim * d.vigour * low * (.76 + .48 * noise(x * .9 + 13.7, z * .9 - 5.2)), flora === source && d.flora === source ? d.turn * (depth < .3 ? 1.25 : 1) : flora === 'bilberry' ? .1 : 0, d.tint, gx, gz, salt);
      });
    }

    // Path margins in the light: grass and bracken, in runs a few metres long.
    let low = 1, high = 0;
    for (const e of raster.e) { low = Math.min(low, e); high = Math.max(high, e); }
    if (high > .04 && low < .5) {
      for (const flora of ['grass', 'tuft', 'bracken'] as const) {
        const salt = 1100 + FLORA.indexOf(flora) * 31;
        lattice(flora, salt, (x, z, gx, gz) => {
          const e = fine(raster.e, x, z);
          const margin = smooth(e, .02, .1) * (1 - smooth(e, .3, .5));
          if (margin <= 0) return;
          const run = noise(x * .21 + (flora === 'bracken' ? 31 : 0), z * .21 - 7);
          if (flora === 'bracken') { const s = stands(x, z); if (s.young + s.oak < .5) return; }
          const p = margin * (flora === 'bracken' ? .9 * smooth(run, .66, .72) : flora === 'grass' ? .8 * smooth(run, .42, .62) : .55 * smooth(run, .24, .5))
            * smooth(fine(raster.light, x, z), TRAITS[flora].light - .1, TRAITS[flora].light + .12) * room(x, z, anchors);
          if (p <= 0 || roll(gx, gz, salt + 2) >= p || dune(x, z)) return;
          put(flora, x, z, .72 + .2 * roll(gx, gz, salt + 8), flora === 'bracken' ? .2 : .4, 1, gx, gz, salt);
        });
      }
    }

    // Round stumps bilberry, along fallen trunks fern arched over them, at the foot of rocks a skirt.
    const inCell = (x: number, z: number) => x >= x0 && x < x1 && z >= z0 && z < z1;
    for (const s of anchors.stumps) {
      const gx = Math.round(s.x * 10), gz = Math.round(s.z * 10);
      for (let i = 0; i < 9; i++) {
        const a = roll(gx + i, gz, 1201) * 6.283, r = s.r + .06 + .3 * roll(gx + i, gz, 1202), x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r;
        if (!inCell(x, z) || roll(gx + i, gz, 1203) > .7 || coarse(raster.wet, x, z) > .75 || fine(raster.e, x, z) > .3 || !room(x, z, anchors) || dune(x, z)) continue;
        if (roll(gx, gz, 1204) > .25 + fine(raster.light, x, z) * 2) continue;
        const flora: Flora = stands(x, z).heath > .5 ? 'heather' : 'bilberry';
        put(flora, x, z, .7 + .25 * roll(gx + i, gz, 1205), .1, 1, gx + i, gz, 1210);
      }
    }
    for (const l of anchors.logs) {
      const dx = l.bx - l.ax, dz = l.bz - l.az, length = Math.hypot(dx, dz) || 1, gx = Math.round(l.ax * 10), gz = Math.round(l.az * 10);
      for (let i = 0, n = Math.ceil(length / .55); i < n; i++) for (const side of [-1, 1]) {
        const t = (i + roll(gx + i, gz, 1301 + side)) / n, off = l.r + .14 + .36 * roll(gx + i, gz, 1302 + side);
        const x = l.ax + dx * t - dz / length * side * off, z = l.az + dz * t + dx / length * side * off;
        if (!inCell(x, z) || fine(raster.e, x, z) > .3 || !room(x, z, anchors) || dune(x, z)) continue;
        const wet = coarse(raster.wet, x, z), light = fine(raster.light, x, z), u = roll(gx + i, gz, 1303 + side);
        // Fern where it is damp, bracken in the light, bilberry between.
        const at = stands(x, z), bracken = at.young + at.oak > .5;
        const flora: Flora | undefined = u < .14 + .5 * smooth(wet, .2, .6) ? 'fern' : u < .62 && light > .34 && bracken ? 'bracken' : u < .72 && light > .16 ? 'bilberry' : undefined;
        if (!flora) continue;
        // Over the log: the crown tipped towards it.
        const tilt = flora === 'bilberry' ? 0 : .24;
        put(flora, x, z, .72 + .26 * roll(gx + i, gz, 1304 + side), flora === 'bracken' ? .3 : .08, 1, gx + i, gz + side, 1310,
          [side * dz / length * tilt, -side * dx / length * tilt]);
      }
    }
    for (const rock of anchors.rocks) {
      if (rock.r < .3) continue;
      const gx = Math.round(rock.x * 10), gz = Math.round(rock.z * 10);
      for (let i = 0, n = Math.round(4 + rock.r * 5); i < n; i++) {
        const a = roll(gx + i, gz, 1401) * 6.283, r = rock.r + .1 + .35 * roll(gx + i, gz, 1402), x = rock.x + Math.cos(a) * r, z = rock.z + Math.sin(a) * r;
        if (!inCell(x, z) || roll(gx + i, gz, 1403) > .4 || fine(raster.e, x, z) > .3 || !room(x, z, anchors) || dune(x, z)) continue;
        const s = stands(x, z), wet = coarse(raster.wet, x, z), light = fine(raster.light, x, z);
        const flora: Flora | undefined = s.pine + s.heath > .5 && light > .3 ? 'lichen' : wet > .4 ? 'fern' : light > .3 ? 'bilberry' : undefined;
        if (flora) put(flora, x, z, .65 + .25 * roll(gx + i, gz, 1405), .1, 1, gx + i, gz, 1410);
      }
    }
    // Sedge in a belt round the wet hollows: unbroken along the water's edge, ragged outward and in.
    if (raster.wet.some(w => w > .42)) lattice('sedge', 1700, (x, z, gx, gz) => {
      const wet = coarse(raster.wet, x, z) + .14 * (noise(x * .9 + 2, z * .9 - 7) - .5) + .08 * (noise(x * 2.3, z * 2.3) - .5);
      const belt = smooth(wet, .52, .59) * (1 - smooth(wet, .68, .76));
      if (belt <= 0) return;
      const h = pick(x, z, near, .5);
      // A sedge drift grows its own here.
      if (h.drift?.flora === 'sedge' && h.depth > .1) return;
      const p = .94 * belt * (1 - smooth(fine(raster.e, x, z), .08, .3)) * room(x, z, anchors);
      if (p <= 0 || roll(gx, gz, 1702) >= p || dune(x, z)) return;
      put('sedge', x, z, .66 + .34 * roll(gx, gz, 1703), 0, 1, gx, gz, 1700);
    });

    // The low layer under and between it all.
    /** A low plant of `kind`: its variant says which. */
    const lay = (kind: HerbKind | WispKind, x: number, z: number, grown: number, turn: number, tint: number, gx: number, gz: number, salt: number) => {
      const herb = (HERBS as readonly string[]).indexOf(kind), flora = herb < 0 ? 'wisp' : 'herb';
      if (put(flora, x, z, grown, turn, tint, gx, gz, salt, [0, 0])) plants[plants.length - 1].variant = herb < 0 ? (WISPS as readonly string[]).indexOf(kind) : herb;
    };
    if (!distant) lattice('herb', 1600, (x, z, gx, gz) => {
      const e = fine(raster.e, x, z);
      // A trail, or a yard: a clearing people used is short grass in patches between the trodden places, not bare earth from end to end.
      if (e >= TRAITS.herb.maxExclusion) {
        if (e > .74) return;
        const worn = noise(x * .42 + 21.3, z * .42 - 8.7) * .7 + noise(x * 1.7 - 3, z * 1.7 + 6) * .3;
        if (roll(gx, gz, 1602) >= (.06 + .7 * smooth(worn, .42, .62)) * (1 - smooth(e, .62, .74)) || dune(x, z) || !room(x, z, anchors)) return;
        const u = roll(gx, gz, 1604);
        lay(u < .55 ? 'blades' : u < .85 ? 'bladesb' : 'sorrel', x, z, .58 + .3 * roll(gx, gz, 1607), .15, .84 + .3 * roll(gx >> 1, gz >> 1, 1608), gx, gz, 1600);
        return;
      }
      const found = under(x, z, roll(gx, gz, 1606), roll(gx, gz, 1604), k => coarse(raster.kinds, x, z, STAND_KINDS.length, k),
        coarse(raster.shade, x, z), coarse(raster.sun, x, z), coarse(raster.glade, x, z), against(x, z, anchors));
      if (!found || roll(gx, gz, 1602) >= TRAITS.herb.closure * Math.min(1, found[1]) * (1 - smooth(e, .05, .3))) return;
      // Sand, or something lying there.
      if (dune(x, z) || !room(x, z, anchors)) return;
      // Under the middle of a closed drift of dwarf shrubs nothing else is seen.
      const h = pick(x, z, near, .5);
      if (h.depth > .35 && (h.drift?.flora === 'bilberry' || h.drift?.flora === 'heather') && roll(gx, gz, 1603) < .8) return;
      const [found0, density] = found, kind = found0 === 'sprig' && roll(gx, gz, 1605) < .5 ? 'sprigb' as const : found0;
      // Smaller where the drift thins out.
      const grown = (.7 + .36 * Math.min(1, density / .68)) * (.82 + .36 * roll(gx, gz, 1607)), tint = .84 + .34 * roll(gx >> 1, gz >> 1, 1608);
      const turn = kind === 'sprig' || kind === 'sprigb' ? .03 + .14 * roll(gx >> 3, gz >> 3, 1609) : 0;
      lay(kind, x, z, grown, turn, tint, gx, gz, 1600);
    });

    // A few flowers in a glade: at most one group to a 15 m square, each of its own kind, number and shape.
    if (!distant) for (let i = Math.floor((x0 - 1.5) / FLOWERS); i <= Math.floor((x1 + 1.5) / FLOWERS); i++) for (let j = Math.floor((z0 - 1.5) / FLOWERS); j <= Math.floor((z1 + 1.5) / FLOWERS); j++) {
      if (roll(i, j, 1800) > .7) continue;
      const mx = (i + .15 + .7 * roll(i, j, 1801)) * FLOWERS, mz = (j + .15 + .7 * roll(i, j, 1802)) * FLOWERS;
      if (glades(mx, mz) < .4) continue;
      const kind: WispKind = roll(i, j, 1803) < .65 ? 'daisy' : 'hawkweed', count = 2 + Math.floor(roll(i, j, 1804) * 7), along = roll(i, j, 1805) * Math.PI;
      for (let k = 0; k < count; k++) {
        const a = (roll(i * 31 + k, j, 1806) - .5) * 1.8, b = (roll(i * 31 + k, j, 1807) - .5) * .7;
        const x = mx + Math.cos(along) * a - Math.sin(along) * b, z = mz + Math.sin(along) * a + Math.cos(along) * b;
        if (x < x0 || x >= x1 || z < z0 || z >= z1 || fine(raster.e, x, z) > .2 || dune(x, z) || !room(x, z, anchors)) continue;
        lay(kind, x, z, .75 + .5 * roll(i * 31 + k, j, 1808), 0, 1, i * 31 + k, j, 1810);
      }
    }

    // Marram on the dunes, in clumps with sand between.
    if (nearShore) lattice('marram', 1500, (x, z, gx, gz) => {
      const c = coastDistance(x, z), w = beachWidth(x, z);
      if (c <= w * .78 || c >= w + 12) return;
      const clump = noise(x * .24 + 17, z * .24 - 3) * .75 + noise(x * .9, z * .9) * .25;
      const p = TRAITS.marram.closure * smooth(clump, .42, .66) * (1 - smooth(c, w + 2, w + 12)) * (room(x, z, anchors) || 0);
      if (roll(gx, gz, 1502) >= p) return;
      put('marram', x, z, .7 + .45 * smooth(clump, .5, .75), .15 + .35 * roll(gx, gz, 1503), 1, gx, gz, 1500);
    });
    return plants;
  }

  return {
    grow,
    /** The drift at a point (flora undefined: bare), for maps and tests. */
    driftAt(x: number, z: number) {
      const h = pick(x, z, driftsNear(x, z, x + .01, z + .01), .5);
      return { flora: h.depth > 0 ? h.drift?.flora : undefined, depth: h.depth };
    },
    /** Light reaching the floor, 0 to 1 (gaps and path margins brighter). */
    light(x: number, z: number) {
      const cx = Math.floor(x / cellSize), cz = Math.floor(z / cellSize), r = rasterFor(cx, cz);
      return sample(r.light, FINE, (x / cellSize - cx) * (FINE - 1), (z / cellSize - cz) * (FINE - 1), 1, 0);
    },
    exclusionAt(x: number, z: number) {
      const cx = Math.floor(x / cellSize), cz = Math.floor(z / cellSize), r = rasterFor(cx, cz);
      return sample(r.e, FINE, (x / cellSize - cx) * (FINE - 1), (z / cellSize - cz) * (FINE - 1), 1, 0);
    },
    /** Drops what is cached far from a point (cells beyond `keep` cells). */
    forget(x: number, z: number, keep = 14) {
      const cx = Math.floor(x / cellSize), cz = Math.floor(z / cellSize);
      for (const key of rasters.keys()) { const [a, b] = key.split(',').map(Number); if (Math.abs(a - cx) > keep || Math.abs(b - cz) > keep) rasters.delete(key); }
    },
  };
}
export type Ecology = ReturnType<typeof createEcology>;
