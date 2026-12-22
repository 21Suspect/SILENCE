/**
 * The geometry and the patterns of the glare seen through the walker's dark glacier glasses (sun-flare.ts), without three.js, for
 * tests. Screen positions are texture coordinates (0 to 1, y up); distances on the screen are in screen heights; directions in the
 * camera's frame look along -z.
 */

export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];

/** Points across the disc that the depth buffer is read at: a branch across it hides some and not others. */
export const FLARE_SAMPLES = 20;
/** Seconds to close 63 % of a change in how much of the light shows: walking past trunks flickers gently, never strobes. */
export const EASE = .075, CALM_EASE = .3;
/** How far past the frame's edge (radians) the glare has faded away. */
export const EDGE_FADE = 8 * Math.PI / 180;
/** The moon's glare against the sun's: only its veil and a hint of rays. */
export const MOON_FLARE = .18;
/** The most the glare may add, of white, away from the light: nothing in the world can hide in it. */
export const VEIL_LIMIT = .12;
/** The most it may add right round the light. */
export const NEAR_LIMIT = .42;

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** The share of the way to the new value taken in a frame of `dt` seconds. */
export function easeShare(dt: number, calm: boolean) {
  return 1 - Math.exp(-Math.max(0, dt) / (calm ? CALM_EASE : EASE));
}

/** `n` points filling the unit disc evenly (Vogel's spiral). */
export function discSamples(n = FLARE_SAMPLES): Vec2[] {
  return Array.from({ length: n }, (_, i) => {
    const r = Math.sqrt((i + .5) / n), a = i * 2.39996323;
    return [r * Math.cos(a), r * Math.sin(a)] as Vec2;
  });
}

/** Where a direction in the camera's frame lands on the screen, or null behind the eye. `tanX`, `tanY`: the half fields of view. */
export function screenOf(view: Vec3, tanX: number, tanY: number): Vec2 | null {
  if (view[2] >= -1e-6) return null;
  return [view[0] / -view[2] / tanX * .5 + .5, view[1] / -view[2] / tanY * .5 + .5];
}

/** The angle (radians) by which a unit direction in the camera's frame lies outside the picture; 0 inside it. */
export function outsideFrame(view: Vec3, tanX: number, tanY: number) {
  const x = Math.hypot(1, tanX), y = Math.hypot(1, tanY);
  const past = Math.max((view[0] + tanX * view[2]) / x, (-view[0] + tanX * view[2]) / x, (view[1] + tanY * view[2]) / y, (-view[1] + tanY * view[2]) / y);
  return Math.asin(Math.min(1, Math.max(0, past)));
}

/** 1 in the picture, down to nothing EDGE_FADE outside it. */
export const frameFade = (outside: number) => 1 - smooth(0, EDGE_FADE, outside);

/** The share of a disc's area above the horizon: its centre `elevation` radians up, its radius `radius`. */
export function horizonShare(elevation: number, radius: number) {
  const t = Math.min(1, Math.max(-1, elevation / radius));
  return .5 + (t * Math.sqrt(1 - t * t) + Math.asin(t)) / Math.PI;
}

/** The faint reflections between the glass and the eye lie on the line from the light through the middle of the view, at these
 * shares of the light's way from the middle (below 0: the far side of it). */
export const GHOSTS = [-.42, -.93, .47] as const;
export function ghostCentres(light: Vec2): Vec2[] {
  return GHOSTS.map(k => [.5 + (light[0] - .5) * k, .5 + (light[1] - .5) * k] as Vec2);
}

/** The glare grows as the light nears the middle of the view (`distance` from it in screen heights). */
export const gazeStrength = (distance: number) => .38 + .62 * (1 - smooth(.05, 1., distance));

/** The most that may be added `distance` screen heights from the light. */
export const glareLimit = (distance: number) => VEIL_LIMIT + (NEAR_LIMIT - VEIL_LIMIT) * (1 - smooth(.07, .26, distance));

