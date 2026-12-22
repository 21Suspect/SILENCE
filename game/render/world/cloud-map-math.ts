/**
 * The pure parts of the volumetric clouds (cloud-map.ts): where a ray lands in the map and back, how a map is read again after the
 * player and the wind have moved, how fast it is drawn, the day's weather, how cloud scatters light, and the frame the ground's
 * shadow map is drawn in. The shaders do the same sums; the tests check them here.
 */

export const CLOUDS = {
  /** The layer curves round a planet this large (metres), far smaller than the Earth so the far clouds come down to the horizon
   * some 35 km out instead of running on as a flat lid. */
  planet: 600_000,
  /** The height a map is read at when the player or the wind has moved since it was drawn (metres above sea level). */
  mean: 1350,
  /** The thin high layer (metres). */
  cirrus: 7000,
  /** The wind that carries the clouds, metres a second along x and z: the way the flat clouds drifted before, at the 6 m/s of a
   * fair day's cumulus. */
  wind: [-5.6, -1.9] as const,
  /** How far the tops lean downwind of the bases (metres over the whole layer). */
  shear: 260,
  /** Horizontal size of the weather field's two reads (metres) and of the two noises (the lumps and their torn edges). */
  cover: 16_500, coverB: 41_000, coverSheet: 11_000, base: 2900, detail: 560,
} as const;

export const MAP = {
  size: 1536, sizeLow: 1024, tiles: 12,
  /** Seconds to draw a whole map, the most tiles a frame takes in play, and after a jump of the clock or the player. */
  seconds: 1.6, perFrame: 2, hurry: 12,
  /** A jump: the sun further than this from where the map had it (radians), the player further than this (metres), or the clock
   * of the clouds moved by more than this (seconds). A day runs 0.25 degrees a second, so play never gets near the first. */
  jumpAngle: 1.5 * Math.PI / 180, jumpMetres: 150, jumpSeconds: 10,
  /** Seconds to fade a hurried map in over the one on screen. */
  quickFade: .35,
} as const;

export const SHADOW = {
  /** Texels a side, and tiles a side (drawn one a turn, like the sky's). */
  size: 512, tiles: 4,
  /** The land it must cover: half the island's square, and the lowest and highest ground (metres). */
  extent: 768, low: -12, high: 220,
  /** A thick cloud leaves this share of the key light. */
  floor: .15,
} as const;

export type Vec3 = [number, number, number];

/** Hemi-octahedral: the upper half of the sphere onto a whole square, the horizon on its border. `y` must not be negative. */
export function hemiOctEncode(x: number, y: number, z: number): [number, number] {
  const s = Math.abs(x) + Math.abs(y) + Math.abs(z), px = x / s, pz = z / s;
  return [(px + pz) * .5 + .5, (px - pz) * .5 + .5];
}
export function hemiOctDecode(u: number, v: number): Vec3 {
  const ex = u * 2 - 1, ey = v * 2 - 1, px = (ex + ey) * .5, pz = (ex - ey) * .5, y = Math.max(0, 1 - Math.abs(px) - Math.abs(pz));
  const l = Math.hypot(px, y, pz);
  return [px / l, y / l, pz / l];
}

/** Distance along a ray from an eye `eye` metres up, whose cosine with the vertical is `mu` (0 or more), to the shell `height`
 * metres up round the planet. The form that does not subtract two nearly equal numbers: the GPU has 24 bits. */
export function shellDistance(mu: number, eye: number, height: number, radius: number = CLOUDS.planet) {
  const b = (radius + eye) * mu, c = (height - eye) * (2 * radius + height + eye);
  return c / (b + Math.sqrt(b * b + c));
}

/** The direction to read a map in, to see along `ray` now what it recorded: the point the ray meets the middle of the layer,
 * shifted by the player's own movement since (`moved`, metres) less the wind's (`seconds` of it). */
