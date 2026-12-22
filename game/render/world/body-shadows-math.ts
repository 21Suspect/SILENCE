/**
 * How much of the sun a hiker's body hides from a point: the CPU twin of the shader in body-shadows.ts, for the tests. A body is a handful
 * of capsules; the ray from the point to the sun is measured against each.
 */
export type Vec = readonly [number, number, number];
export type Capsule = { a: Vec; b: Vec; r: number };
/** The sun's half width in radians: a shadow's edge is this much wider for every metre it has fallen. */
export const SUN_HALF = .0047;
/** The narrowest edge (metres), about a pixel at arm's length, and how near its own surface a body is left out of its own shadow. */
export const EDGE = .008, OWN_NEAR = .03, OWN_FAR = .4;
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** The share of the sun that is left at `p` (1 all, 0 none), `sun` the unit direction to it. */
export function sunPastBody(p: Vec, sun: Vec, body: readonly Capsule[]) {
  let near = 0, far = 0, gap = 1e9;
  for (const { a, b, r } of body) {
    const axis = sub(b, a), from = sub(p, a), long = Math.max(dot(axis, axis), 1e-6), lean = dot(axis, sun), along = dot(axis, from), ahead = dot(sun, from);
    // The nearest points of the ray and the capsule's axis.
    const s = Math.min(1, Math.max(0, (along - lean * ahead) / Math.max(long - lean * lean, 1e-6))), t = Math.max(0, s * lean - ahead);
    const off = Math.hypot(from[0] + sun[0] * t - axis[0] * s, from[1] + sun[1] * t - axis[1] * s, from[2] + sun[2] * t - axis[2] * s), edge = EDGE + t * SUN_HALF;
    const hidden = t > 0 ? 1 - smooth(r - edge, r + edge, off) : 0;
    near = Math.max(near, hidden); far = Math.max(far, hidden * smooth(OWN_FAR * .6, OWN_FAR, t));
    const q = Math.min(1, Math.max(0, along / long));
    gap = Math.min(gap, Math.hypot(from[0] - axis[0] * q, from[1] - axis[1] * q, from[2] - axis[2] * q) - r);
  }
  // On the body itself only what is well away from the spot counts (an arm over a leg), or its rough stand-in would shade its own cloth.
  const own = 1 - smooth(OWN_NEAR, OWN_NEAR * 2, gap);
  return 1 - (near * (1 - own) + far * own);
}
