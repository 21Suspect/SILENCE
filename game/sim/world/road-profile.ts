/**
 * The valley road's cross-section, in metres measured across the road from its centre line. One place for every number
 * that says how wide the road is, so the ground, the plants, the footsteps and the shader cannot disagree.
 *
 * The carriageway is two 3 m lanes, 6 m in all, which meets the 6.2 m bore of the tunnels cleanly. Out to `level` the ground is
 * flat across the road (the carriageway and a shoulder); from there it eases into the terrain by `ease`.
 * It imports only the plan's grid: the terrain worker, the tests and the shader all read this.
 */
import { PLAN_X0, PLAN_DX, PLAN_N } from './road-plan';
export const ROAD = {
  half: 3,
  level: 3.9,
  ease: 13,
  /** Plants stay off the road, then thin out between these. */
  clearFrom: 3.2, clearTo: 5.2,
  /** Walking on asphalt rather than gravel and leaf litter. */
  footstep: 3.1,
  /** Nothing of the road (not even its verge) lies further out than this. */
  reach: 5.6,
  /** Banks beyond the shoulder: no steeper than this (rise over run) in a cutting (35 degrees) and in an embankment (about 27). */
  cutSlope: .7, fillSlope: .5,
  /** Ground further than this from the centre line is untouched by the road's cuttings and embankments. */
  bank: 70,
  /** Arc length of the centre line is tabulated at every node of the road's plan (every `arcStep` of u from `arcFrom`), for the paint. */
  arcFrom: PLAN_X0, arcStep: PLAN_DX, arcCount: PLAN_N,
} as const;

/** Integrate the speed of the two-dimensional curve. Sampling at equal
 * plan intervals keeps the same compact lookup for the terrain shader. */
export function roadArcTable(rate: (u: number) => number): number[] {
  const out: number[] = [0], sub = 16, h = ROAD.arcStep / sub;
  for (let i = 1; i < ROAD.arcCount; i++) {
    let length = 0;
    for (let k = 0; k < sub; k++) { const u = ROAD.arcFrom + (i - 1) * ROAD.arcStep + (k + .5) * h; length += rate(u) * h; }
    out.push(out[i - 1] + length);
  }
  return out;
}
/** The arc length at parameter u from a table made by {@link roadArcTable}: the very function the shader's `roadArc` evaluates. */
export function roadArcAt(table: ArrayLike<number>, rate: (u: number) => number, parameter: number): number {
  const u = Math.max(0, Math.min(ROAD.arcCount - 1.001, (parameter - ROAD.arcFrom) / ROAD.arcStep)), i = Math.floor(u), t = u - i, h = ROAD.arcStep;
  const d0 = rate(ROAD.arcFrom + i * h), d1 = rate(ROAD.arcFrom + (i + 1) * h);
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * table[i] + (t3 - 2 * t2 + t) * h * d0 + (3 * t2 - 2 * t3) * table[i + 1] + (t3 - t2) * h * d1;
}
