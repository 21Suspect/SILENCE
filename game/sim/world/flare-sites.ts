import assets from '../../data/world-assets.json';
import { FLARE } from '../player/flare';
import { caseSite } from '../run/field-cases';
import { coastDistance, lakeDistance } from './coastal-geography';
import { structureClearance, surveyHeightAt } from './world';
import { WORLD_SEED, WORLD_V2 } from './world-flags';
import { POI_PLACEMENTS, SCATTER_PLACEMENTS, placeLocal, type PoiPlacement } from './world-layout';
import { channelOffset } from './world-noise';

export type FlareSite = { id: string; place: string; x: number; z: number; yaw: number };

/**
 * One to a place people kept a road kit or a camp box, where someone would have set one down: by the relay hut's door, in
 * the bus shelter's mouth, beside the pump house step, at the hunters' camp, at the foot of the fire tower. The offsets are
 * the place's own frame. The spares stand in should a seed leave one of those out.
 */
const PLACES: readonly (readonly [string, number, number])[] = [
  ['relay-hut', .95, 3.05], ['busstop', -1.2, 2.2], ['pumphouse', 1.55, 3.4], ['hunter-camp', -.6, 4.1], ['lookout', 1.15, -3.8],
  ['chapel', 2.2, 8.1], ['logging-camp', -2.2, 11.4], ['cabin', 2.4, 7.4],
];
let sites: readonly FlareSite[] | undefined;

/** Shared by the hikers: from the seed's layout and its ground alone, never from what a client has loaded. */
export function flareSites(): readonly FlareSite[] {
  return sites ??= WORLD_V2 ? lay() : [];
}

type Solid = { kind: string; x?: number; z?: number; yaw?: number; halfX?: number; halfZ?: number; ax?: number; az?: number; bx?: number; bz?: number; radius?: number; minY: number; maxY: number };
const catalog = assets as unknown as Record<string, { radius?: number; colliders?: Solid[] } | undefined>;

/** Whether a place's own posts, walls and steps leave room to lay a flare at a spot in its frame. */
function openGround(place: PoiPlacement, x: number, z: number) {
  const dx = x - place.x, dz = z - place.z, c = Math.cos(place.yaw), s = Math.sin(place.yaw), lx = dx * c - dz * s, lz = dx * s + dz * c;
  for (const solid of catalog[place.asset]?.colliders ?? []) {
    // Floors and thresholds are ground to it, and anything overhead is out of the way.
    if (solid.minY > .5 || solid.maxY < .03) continue;
    let distance: number;
    if (solid.kind === 'box') {
      const co = Math.cos(solid.yaw ?? 0), si = Math.sin(solid.yaw ?? 0), u = lx - solid.x!, v = lz - solid.z!;
      distance = Math.hypot(Math.max(0, Math.abs(u * co - v * si) - solid.halfX!), Math.max(0, Math.abs(u * si + v * co) - solid.halfZ!));
    } else {
      const ux = solid.bx! - solid.ax!, uz = solid.bz! - solid.az!, t = Math.max(0, Math.min(1, ((lx - solid.ax!) * ux + (lz - solid.az!) * uz) / (ux * ux + uz * uz || 1)));
      distance = Math.hypot(lx - solid.ax! - ux * t, lz - solid.az! - uz * t) - solid.radius!;
    }
    if (distance < .3) return false;
  }
  return true;
}

function lay() {
  const out: FlareSite[] = [];
  let state = WORLD_SEED ^ 0x1f1a4e5;
  const roll = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
  const cases = POI_PLACEMENTS.map(caseSite).filter(c => !!c);
  const clear = (place: PoiPlacement, x: number, z: number) => {
    if (channelOffset(x, z) < 10 || coastDistance(x, z) < 4 || lakeDistance(x, z) < 4 || structureClearance(x, z) < .2) return false;
    if (!openGround(place, x, z) || cases.some(c => Math.hypot(c!.x - x, c!.z - z) < 1.2)) return false;
    if (SCATTER_PLACEMENTS.some(p => Math.hypot(p.x - x, p.z - z) < (catalog[p.asset]?.radius ?? 1) * (p.scale ?? 1) + .2)) return false;
    // Level enough to lie still and be seen.
    return Math.hypot(surveyHeightAt(x + .4, z) - surveyHeightAt(x - .4, z), surveyHeightAt(x, z + .4) - surveyHeightAt(x, z - .4)) < .28;
  };
  for (const [id, lx, lz] of PLACES) {
    if (out.length === FLARE.island) break;
    const place = POI_PLACEMENTS.find(p => p.id === id);
    if (!place) continue;
    const [cx, cz] = placeLocal(place, lx, lz);
    // Outward in small rings from the spot, so it stays by the thing it was left beside.
    search: for (let ring = 0; ring < 14; ring++) for (let k = 0; k < (ring ? 12 : 1); k++) {
      const a = k * Math.PI / 6 + ring * .7, x = cx + Math.cos(a) * ring * .45, z = cz + Math.sin(a) * ring * .45;
      if (!clear(place, x, z)) continue;
      out.push({ id: 'f' + out.length, place: id, x, z, yaw: roll() * Math.PI * 2 });
      break search;
    }
  }
  return out;
}
