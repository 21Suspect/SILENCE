/** Distances along and across the valley road. The plan parameter u is world x
 * in the valley only. On the approaches always use the full point and tangent. */
import { roadPoint, roadRate, roadFoot, roadLowerBound, type RoadFoot } from './world-noise';
import { ROAD, roadArcTable, roadArcAt } from './road-profile';

let arcTable: number[] | undefined;
/** Metres along the road, increasing from the west portal to the east one. */
export function roadArc(u: number) { arcTable ??= roadArcTable(roadRate); return roadArcAt(arcTable, roadRate, u); }
/** Invert the monotonic arc table, then refine within that cell. */
export function roadUAtArc(s: number) {
  const lengths = arcTable ??= roadArcTable(roadRate);
  let lo = 0, hi = lengths.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (lengths[mid] < s) lo = mid; else hi = mid; }
  const a = ROAD.arcFrom + lo * ROAD.arcStep, b = a + ROAD.arcStep;
  let u = a + ROAD.arcStep * (s - lengths[lo]) / (lengths[hi] - lengths[lo]);
  for (let k = 0; k < 3; k++) u = Math.max(a, Math.min(b, u + (s - roadArc(u)) / roadRate(u)));
  return u;
}
export interface RoadFrame { x: number; z: number; tx: number; tz: number; nx: number; nz: number }
/** The tangent points along increasing u, the normal to the same verge through each turn. */
export function roadFrameAt(u: number): RoadFrame {
  const { x, z, dx, dz } = roadPoint(u), k = 1 / Math.hypot(dx, dz);
  return { x, z, tx: dx * k, tz: dz * k, nx: -dz * k, nz: dx * k };
}
export function roadBeside(u: number, across: number): { x: number; z: number; frame: RoadFrame } {
  const f = roadFrameAt(u);
  return { x: f.x + f.nx * across, z: f.z + f.nz * across, frame: f };
}
const scratch: RoadFoot = { u: 0, x: 0, z: 0, across: 0 };
/** A finite reach lets vegetation and terrain skip distant points cheaply. */
export function roadGap(x: number, z: number, reach = Infinity) {
  if (reach < Infinity) { const lower = roadLowerBound(x, z); if (lower > reach) return lower; }
  return Math.abs(roadFoot(x, z, scratch).across);
}
export function roadNearest(x: number, z: number, out: RoadFoot = { u: 0, x: 0, z: 0, across: 0 }) { return roadFoot(x, z, out); }
/** Yaw of a model whose local +z should face the road from the given verge. */
export function faceRoadYaw(u: number, sign: number) {
  const f = roadFrameAt(u);
  return Math.atan2(-sign * f.nx, -sign * f.nz);
}
/** The thirteen old stone markers along the verge of the southern road, alternating sides, 4.4 m from the centre line (beyond the shoulder). */
export function roadMarkerSpot(i: number) { const at = roadBeside(-99 + i * 16.5, i % 2 ? 4.4 : -4.4); return { x: at.x, z: at.z }; }
export { ROAD };
