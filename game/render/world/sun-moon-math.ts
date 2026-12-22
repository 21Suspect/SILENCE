/**
 * The sizes and the geometry of the sun's and the moon's discs (sun-moon.ts), without three.js, for tests.
 */

export type Vec3 = readonly [number, number, number];

/** Angular radii in radians. The real sun's is .00465 and the moon's .0045: at true size they were a 9 pixel dot at 1440p. The sun
 * is drawn twice as wide and the moon 3.4 times, as a photograph with a longer lens shows them beside a landscape. */
export const SUN_RADIUS = .0095;
export const MOON_RADIUS = .0155;
/** The share of its texture's half width the moon's disc takes (tools/assets/generate-moon.py DISC). */
export const MOON_TEXTURE_DISC = .94;

/**
 * A disc's height against its width at this elevation (radians): the air lifts the lower limb more than the upper one. From
 * Bennett's refraction, the gradient takes a fifth off at the horizon, a tenth at 1.5 degrees and next to nothing past 8.
 */
export function refractionSquash(elevation: number) {
  return 1 - .19 * Math.exp(-Math.max(0, elevation * 180 / Math.PI) / 1.7);
}

/**
 * The pole the sun's and the moon's paths turn about: `latitude` degrees up in the north (+Z), turned `turn` radians about the
 * vertical with the path (sky.ts solarDirection and SUN_TURN). The moon's north points at it, so it stands upright where it is highest
 * and leans as it rises and sets.
 */
export function celestialPole(turn: number, latitude = 49): Vec3 {
  const lat = latitude * Math.PI / 180;
  return [Math.cos(lat) * Math.sin(turn), Math.sin(lat), Math.cos(lat) * Math.cos(turn)];
}

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: Vec3): Vec3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/**
 * A disc's right and up, as the eye looking at `direction` sees them: up is the way to `pole` across the sky, right what a camera
 * looking along `direction` with that up calls right. `direction` and `pole` are unit vectors.
 */
export function discAxes(direction: Vec3, pole: Vec3): { right: Vec3; up: Vec3 } {
  const along = direction[0] * pole[0] + direction[1] * pole[1] + direction[2] * pole[2];
  let up: Vec3 = [pole[0] - direction[0] * along, pole[1] - direction[1] * along, pole[2] - direction[2] * along];
  // Looking straight at the pole there is no way towards it; any will do (neither body ever goes there).
  if (Math.hypot(up[0], up[1], up[2]) < 1e-6) up = [1, 0, 0];
  up = unit(up);
  return { right: unit(cross(direction, up)), up };
}

/** A disc's diameter in pixels, at the middle of a picture `height` pixels high with this vertical field of view (degrees). */
export function discPixels(radius: number, fov: number, height: number) {
  return Math.tan(radius) / Math.tan(fov * Math.PI / 360) * height;
}

/**
 * The moon's brightness and colour at an elevation, each channel against what it is high up: `here` is the air's transmittance
 * towards it and `high` that of a moon well up (sky-model.ts). The model's air takes nearly all the blue at the horizon, a deep red
 * ember; to the power .75 the low moon is the yellow-orange, dimmer one a clear evening shows, through the night grade's cooling
 * (at .6 it came out a pale straw on screen).
 */
export function moonTint(here: Vec3, high: Vec3): Vec3 {
  const channel = (i: number) => Math.min(1.04, Math.pow(Math.max(0, here[i]) / Math.max(1e-6, high[i]), .75));
  return [channel(0), channel(1), channel(2)];
}
