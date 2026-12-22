/**
 * Where the island's hides stand (docs/next-level.md: 10 to 14, near the places the run sends you, never much more than 90 m
 * of path apart). Each kind is sited where its shape would be: lockers by the working buildings, root cellars by the cabin
 * and the chapel, the upturned boat on the strand by the skiff, drains under the road and trail banks, hollow logs in the
 * woods beside the paths. Fronts face the way you come. Placed after everything else, so nothing else moves.
 * Pure: the layout (world-layout.ts) hands in the island; only the seed varies it.
 */
import worldAssets from '../../data/world-assets.json';
import { HIDE_KINDS, hideKindOf, type HideKind } from '../player/hide';
import { roadArc, roadBeside, roadUAtArc } from './road-geometry';
import { ROAD } from './road-profile';
import type { GroundPad, PoiPlacement } from './world-layout';

export type HideSite = {
  id: string; kind: HideKind; x: number; z: number; yaw: number;
  /** Where the hiker stands to get in or out. */
  enter: { x: number; z: number };
  /** Where the Listener stands to put its claws on it, or to listen. */
  stand: { x: number; z: number };
};

/** Past the way in, along the front: room for the thing's forelegs. */
const STAND = 1.6;
type Spot = { x: number; z: number; yaw: number };
const local = (p: Spot, lx: number, lz: number) => {
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
  return { x: p.x + lx * c + lz * s, z: p.z + lz * c - lx * s };
};

/** A hide's geometry from its placement; undefined for any other placement. */
export function hideSite(p: PoiPlacement): HideSite | undefined {
  const kind = hideKindOf(p.asset);
  if (!kind) return;
  const [ex, , ez] = HIDE_KINDS[kind].enter, l = Math.hypot(ex, ez) || 1;
  return { id: p.id, kind, x: p.x, z: p.z, yaw: p.yaw, enter: local(p, ex, ez), stand: local(p, ex + ex / l * STAND, ez + ez / l * STAND) };
}

export type HideGround = {
  seed: number;
  pois: readonly PoiPlacement[];
  /** Everything already scattered. */
  scatter: readonly PoiPlacement[];
  trails: readonly (readonly (readonly [number, number])[])[];
  /** The main trail's centre line and its ends. */
  mainX: (z: number) => number; main: { south: number; north: number };
  height: (x: number, z: number) => number;
  dry: (x: number, z: number, margin: number) => boolean;
  offRoad: (x: number, z: number) => number;
  offRiver: (x: number, z: number) => number;
  /** Spots held for something else (bicycle bays, boards, crates, cases, the landing pad's way in). */
  reserved: readonly { x: number; z: number; r: number }[];
  skiff: { x: number; z: number };
};

type Sample = { x: number; z: number; ux: number; uz: number };
const assetOf = (name: string) => (worldAssets as unknown as Record<string, { radius?: number; colliders?: Collider[] }>)[name];
type Collider = { kind: string; x?: number; z?: number; halfX?: number; halfZ?: number; yaw?: number; ax?: number; az?: number; bx?: number; bz?: number; radius?: number };
/** Clear distance from a model-local point to one of the model's colliders. */
function colliderGap(c: Collider, lx: number, lz: number) {
  if (c.kind === 'box') {
    const co = Math.cos(c.yaw ?? 0), si = Math.sin(c.yaw ?? 0), u = lx - c.x!, v = lz - c.z!;
    return Math.hypot(Math.max(0, Math.abs(u * co - v * si) - c.halfX!), Math.max(0, Math.abs(u * si + v * co) - c.halfZ!));
  }
  const ux = c.bx! - c.ax!, uz = c.bz! - c.az!, t = Math.max(0, Math.min(1, ((lx - c.ax!) * ux + (lz - c.az!) * uz) / (ux * ux + uz * uz || 1)));
  return Math.hypot(lx - c.ax! - ux * t, lz - c.az! - uz * t) - c.radius!;
}