/** The veil of scattered light, of white, `distance` from the light (sun-flare.ts has the same in GLSL). */
export function veilAt(distance: number, gaze: number) {
  return gaze * (.07 * Math.exp(-distance * distance / (.5 * .5)) + .25 / (1 + (distance / .055) ** 2));
}

/** A small seeded generator (mulberry32): the lens wears the same scratches every time. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The rays round the light, by angle: thin soft streaks from lashes and fine scratches, uneven on purpose (bunched above and
 * below, where lashes lie), no regular star. RGBA per step round the circle: two sets (strength, length), the second showing as
 * the light is partly covered.
 */
export function rayPattern(size = 1024, seed = 7153) {
  const data = new Uint8Array(size * 4), next = random(seed);
  for (let set = 0; set < 2; set++) {
    const strength = new Float32Array(size), length = new Float32Array(size), weight = new Float32Array(size);
    for (let n = 0; n < (set ? 46 : 64); n++) {
      // A third of them within 25 degrees of straight up or down.
      const lash = next() < .34, at = lash ? (next() < .5 ? .25 : .75) + (next() - .5) * .14 : next();
      const long = next(), width = (.0009 + next() * next() * .0032) * size, power = .18 + next() ** 2 * .82, reach = .22 + long ** 3 * .78;
      const centre = at * size, span = Math.ceil(width * 3);
      for (let k = -span; k <= span; k++) {
        const i = ((Math.round(centre) + k) % size + size) % size, x = (Math.round(centre) + k - centre) / width, v = power * Math.exp(-x * x);
        strength[i] = Math.min(1, strength[i] + v); length[i] += reach * v; weight[i] += v;
      }
    }
    for (let i = 0; i < size; i++) {
      data[i * 4 + set * 2] = Math.round(255 * strength[i]);
      data[i * 4 + set * 2 + 1] = Math.round(255 * (weight[i] > 1e-6 ? length[i] / weight[i] : 0));
    }
  }
  return data;
}

/**
 * What sits on the glass, RG per texel: R fine dust and a few hairs, G wide soft smears (a wiped finger). It lights only near
 * the light. Drawn speck by speck, so it costs a few milliseconds once.
 */
export function glassPattern(size = 512, seed = 2911) {
  const dust = new Float32Array(size * size), smear = new Float32Array(size * size), next = random(seed);
  // A soft ellipse, long along `angle`.
  const spot = (into: Float32Array, cx: number, cy: number, long: number, short: number, angle: number, power: number) => {
    const c = Math.cos(angle), s = Math.sin(angle), reach = Math.ceil(long * 2.2);
    for (let y = Math.max(0, Math.floor(cy - reach)); y < Math.min(size, cy + reach); y++) for (let x = Math.max(0, Math.floor(cx - reach)); x < Math.min(size, cx + reach); x++) {
      const u = ((x - cx) * c + (y - cy) * s) / long, v = (-(x - cx) * s + (y - cy) * c) / short, q = u * u + v * v;
      if (q < 4.8) into[y * size + x] += power * Math.exp(-q * 1.4);
    }
  };
  for (let i = 0; i < 260; i++) { const r = .7 + next() ** 3 * 2.4; spot(dust, next() * size, next() * size, r, r * (.6 + next() * .4), next() * 6.283, .25 + next() ** 2 * .75); }
  for (let i = 0; i < 9; i++) spot(dust, next() * size, next() * size, 9 + next() * 26, .65, next() * 6.283, .22 + next() * .3);
  const wipe = next() * 6.283;
  for (let i = 0; i < 20; i++) spot(smear, next() * size, next() * size, 36 + next() * 70, 5 + next() * 12, wipe + (next() - .5) * .7, .12 + next() * .3);
  const data = new Uint8Array(size * size * 2);
  for (let i = 0; i < size * size; i++) { data[i * 2] = Math.min(255, Math.round(dust[i] * 255)); data[i * 2 + 1] = Math.min(255, Math.round(smear[i] * 255)); }
  return data;
}
