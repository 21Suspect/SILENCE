import assets from '../../data/world-assets.json';
import { cabinBikeBay } from '../player/bicycle';
import { beachWidth, coastDistance, coastZ, lakeDistance } from './coastal-geography';
import { FITTINGS } from './field-sites';
import { ROAD, roadArc, roadBeside, roadUAtArc } from './road-geometry';
import { branchPathWidth, pathWidth, structureClearance, vegetationExclusion } from './world';
import { WORLD_SEED, WORLD_V2 } from './world-flags';
import { landSlope } from './world-landform';
import { MAIN_TRAIL_BOUNDS, POI_PLACEMENTS, ROAD_CROSSING, ROAD_ENDS, HIDE_PLACEMENTS, SCATTER_PLACEMENTS, SITE_OFFSETS, TRAIL_LINES, placeLocal } from './world-layout';
import { channelOffset, pathX } from './world-noise';

export type PebbleSite = { id: string; x: number; z: number; yaw: number; size: number };
let sites: readonly PebbleSite[] | undefined;

/** Shared by the hikers. Never depend on which trees, collision cells or terrain tiles a client has loaded. */
export function pebbleSites(): readonly PebbleSite[] {
  return sites ??= WORLD_V2 ? scatter() : [];
}

function scatter() {
  const out: PebbleSite[] = [];
  let state = WORLD_SEED ^ 0x6a09e667;
  const roll = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const side = () => roll() < .5 ? -1 : 1;
  const cabin = POI_PLACEMENTS.find(p => p.id === 'cabin')!;
  const pad = POI_PLACEMENTS.find(p => p.id === 'landing-pad')!;
  const hut = POI_PLACEMENTS.find(p => p.id === 'relay-hut')!;
  const blocked: { x: number; z: number; r: number }[] = [];
  for (const p of HIDE_PLACEMENTS) blocked.push({ x: p.x, z: p.z, r: p.clearing! });
  for (const p of SCATTER_PLACEMENTS) {
    const radius = assets[p.asset as keyof typeof assets]?.radius ?? 1;
    blocked.push({ x: p.x, z: p.z, r: radius * (p.scale ?? 1) + .25 });
  }
  const reserve = ([x, z]: [number, number], r: number) => blocked.push({ x, z, r });
  for (let slot = 0; slot < 4; slot++) reserve(placeLocal(cabin, ...cabinBikeBay(slot)), .72);
  reserve(placeLocal(cabin, ...SITE_OFFSETS.cabinBoard), 2);
  reserve(placeLocal(pad, ...SITE_OFFSETS.generator), 2);
  reserve(placeLocal(pad, ...SITE_OFFSETS.padCrate), 1);
  reserve(placeLocal(hut, -3.5, .6), 1);
  reserve([FITTINGS.boat.x, FITTINGS.boat.z], 6);
  // The ground sampler sees the bank underneath the elevated road deck.
  reserve([ROAD_CROSSING.x, ROAD_CROSSING.z], assets.roadbridge.radius);

  // The paths and road are graded. Check their banks before placing stones, without building terrain blocks.
  const clear = (x: number, z: number, spacing: number) => {
    if (channelOffset(x, z) < 14 || coastDistance(x, z) < 4 || lakeDistance(x, z) < 6 || structureClearance(x, z) < .55) return false;
    for (const p of blocked) if ((p.x - x) ** 2 + (p.z - z) ** 2 < p.r * p.r) return false;
    for (const p of out) if ((p.x - x) ** 2 + (p.z - z) ** 2 < spacing * spacing) return false;
    return true;
  };
  const stone = (x: number, z: number, size = .075 + .023 * roll()) =>
    out.push({ id: 'p' + out.length.toString(36), x, z, size, yaw: roll() * Math.PI * 2 });
  const scatterAt = (x: number, z: number, road = false) => {
    if (!clear(x, z, 5) || (!road && landSlope(x, z, 1.5) > .36)) return;
    stone(x, z);
    // Occasional pairs let two hikers each take a lure without stripping a whole trail.
    const group = roll(), extra = group < .04 ? 2 : group < .24 ? 1 : 0;
    for (let i = 0; i < extra; i++) {
      const a = roll() * Math.PI * 2, d = .29 + .31 * roll();
      const u = x + d * Math.cos(a), v = z + d * Math.sin(a);
      if (clear(u, v, .26) && vegetationExclusion(u, v) > .91) stone(u, v);
    }
  };

  // On the board side of the steps, in the gap between the door and the parked bicycles.
  for (const [lx, lz] of [[-1.02, 6.62], [-.56, 6.94], [-.91, 7.42], [-.34, 7.82], [-.72, 8.32]]) {
    const [x, z] = placeLocal(cabin, lx + (roll() - .5) * .14, lz + (roll() - .5) * .15);
    if (clear(x, z, .3)) stone(x, z, .085 + .013 * roll());
    if (out.length === 3) break;
  }

  for (let z = MAIN_TRAIL_BOUNDS.south + 5; z < MAIN_TRAIL_BOUNDS.north - 5; z += 6 + roll() * 7) {
    scatterAt(pathX(z) + side() * pathWidth(z) * (.14 + roll() * .45), z);
  }
  const [east, west] = ROAD_ENDS;
  for (let s = roadArc(west.u) + 24; s < roadArc(east.u) - 24; s += 8 + roll() * 10) {
    const p = roadBeside(roadUAtArc(s), side() * (ROAD.half - .65 + roll() * .9));
    scatterAt(p.x, p.z, true);
  }
  for (let x = -355; x < 355; x += 6 + roll() * 8) {
    const z = coastZ(x) + 5 + roll() * 5;
    if (coastDistance(x, z) < beachWidth(x, z)) scatterAt(x, z);
  }
  // Start at the door end of each spur so even the short approaches to case sites get a chance.
  for (const line of TRAIL_LINES) {
    let next = 2.4 + roll() * 4;
    for (let i = line.length - 1; i > 0; i--) {
      const [x, z] = line[i], dx = line[i - 1][0] - x, dz = line[i - 1][1] - z, len = Math.hypot(dx, dz);
      while (next < len) {
        const across = side() * branchPathWidth(x, z) * (.12 + roll() * .48);
        scatterAt(x + (dx * next - dz * across) / len, z + (dz * next + dx * across) / len);
        next += 6 + roll() * 10;
      }
      next -= len;
    }
  }
  return out;
}