export function placeHides(g: HideGround): { placements: PoiPlacement[]; pads: GroundPad[] } {
  const placements: PoiPlacement[] = [], pads: GroundPad[] = [], sites: { x: number; z: number; r: number }[] = [];
  const poi = (id: string) => g.pois.find(p => p.id === id);
  // A fixed spread of the seed, so two islands do not turn every ring the same way.
  const spread = (n: number) => { const v = Math.sin(g.seed * 12.9898 + n * 78.233) * 43758.5453; return (v - Math.floor(v)) * Math.PI * 2; };

  const samples: Sample[] = [];
  const addLine = (line: readonly (readonly [number, number])[]) => {
    let run = 0;
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1], [bx, bz] = line[i], l = Math.hypot(bx - ax, bz - az);
      if (!l) continue;
      for (; run < l; run += 5) samples.push({ x: ax + (bx - ax) * run / l, z: az + (bz - az) * run / l, ux: (bx - ax) / l, uz: (bz - az) / l });
      run -= l;
    }
  };
  g.trails.forEach(addLine);
  const spine: [number, number][] = [];
  for (let z = g.main.south; z <= g.main.north; z += 4) spine.push([g.mainX(z), z]);
  addLine(spine);

  const segments = g.trails.flatMap(line => line.slice(1).map((b, i) => [line[i], b] as const));
  /** Distance to the nearest walked line, only as far as `within`. */
  const trailGap = (x: number, z: number, within: number) => {
    let best = within;
    if (z > g.main.south - 2 && z < g.main.north + 2) best = Math.min(best, Math.abs(x - g.mainX(z)));
    for (const [[ax, az], [bx, bz]] of segments) {
      if (Math.min(ax, bx) > x + best || Math.max(ax, bx) < x - best || Math.min(az, bz) > z + best || Math.max(az, bz) < z - best) continue;
      const ux = bx - ax, uz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz || 1)));
      best = Math.min(best, Math.hypot(x - ax - ux * t, z - az - uz * t));
    }
    return best;
  };

  /** Whether a hide of this kind can stand here, and how its pad should be levelled. */
  function fits(kind: HideKind, at: Spot): { level?: number; onPad: boolean } | undefined {
    const spec = HIDE_KINDS[kind], reach = spec.ground ?? Math.hypot(spec.halfX, spec.halfZ), { x, z } = at;
    if (!g.dry(x, z, reach + (kind === 'boat' ? .5 : 7)) || g.offRiver(x, z) < 10 + reach || g.offRoad(x, z) < ROAD.level + reach + .5) return;
    if (sites.some(o => Math.hypot(o.x - x, o.z - z) < 14)) return;
    const site = hideSite({ id: '', asset: spec.asset, ...at })!;
    for (const p of [site.enter, site.stand]) if (!g.dry(p.x, p.z, 1) || g.offRoad(p.x, p.z) < ROAD.level + .4 || g.offRiver(p.x, p.z) < 5) return;
    for (const r of g.reserved) if (Math.hypot(r.x - x, r.z - z) < r.r + reach || Math.hypot(r.x - site.enter.x, r.z - site.enter.z) < r.r + .4) return;
    for (const s of g.scatter) {
      const radius = (assetOf(s.asset)?.radius ?? 1) * (s.scale ?? 1);
      if (Math.abs(s.x - x) > radius + reach + 3 || Math.abs(s.z - z) > radius + reach + 3) continue;
      if (Math.hypot(s.x - x, s.z - z) < radius + reach + .2 || Math.hypot(s.x - site.enter.x, s.z - site.enter.z) < Math.min(radius, 1) + .5) return;
    }
    // The path's own grade runs a metre and more past its edge and would cut into the pad.
    if (trailGap(x, z, reach + 2) < reach + 1.7) return;
    let onPad: PoiPlacement | undefined;
    for (const p of g.pois) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d > 45) continue;
      const colliders = assetOf(p.asset)?.colliders ?? [];
      for (const q of [{ p: { x, z }, r: reach + .6 }, { p: site.enter, r: .6 }, { p: site.stand, r: .9 }]) {
        const c = Math.cos(p.yaw), s = Math.sin(p.yaw), dx = q.p.x - p.x, dz = q.p.z - p.z, lx = dx * c - dz * s, lz = dx * s + dz * c;
        if (p.footprint && Math.hypot(Math.max(0, Math.abs(lx - p.footprint.cx) - p.footprint.hx), Math.max(0, Math.abs(lz - p.footprint.cz) - p.footprint.hz)) < q.r) return;
        if (colliders.some(col => colliderGap(col, lx, lz) < q.r)) return;
      }
      if (p.entrance) { const e = local(p, ...p.entrance); if (Math.hypot(e.x - x, e.z - z) < reach + 2.2) return; }
      if (!p.footprint && d < reach + 2.5) return;
      // Either wholly on a building's levelled ground, or clear of the slope round its edge.
      if (p.pad) {
        if (d <= p.pad.radius - reach) onPad = p;
        else if (d < p.pad.radius + p.pad.falloff + reach) return;
      }
    }
    if (onPad) return { onPad: true, level: onPad.pad!.level ?? g.height(onPad.x, onPad.z) + (onPad.pad!.rise ?? 0) };
    // Level enough that its own little pad hardly shows.
    const h = g.height(x, z);
    let lo = h, hi = h;
    for (let k = 0; k < 8; k++) {
      const y = g.height(x + Math.cos(k * Math.PI / 4) * (reach + .5), z + Math.sin(k * Math.PI / 4) * (reach + .5));
      lo = Math.min(lo, y); hi = Math.max(hi, y);
    }
    if (hi - lo > (kind === 'cellar' ? .55 : .75)) return;
    for (const p of [site.enter, site.stand]) if (Math.abs(g.height(p.x, p.z) - h) > .6) return;
    return { onPad: false };
  }

  type Candidate = { at: Spot; score: number };
  /** The yaw that turns the kind's way in towards `to`. */
  const facing = (kind: HideKind, from: { x: number; z: number }, to: { x: number; z: number }) => {
    const [ex, , ez] = HIDE_KINDS[kind].enter;
    return Math.atan2(to.x - from.x, to.z - from.z) - Math.atan2(ex, ez);
  };
  function place(id: string, kind: HideKind, candidates: Candidate[]) {
    if (placements.length >= 14) return false;
    // Best first: the costly checks only run until one passes.
    candidates.sort((a, b) => a.score - b.score || a.at.x - b.at.x || a.at.z - b.at.z);
    for (const c of candidates) {
      const fit = fits(kind, c.at);
      if (!fit) continue;
      const spec = HIDE_KINDS[kind], reach = spec.ground ?? Math.hypot(spec.halfX, spec.halfZ);
      placements.push({ id, asset: spec.asset, x: c.at.x, z: c.at.z, yaw: c.at.yaw, clearing: reach + .9, draw: 150, ...(kind === 'boat' ? { fit: 'tilt' as const } : {}) });
      pads.push({ x: c.at.x, z: c.at.z, radius: reach + .4, falloff: fit.onPad ? 2 : 3, ...(fit.level === undefined ? {} : { level: fit.level }) });
      sites.push({ x: c.at.x, z: c.at.z, r: reach });
      return true;
    }
    return false;
  }

  /** Rings round a building, front towards its door: nearer `ideal` and near a path is better. */
  function beside(id: string, kind: HideKind, anchor: PoiPlacement | undefined, rMin: number, rMax: number, ideal: number, n: number) {
    if (!anchor) return false;
    const door = anchor.entrance ? local(anchor, ...anchor.entrance) : anchor, turn = spread(n), out: Candidate[] = [];
    for (let r = rMin; r <= rMax; r += 1.25) for (let k = 0; k < 32; k++) {
      const a = turn + k * Math.PI / 16, x = anchor.x + Math.cos(a) * r, z = anchor.z + Math.sin(a) * r;
      const at = { x, z, yaw: facing(kind, { x, z }, door) };
      // The path that serves the door is the way people come.
      out.push({ at, score: Math.abs(r - ideal) + .35 * Math.hypot(x - door.x, z - door.z) });
    }
    return place(id, kind, out);
  }
  /** A drain under the road's bank near `anchor`, its mouth towards the carriageway. */
  function roadDrain(id: string, anchor: { x: number; z: number }) {
    const u = roadArc(anchor.x), out: Candidate[] = [];
    for (let step = -40; step <= 40; step += 4) for (const side of [1, -1]) for (const across of [7.4, 8.6, 10.5]) {
      const x0 = roadUAtArc(u + step), at = roadBeside(x0, side * across), road = roadBeside(x0, side * ROAD.level);
      const d = Math.hypot(at.x - anchor.x, at.z - anchor.z);
      if (d < 45) out.push({ at: { x: at.x, z: at.z, yaw: facing('culvert', at, road) }, score: d + across });
    }
    return place(id, 'culvert', out);
  }
  /** Just off a walked line near `anchor`, the way in facing the path. */
  function alongPath(id: string, kind: HideKind, anchor: { x: number; z: number } | undefined, rMin: number, rMax: number, n: number) {
    if (!anchor) return false;
    const spec = HIDE_KINDS[kind], reach = spec.ground ?? Math.hypot(spec.halfX, spec.halfZ), out: Candidate[] = [], turn = spread(n);
    for (const s of samples) {
      const d = Math.hypot(s.x - anchor.x, s.z - anchor.z);
      if (d < rMin || d > rMax) continue;
      for (const side of [1, -1]) for (const off of [reach + 1.9, reach + 3.2, reach + 5]) {
        const x = s.x - s.uz * off * side, z = s.z + s.ux * off * side;
        out.push({ at: { x, z, yaw: facing(kind, { x, z }, s) }, score: off + d * .12 + Math.sin(turn + x * .31 + z * .17) * 1.5 });
      }
    }
    return place(id, kind, out);
  }

  beside('hide-cellar-cabin', 'cellar', poi('cabin'), 10, 45, 17, 1);
  beside('hide-locker-relay', 'locker', poi('relay-hut'), 3.5, 16, 5, 2);
  beside('hide-locker-pump', 'locker', poi('pumphouse'), 3.5, 16, 5.5, 3);
  beside('hide-locker-camp', 'locker', poi('logging-camp'), 5, 24, 11, 4);
  if (!beside('hide-cellar-chapel', 'cellar', poi('chapel'), 8, 40, 16, 5)) beside('hide-cellar-chapel', 'cellar', poi('ruin'), 8, 40, 16, 5);
  // The upturned boat: up on the strand by the skiff, open side towards the trees.
  {
    const out: Candidate[] = [], turn = spread(6), back = { x: g.mainX(g.main.south), z: g.main.south };
    for (let r = 9; r <= 48; r += 2) for (let k = 0; k < 32; k++) {
      const a = turn + k * Math.PI / 16, x = g.skiff.x + Math.cos(a) * r, z = g.skiff.z + Math.sin(a) * r;
      // On the sand, not back in the woods: the nearer the water the better.
      out.push({ at: { x, z, yaw: facing('boat', { x, z }, back) }, score: r + (g.dry(x, z, 14) ? 12 : 0) });
    }
    place('hide-boat-shore', 'boat', out);
  }
  // Then each place the run sends you that still has none in reach: hollow logs mostly, a drain under the bank now and then.
  let laid = 0;
  const next = (): HideKind => laid % 3 === 1 ? 'culvert' : 'log';
  for (const [i, id] of ['landing-pad', 'mine', 'shrine', 'well', 'watertower', 'graves', 'ruin', 'lookout', 'hunter-camp'].entries()) {
    const p = poi(id), kind = next();
    if (!p || sites.some(o => Math.hypot(o.x - p.x, o.z - p.z) < 40)) continue;
    // The water tower stands by the road: the drain under its bank serves it.
    if (id === 'watertower' && roadDrain('hide-culvert-road', p)) continue;
    // Where the ground has no room for the one, the other may still fit.
    for (const k of [kind, kind === 'log' ? 'culvert' : 'log'] as const) if (alongPath(`hide-${k}-${id}`, k, p, id === 'mine' ? 24 : 6, 70, 8 + i)) { laid++; break; }
  }
  // Last, the longest bare stretches of path near those places.
  const errands = ['cabin', 'trailhead-board', 'relay-hut', 'pumphouse', 'mine', 'chapel', 'logging-camp', 'ruin', 'well',
    'watertower', 'shrine', 'graves', 'lookout', 'hunter-camp', 'landing-pad'].flatMap(id => poi(id) ?? []);
  const walked = samples.filter((s, i) => i % 2 === 0 && errands.some(p => Math.hypot(p.x - s.x, p.z - s.z) < 110));
  const failed: Sample[] = [];
  for (let guard = 0; placements.length < 14 && guard < 40; guard++) {
    let worst: Sample | undefined, gap = placements.length < 10 ? 20 : 45;
    for (const s of walked) {
      if (failed.some(f => Math.hypot(f.x - s.x, f.z - s.z) < 15)) continue;
      let d = Infinity;
      for (const o of sites) d = Math.min(d, Math.hypot(o.x - s.x, o.z - s.z));
      if (d > gap) { gap = d; worst = s; }
    }
    if (!worst) break;
    const kind = next();
    if (alongPath(`hide-fill-${laid}`, kind, worst, 0, 22, 20 + laid)) laid++;
    else failed.push(worst);
  }
  return { placements, pads };
}
