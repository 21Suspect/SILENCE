/**
 * The valley road is a curve (x(u), z(u)). In the valley u is x. On each climb a
 * gradual inward bend lets x turn back towards the range while u keeps increasing
 * outwards. A single table of z(u) still fits the terrain shader on small GPUs.
 * Its inverse u = x + signedBend(z) gives the projection a close starting point
 * even where a northbound road crosses the same world x twice.
 */
export const PLAN_X0 = -520, PLAN_DX = 2, PLAN_N = 521;
/** Where the legs leave the old southern course. A grid node: |x| = PLAN_X0 + 348 * PLAN_DX. */
export const LEG_FROM = 176;
const DEG = Math.PI / 180;
const ss = (v: number, a: number, b: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** What one end of the road is told to do. Lengths are metres of road, angles are radians from the outward x axis. */
export interface LegSpec {
  /** Where the unbent climb should arrive, and how the approach sweeps back into the range. */
  targetU: number; targetZ: number; bend: RoadBend;
  /** Metres over which the heading eases from the one it leaves the southern course with to the one of the climb. */
  turnIn: number;
  /** Two S-curves laid over the heading: amplitude (heading swing either side), wavelength in metres of road and phase. */
  swing: number; wave: number; phase: number;
  swing2: number; wave2: number; phase2: number;
}
export interface RoadBend { start: number; length: number; rate: number }
export interface RoadPoint { x: number; z: number; dx: number; dz: number }
export interface LegPoint { s: number; u: number; x: number; z: number; heading: number }
interface SteeringPoint { u: number; z: number }
export interface RoadPlan {
  bends: RoadBend[];
  /** z at u = PLAN_X0 + i * PLAN_DX. */
  z: Float64Array;
  /** The legs as walked: east first. Arc length from the point they leave the southern course. */
  legs: LegPoint[][];
  /** The heading of the long climb that was found to reach each leg's target. */
  climb: number[];
  /** Where each leg was told to arrive (x with its sign, z). */
  targets: { x: number; z: number }[];
}

/** Walks one end of the road out from the southern course with the climb heading `main`. `side` is +1 east, -1 west. */
function stride(south: (x: number) => number, side: number, spec: LegSpec, main: number, reach: number) {
  const u0 = LEG_FROM, z0 = south(side * u0), slope0 = south(side * (u0 + .5)) - south(side * (u0 - .5));
  const heading0 = Math.atan(slope0);
  const points: SteeringPoint[] = [];
  let u = u0, z = z0, s = 0;
  const headingAt = (s: number, z: number) => {
    const base = heading0 + (main - heading0) * ss(s, 0, spec.turnIn);
    // The S-curves live in the middle of the road: they ease in after the junction and die out in the last stretch before the target,
    // so the mouth is reached on a straight.
    const env = ss(s, 25, 95) * (1 - ss(z, spec.targetZ - 135, spec.targetZ - 66));
    const wiggle = env * (spec.swing * Math.sin(Math.PI * 2 * s / spec.wave + spec.phase) + spec.swing2 * Math.sin(Math.PI * 2 * s / spec.wave2 + spec.phase2));
    return Math.max(Math.min(8 * DEG, heading0), Math.min(78 * DEG, base + wiggle));
  };
  const h = .5;
  points.push({ u, z });
  while (u < reach) {
    const a = headingAt(s, z), du = Math.cos(a) * h, dz = Math.sin(a) * h, b = headingAt(s + h, z + dz);
    u += (du + Math.cos(b) * h) / 2; z += (dz + Math.sin(b) * h) / 2; s += h;
    if (Math.abs(s % 2) < 1e-9) points.push({ u, z });
  }
  return points;
}
/** |u| at which a walked leg reaches z. */
function uAt(points: SteeringPoint[], z: number) {
  for (let i = 1; i < points.length; i++) if (points[i].z >= z) { const a = points[i - 1], b = points[i], t = (z - a.z) / (b.z - a.z || 1); return a.u + (b.u - a.u) * t; }
  return Infinity;
}
/** Walks one end of the road out from the southern course, steering the climb so that the road passes through its target. */
function walkLeg(south: (x: number) => number, side: number, spec: LegSpec, reach = 540): { points: SteeringPoint[]; climb: number } {
  // The steeper the climb, the less far out the road is when it has risen to the target's z: bisect on the heading.
  let lo = 36 * DEG, hi = 72 * DEG;
  for (let i = 0; i < 26; i++) {
    const mid = (lo + hi) / 2;
    if (uAt(stride(south, side, spec, mid, reach), spec.targetZ) > spec.targetU) lo = mid; else hi = mid;
  }
  const climb = (lo + hi) / 2;
  return { points: stride(south, side, spec, climb, reach), climb };
}

/** The table: the southern course for |x| <= LEG_FROM and the two walked legs beyond it. */
export function buildRoadPlan(south: (x: number) => number, east: LegSpec, west: LegSpec): RoadPlan {
  const z = new Float64Array(PLAN_N);
  const legs = [walkLeg(south, 1, east), walkLeg(south, -1, west)];
  for (let i = 0; i < PLAN_N; i++) {
    const x = PLAN_X0 + i * PLAN_DX, side = x >= 0 ? 1 : -1;
    if (Math.abs(x) <= LEG_FROM) { z[i] = south(x); continue; }
    const pts = legs[side > 0 ? 0 : 1].points, u = Math.abs(x);
    let lo = 0, hi = pts.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid].u <= u) lo = mid; else hi = mid; }
    const a = pts[lo], b = pts[Math.min(lo + 1, pts.length - 1)], span = b.u - a.u || 1;
    z[i] = a.z + (b.z - a.z) * Math.max(0, Math.min(1, (u - a.u) / span));
  }
  // The GLSL carries three decimals: the table is rounded to them here, so both sides read the very same curve.
  for (let i = 0; i < PLAN_N; i++) z[i] = Math.round(z[i] * 1000) / 1000;
  const plan: RoadPlan = {
    z, legs: [], climb: legs.map(l => l.climb), bends: [east.bend, west.bend],
    targets: [east, west].map((spec, i) => ({ x: (i ? -1 : 1) * (spec.targetU - bendOffset(spec.bend, spec.targetZ)), z: spec.targetZ })),
  };
  plan.legs = [sampleLeg(plan, 1), sampleLeg(plan, -1)];
  return plan;
}

