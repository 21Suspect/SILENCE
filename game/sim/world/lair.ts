import { mountainFoot } from './coastal-geography';
import type { SolidCollider } from './collision';
import { mountainCrest } from './mountain-crest';
import { landform } from './world-landform';
import { POI_PLACEMENTS, ROAD_ENDS } from './world-layout';
import { channelOffset, hash, noise, smooth, WORLD_SEED } from './world-noise';

export type MountainLair = { x: number; z: number; level: number; side: number };
const rock = (x: number, z: number) => mountainCrest(x, z, landform(x, z));

/** A bed of exposed rock high on the western massif. Select on the uncut
 * mountain, before the terrain workers carve its hollow. Keep the whole
 * descent clear of the mine yard and the road portals. */
function chooseLair(): MountainLair {
  let best = -Infinity, x = -200, z = 445;
  const mine = POI_PLACEMENTS.find(p => p.id === 'mine');
  for (let i = 0; i < 20; i++) {
    const u = -232 + i * 7.5 + hash(WORLD_SEED, i + 21) * 5;
    const v = mountainFoot(u) + 121 + hash(i + 73, WORLD_SEED) * 7;
    const y = rock(u, v), drop = y - rock(u, v - 23);
    const gap = (p: {x: number; z: number}) => Math.hypot(u - p.x, Math.max(0, p.z - v, v - 48 - p.z));
    const crowd = Math.max(0, ...ROAD_ENDS.map(p => 74 - gap(p)), mine ? 47 - gap(mine) : 0,
      52 - channelOffset(u,v), Math.hypot(u,v + 15) - 505);
    const score = hash(i + 139, WORLD_SEED) * 4 - .09 * Math.abs(y - 63) - .16 * Math.abs(drop - 29)
      - Math.max(0, 25 - (rock(u, v + 22) - y)) - crowd;
    if (score > best) { best = score; x = u; z = v; }
  }
  return { x, z, level: rock(x, z) - 1, side: hash(x, z) < .5 ? -1 : 1 };
}

export const MOUNTAIN_LAIR = chooseLair();

/** Positive depth goes into the mountain. The floor runs under the rock
 * vault, then rejoins the hillside behind it. The outer lip drops away
 * immediately, with no ramp cut into the slope below it. */
export function lairGround(x: number, z: number, height: number) {
  const d = z - MOUNTAIN_LAIR.z;
  if (d < -28 || d > 30) return height;
  const a = (x - MOUNTAIN_LAIR.x) * MOUNTAIN_LAIR.side, u = Math.abs(a);
  if (u > 36) return height;
  // Two ribs of the same cliff continue around the mouth and down the
  // slope. Their unequal shoulders bury the ends of the broken vault.
  const spur = a + d * .24 + (noise(x*.16, z*.09) - .5) * 4;
  const along = d - a * .17 + (noise(x*.09, z*.16) - .5) * 6;
  const width = (1 - smooth(u, 19, 35)) * smooth(u, 5, 12);
  const cleft = 1 - smooth(Math.abs(spur - (a < 0 ? -12 : 14)), 2, 17);
  const bed = smooth(along, a < 0 ? -24 : -14, a < 0 ? -1 : 4) * (1 - smooth(along, 5, 22));
  const reach = smooth(d, -28, -22) * (1 - smooth(d, 24, 30));
  height += width * bed * cleft * reach * (5.5 + 6 * noise(x*.22,z*.21) + 2 * noise(x*.5,z*.46));
  const cut = (1 - smooth(u, 6.8, 12.5)) * smooth(d, -7, -.5) * (1 - smooth(d, 16, 26));
  const floor = MOUNTAIN_LAIR.level + d * .045 - 8.5 * smooth(d, 4, 16)
    + .09 * Math.sin(x * 1.4 + z) + .05 * Math.sin(z * 2.7);
  return height + (floor - height) * cut;
}

/** No trunks or undergrowth in the roof, on the ledge, or across the
 * narrow chute of loose stone directly below the lip. */
export function lairExclusion(x: number, z: number) {
  const d = z - MOUNTAIN_LAIR.z;
  if (d < -57 || d > 32) return 0;
  const w = 6 + smooth(d, -24, 0) * 8;
  return (1 - smooth(Math.abs(x - MOUNTAIN_LAIR.x), w, w + 4)) * smooth(d, -57, -49) * (1 - smooth(d, 25, 32));
}

/** The underside of the overhang is missing from a height field. Stop a
 * hiker dropping through it from the ridge or stepping in from a flank. */
export function lairRock(): SolidCollider {
  const {x, z, level} = MOUNTAIN_LAIR;
  return { kind: 'box', x, z: z + 10, yaw: 0, halfX: 9.5, halfZ: 13,
    minY: level - 9, maxY: level + 52, tag: 'lair rock' };
}
