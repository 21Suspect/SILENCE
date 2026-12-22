/**
 * Sites along the trails (docs/next-level.md section 5). The island is large, and between its named places a walk used to be only trees:
 * the longest stretches ran 200 m and more with nothing on them. Each site here is one thing people did in these woods, stands close
 * enough beside a path to be seen from it, and is set where the walk is emptiest: the point of the trails farthest from anything named
 * or already placed takes the next one.
 *
 * Pure: world-layout.ts calls placeWayside once, after every other scattered prop, so nothing that stood before moves.
 */
import type { GroundPad, PoiPlacement } from './world-layout';

type Kind = {
  asset: string; name: string;
  /** Half the width of the ground it needs (m), and how far its middle stands from the path's. */
  reach: number; beside: number;
  /** The most the ground may rise and fall under it (m) before the pad would leave a ledge. */
  relief: number;
  /** Only this near the shore, or at least this far from it (m). */
  shore?: [number, number];
};
/** In the order they are dealt out: the ones that change a walk most come first, so a short island still gets them. */
export const WAYSIDE: readonly Kind[] = [
  { asset: 'site_bunker', name: 'the bunker', reach: 4.6, beside: 8.5, relief: 1.6 },
  { asset: 'site_stones', name: 'the raised stones', reach: 5.4, beside: 9, relief: 1.1 },
  { asset: 'site_leanto', name: 'the shelter', reach: 3.4, beside: 7.5, relief: 1.0 },
  { asset: 'site_tent', name: 'the empty tent', reach: 3, beside: 6.5, relief: .8 },
  { asset: 'site_windfall', name: 'the windfall', reach: 5.6, beside: 9.5, relief: 1.2 },
  { asset: 'site_sawyard', name: 'the saw yard', reach: 3.4, beside: 7.5, relief: 1.0 },
  { asset: 'site_hives', name: 'the hives', reach: 2.9, beside: 6.5, relief: .9 },
  { asset: 'site_racks', name: 'the net racks', reach: 4, beside: 7.5, relief: 1.0, shore: [10, 120] },
];
export const WAYSIDE_NAMES: Record<string, string> = Object.fromEntries(WAYSIDE.map(k => [k.asset, k.name]));
/** Two sites never stand closer than this, nor a site to a named place (measured from the edge of its clearing). */
export const WAYSIDE_APART = 85, WAYSIDE_FROM_PLACES = 34;

export type WaysideWorld = {
  pois: readonly PoiPlacement[]; scatter: readonly PoiPlacement[];
  /** Footpaths, and the main trail as a line of its own. */
  paths: readonly (readonly [number, number][])[];
  height(x: number, z: number): number; dry(x: number, z: number, margin: number): boolean;
  offRoad(x: number, z: number): number; offRiver(x: number, z: number): number; shore(x: number, z: number): number;
  /** Ground nothing may stand on: ways in, parking, the boat. */
  reserved: readonly { x: number; z: number; r: number }[];
  radiusOf(asset: string): number;
};

type Spot = { x: number; z: number; ux: number; uz: number };

/** Points every `step` metres along a line, with the way it runs there. */
export function along(line: readonly (readonly [number, number])[], step: number): Spot[] {
  const out: Spot[] = [];
  let left = step / 2;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], l = Math.hypot(bx - ax, bz - az);
    if (l < 1e-6) continue;
    const ux = (bx - ax) / l, uz = (bz - az) / l;
    for (; left < l; left += step) out.push({ x: ax + ux * left, z: az + uz * left, ux, uz });
    left -= l;
  }
  return out;
}

export function distanceToPaths(x: number, z: number, paths: WaysideWorld['paths']) {
  let best = Infinity;
  for (const line of paths) for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], ux = bx - ax, uz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz || 1)));
    best = Math.min(best, Math.hypot(x - ax - ux * t, z - az - uz * t));
  }
  return best;
}

function relief(w: WaysideWorld, x: number, z: number, r: number) {
  let lo = Infinity, hi = -Infinity;
  for (const k of [.5, 1]) for (let a = 0; a < 10; a++) {
    const h = w.height(x + Math.cos(a * .6283) * r * k, z + Math.sin(a * .6283) * r * k);
    if (h < lo) lo = h; if (h > hi) hi = h;
  }
  return hi - lo;
}

export function placeWayside(w: WaysideWorld): { placements: PoiPlacement[]; pads: GroundPad[] } {
  const placements: PoiPlacement[] = [], pads: GroundPad[] = [];
  const spots = w.paths.flatMap(line => along(line, 9));
  // How far each point of the walk is from anything that already makes it somewhere.
  const places = w.pois.filter(p => p.pad || p.footprint);
  const empty = spots.map(s => {
    let d = Infinity;
    for (const p of places) d = Math.min(d, Math.hypot(p.x - s.x, p.z - s.z) - (p.pad?.radius ?? 6));
    return d;
  });
  for (const kind of WAYSIDE) {
    const order = spots.map((_, i) => i).filter(i => empty[i] > WAYSIDE_FROM_PLACES).sort((a, b) => empty[b] - empty[a] || a - b);
    let found: PoiPlacement | undefined;
    search: for (const i of order) {
      const s = spots[i];
      if (kind.shore) { const c = w.shore(s.x, s.z); if (c < kind.shore[0] || c > kind.shore[1]) continue; }
      if (placements.some(p => Math.hypot(p.x - s.x, p.z - s.z) < WAYSIDE_APART)) continue;
      for (const out of [0, 2.5]) for (const side of [1, -1]) {
        const x = s.x - s.uz * side * (kind.beside + out), z = s.z + s.ux * side * (kind.beside + out), r = kind.reach;
        if (!w.dry(x, z, r + 3) || w.offRoad(x, z) < r + 9 || w.offRiver(x, z) < r + 16) continue;
        if (distanceToPaths(x, z, w.paths) < r + 1.6) continue;
        if (relief(w, x, z, r + 1) > kind.relief) continue;
        if (w.reserved.some(o => Math.hypot(o.x - x, o.z - z) < o.r + r)) continue;
        if (w.scatter.some(p => Math.hypot(p.x - x, p.z - z) < r + w.radiusOf(p.asset) * (p.scale ?? 1) + .4)) continue;
        // Its front (+z) turns to the path it is seen from.
        const fx = s.x - x, fz = s.z - z;
        found = { id: kind.asset.replace('_', '-'), asset: kind.asset, x, z, yaw: Math.atan2(fx, fz), clearing: r + .6, draw: 260 };
        pads.push({ x, z, radius: r + .8, falloff: 5 });
        break search;
      }
    }
    if (!found) continue;
    placements.push(found);
    spots.forEach((s, i) => { empty[i] = Math.min(empty[i], Math.hypot(found.x - s.x, found.z - s.z) - kind.reach); });
  }
  return { placements, pads };
}