/** Catmull-Rom through the table at x, and its slope. Beyond the table the end slopes carry on in a straight line. */
export function planAt(z: ArrayLike<number>, x: number, out: { z: number; m: number }) {
  const u = (x - PLAN_X0) / PLAN_DX;
  if (u < 1 || u > PLAN_N - 2) {
    const e = u < 1 ? 1 : PLAN_N - 2, m = (z[e + 1] - z[e - 1]) / (2 * PLAN_DX);
    out.z = z[e] + m * (x - (PLAN_X0 + e * PLAN_DX)); out.m = m; return out;
  }
  const i = Math.min(PLAN_N - 3, Math.floor(u)), t = u - i, p0 = z[i - 1], p1 = z[i], p2 = z[i + 1], p3 = z[i + 2];
  const a = -.5 * p0 + 1.5 * p1 - 1.5 * p2 + .5 * p3, b = p0 - 2.5 * p1 + 2 * p2 - .5 * p3, c = -.5 * p0 + .5 * p2;
  out.z = ((a * t + b) * t + c) * t + p1; out.m = ((3 * a * t + 2 * b) * t + c) / PLAN_DX;
  return out;
}

// Integrate a smoothstep in heading. Both curvature and the change in offset
// vanish at the start. At the end the road continues on a straight tangent.
export function bendOffset(b: RoadBend, z: number) {
  const d = z - b.start;
  if (d <= 0) return 0;
  if (d >= b.length) return b.rate * (d - b.length / 2);
  const t = d / b.length;
  return b.rate * d * t * t * (1 - .5 * t);
}

const sample = { z: 0, m: 0 };
export function curveAt(plan: RoadPlan, u: number, out: RoadPoint) {
  const p = planAt(plan.z, u, sample), b = plan.bends[u >= 0 ? 0 : 1], side = u >= 0 ? 1 : -1;
  out.z = p.z; out.dz = p.m;
  out.x = u - side * bendOffset(b, p.z);
  out.dx = 1 - side * p.m * b.rate * ss(p.z, b.start, b.start + b.length);
  return out;
}

/** Grade, cut and fill are specified in metres on the finished road. Walk
 * that curve in 1 m midpoint steps, keeping a sample every 2 m for the grade. */
function sampleLeg(plan: RoadPlan, side: number) {
  const p = { x: 0, z: 0, dx: 0, dz: 0 }, points: LegPoint[] = [];
  const step = (u: number) => { curveAt(plan, u, p); return side / Math.hypot(p.dx, p.dz); };
  let u = side * LEG_FROM;
  for (let s = 0; Math.abs(u) < -PLAN_X0; s++) {
    if (s % 2 === 0) {
      curveAt(plan, u, p);
      points.push({ s, u, x: p.x, z: p.z, heading: Math.atan2(side * p.dz, p.dx) });
    }
    u += step(u + step(u) / 2);
  }
  return points;
}

/** GLSL uses the same table and bend parameters for each side. */
export function planGLSL(plan: RoadPlan) {
  const table = Array.from(plan.z, v => v.toFixed(3)).join(',');
  const bends = plan.bends.map(b => `vec3(${b.start.toFixed(7)},${b.length.toFixed(7)},${b.rate.toFixed(9)})`);
  return `
  const float ROAD_PLAN[${PLAN_N}]=float[${PLAN_N}](${table});
  vec2 roadPlanGen(float x){
    float u=(x-(${PLAN_X0.toFixed(1)}))/${PLAN_DX.toFixed(1)};
    float e=clamp(u,1.,${(PLAN_N - 2).toFixed(1)});
    int i=min(${PLAN_N - 3},int(floor(e)));float t=e-float(i);
    float p0=ROAD_PLAN[i-1],p1=ROAD_PLAN[i],p2=ROAD_PLAN[i+1],p3=ROAD_PLAN[i+2];
    float a=-.5*p0+1.5*p1-1.5*p2+.5*p3,b=p0-2.5*p1+2.*p2-.5*p3,c=-.5*p0+.5*p2;
    float m=((3.*a*t+2.*b)*t+c)/${PLAN_DX.toFixed(1)};
    float zc=((a*t+b)*t+c)*t+p1;
    if(u<1.||u>${(PLAN_N - 2).toFixed(1)})zc+=m*(x-(${PLAN_X0.toFixed(1)}+e*${PLAN_DX.toFixed(1)}));
    return vec2(zc,m);
  }
  float roadZGen(float x){return roadPlanGen(x).x;}
  // Signed lateral offset and its derivative with respect to z.
  vec2 roadBendGen(float side,float z){
    vec3 b=side>=0.?${bends[0]}:${bends[1]};
    float d=z-b.x,t=clamp(d/b.y,0.,1.);
    return sign(side)*b.z*vec2(d>=b.y?d-.5*b.y:d*t*t*(1.-.5*t),t*t*(3.-2.*t));
  }
  vec4 roadCurveGen(float u){
    vec2 p=roadPlanGen(u),bend=roadBendGen(u,p.x);
    return vec4(u-bend.x,p.x,1.-bend.y*p.y,p.y);
  }
  `;
}