export function driftedRay(ray: Vec3, moved: Vec3, seconds: number, eye: number, wind: readonly [number, number] = CLOUDS.wind): Vec3 {
  const d = shellDistance(Math.max(ray[1], 0), eye, CLOUDS.mean);
  const x = ray[0] * d + moved[0] - wind[0] * seconds, y = Math.max(ray[1], 0) * d, z = ray[2] * d + moved[2] - wind[1] * seconds;
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

/** Units of work to draw this frame: what a steady pace over `MAP.seconds` owes by now, at most `most`. */
export function unitsDue(elapsed: number, done: number, total: number, most: number, seconds: number = MAP.seconds) {
  return Math.max(0, Math.min(most, total - done, Math.floor(elapsed / seconds * total) + 1 - done));
}

/** The blend from the map before to the current one: it follows the next map's progress and never goes back; a hurried map fades
 * in by its own clock. */
export function crossfade(shown: number, progress: number, hurried: boolean, dt: number) {
  return Math.min(1, Math.max(shown, hurried ? shown + dt / MAP.quickFade : progress, 0));
}

export function hasJumped(sunAngle: number, metres: number, seconds: number) {
  return sunAngle > MAP.jumpAngle || metres > MAP.jumpMetres || seconds < 0 || seconds > MAP.jumpSeconds;
}

export type CloudWeather = {
  /** Share of the ground in the clouds' shadow (coverThreshold): the sky looks far fuller than this, for the sides of the far ones. */
  cover: number;
  /** 0 heaped cumulus, 1 a flat broken sheet. */
  flat: number;
  /** The flat bases' height and the room above them for the tallest tower (metres). */
  base: number; thick: number;
  /** Extinction inside cloud (1/m). */
  sigma: number;
  /** The high streaks, 0 to 1. */
  cirrus: number;
};

/** The day's weather by the game's hour. Morning stratus burning off, fair-weather cumulus at midday, towers in the late
 * afternoon, broken stratocumulus at the golden hour, a thin broken night. */
const DAY: readonly (readonly [number, CloudWeather])[] = [
  [0, { cover: .17, flat: .2, base: 1300, thick: 520, sigma: .030, cirrus: .18 }],
  [3, { cover: .18, flat: .25, base: 1200, thick: 500, sigma: .030, cirrus: .18 }],
  [5.2, { cover: .46, flat: .95, base: 620, thick: 420, sigma: .040, cirrus: .18 }],
  [6.6, { cover: .42, flat: 1, base: 640, thick: 430, sigma: .040, cirrus: .18 }],
  [8, { cover: .33, flat: .75, base: 760, thick: 560, sigma: .045, cirrus: .20 }],
  [9.5, { cover: .27, flat: .2, base: 920, thick: 900, sigma: .060, cirrus: .22 }],
  [11, { cover: .29, flat: 0, base: 960, thick: 1150, sigma: .065, cirrus: .22 }],
  [13.5, { cover: .30, flat: 0, base: 1000, thick: 1250, sigma: .070, cirrus: .24 }],
  [16.2, { cover: .27, flat: 0, base: 1000, thick: 1400, sigma: .070, cirrus: .26 }],
  [17.8, { cover: .18, flat: .9, base: 1100, thick: 430, sigma: .050, cirrus: .30 }],
  // Past six the sun is under 5 degrees and the ground takes no shadows: the golden sheet can close up.
  [18.6, { cover: .46, flat: 1, base: 1150, thick: 430, sigma: .045, cirrus: .34 }],
  [19.3, { cover: .32, flat: 1, base: 1150, thick: 380, sigma: .042, cirrus: .34 }],
  [20.6, { cover: .20, flat: .45, base: 1200, thick: 560, sigma: .035, cirrus: .24 }],
  [22.5, { cover: .17, flat: .2, base: 1300, thick: 520, sigma: .030, cirrus: .20 }],
];

export function cloudWeather(hours: number): CloudWeather {
  const h = ((hours % 24) + 24) % 24;
  let i = DAY.length - 1;
  while (i > 0 && DAY[i][0] > h) i--;
  const [at, a] = DAY[i], [next, b] = i + 1 < DAY.length ? DAY[i + 1] : [DAY[0][0] + 24, DAY[0][1]];
  // Eased between the keys: each change starts and ends gently, so the sky never turns a corner.
  const s = Math.min(1, Math.max(0, (h - at) / (next - at))), t = s * s * (3 - 2 * s);
  const mix = (x: number, y: number) => x + (y - x) * t;
  return { cover: mix(a.cover, b.cover), flat: mix(a.flat, b.flat), base: mix(a.base, b.base), thick: mix(a.thick, b.thick), sigma: mix(a.sigma, b.sigma), cirrus: mix(a.cirrus, b.cirrus) };
}

/** The weather field's level above which there is cloud, for a share of the ground in the clouds' shadow at noon: measured on the
 * shadow map over 120 stretches of weather a level (work/cloud-lab/plan-calib2.mjs). The sky shows more than the ground, for the
 * sides of the far clouds: 0.07 of the ground reads as 13 % cover to someone looking up and round, 0.23 as 34 %, 0.3 as 42 %. */
export const COVER_QUANTILES: readonly (readonly [number, number])[] = [
  [0, .64], [.03, .56], [.07, .53], [.11, .51], [.15, .47], [.23, .45], [.30, .42], [.34, .38], [.53, .32], [.7, .24], [1, .06],
];
export function coverThreshold(cover: number) {
  const c = Math.min(1, Math.max(0, cover));
  let i = 1;
  while (i < COVER_QUANTILES.length - 1 && COVER_QUANTILES[i][0] < c) i++;
  const [c0, t0] = COVER_QUANTILES[i - 1], [c1, t1] = COVER_QUANTILES[i];
  return t0 + (t1 - t0) * (c - c0) / (c1 - c0);
}

/** Henyey-Greenstein, scaled so that scattering evenly all round is 1. */
export function henyeyGreenstein(cos: number, g: number) {
  return (1 - g * g) / Math.pow(1 + g * g - 2 * g * cos, 1.5);
}

/** Water droplets throw most light on (the silver lining) and some straight back: two lobes. */
export const PHASE = { forward: .78, moon: .34, moonDepth: 1.7, moonGain: .32, moonLining: .014, moonRim: .72, back: -.28, share: .62,
  /** Further scatterings, approximated: each octave gives `gain` of the light, is dimmed by `reach` of the optical depth and has
   * `spread` of the direction left. */
  gain: .5, reach: .4, spread: .55, octaves: 3 } as const;

export const cloudLobes = (cos: number, spread = 1) =>
  PHASE.share * henyeyGreenstein(cos, PHASE.forward * spread) + (1 - PHASE.share) * henyeyGreenstein(cos, PHASE.back * spread);

/** The key light scattered towards the eye through `depth` of optical depth, all octaves (the march's sun term). Under the moon the
 * shadow goes deeper, less is passed round inside, and a narrow lobe lines the thin edges near the moon. */
export function scattered(cos: number, depth: number, moon = false) {
  let sum = moon ? PHASE.moonLining * henyeyGreenstein(cos, .85) * Math.exp(-depth * PHASE.moonDepth) : 0;
  const gain = moon ? PHASE.moonGain : PHASE.gain, deep = depth * (moon ? PHASE.moonDepth : 1), forward = moon ? PHASE.moon / PHASE.forward : 1;
  for (let i = 0; i < PHASE.octaves; i++) {
    const spread = PHASE.spread ** i * forward;
    sum += gain ** i * (PHASE.share * henyeyGreenstein(cos, PHASE.forward * spread) + (1 - PHASE.share) * henyeyGreenstein(cos, PHASE.back * PHASE.spread ** i)) * Math.exp(-deep * PHASE.reach ** i);
  }
  return sum;
}

/** How strongly the clouds' shadows show for a key this high (the sine of its elevation): in full from 5 degrees, gone by 2. */
export function shadowStrength(keyY: number) {
  const t = Math.min(1, Math.max(0, (keyY - .0349) / (.0872 - .0349)));
  return t * t * (3 - 2 * t);
}

/** The soft rim of a cloud's shadow (metres across the light): the sun and the moon are half a degree wide, the cloud is
 * `base / keyY` away. */
export function penumbraRadius(base: number, keyY: number) {
  return Math.min(160, base / Math.max(keyY, .035) * .00465);
}

/**
 * The frame the shadow map is drawn in: across the key light, so every point on one of its rays reads one texel whatever its
 * height, and a low sun's long shadows cost no resolution. `right` and `up` are the map's axes, `centre` and `half` the piece of
 * that plane the island covers.
 */
export function shadowFrame(key: Vec3, extent: number = SHADOW.extent, low: number = SHADOW.low, high: number = SHADOW.high) {
  const [kx, ky, kz] = key;
  const flat = Math.hypot(kx, kz);
  // up x key; a key straight overhead has no azimuth, and any will do.
  const right: Vec3 = flat > 1e-4 ? [kz / flat, 0, -kx / flat] : [1, 0, 0];
  const up: Vec3 = [ky * right[2] - kz * right[1], kz * right[0] - kx * right[2], kx * right[1] - ky * right[0]];
  const range = (axis: Vec3) => {
    const x = Math.abs(axis[0]) * extent, z = Math.abs(axis[2]) * extent, a = axis[1] * low, b = axis[1] * high;
    return [Math.min(a, b) - x - z, Math.max(a, b) + x + z];
  };
  const [u0, u1] = range(right), [v0, v1] = range(up);
  return { right, up, centre: [(u0 + u1) / 2, (v0 + v1) / 2] as [number, number], half: [(u1 - u0) / 2, (v1 - v0) / 2] as [number, number] };
}

export const dot3 = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
