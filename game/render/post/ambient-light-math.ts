/**
 * The light that is not the sun, as one sum. The CPU twin of ambient-light.ts's shader, for the tests; the reasoning is there.
 * Everything here is irradiance (what falls on a surface), so a surface's own colour never matters.
 */
export type RGB = readonly [number, number, number];
/** The brightest a matt surface can be (a clean birch's bark, dry sand): what a pixel shines above it was lit by something else. */
export const BRIGHTEST_ALBEDO = .55;
/** Past that the surface is lit by a lamp, and how pale it is cannot be told: its ambient part is taken for `LAMPLIT_SHARE` of the
 * brightest one's by the time it shines `LAMPLIT_BY` times that. Counted in full, the night's sky light made the cabin's lamplit logs 14 % brighter. */
export const LAMPLIT_SHARE = .3, LAMPLIT_BY = 4;
/** Light on the forest floor's own colour: what the ground throws back up. */
export const GROUND_ALBEDO: RGB = [.13, .115, .07];
const luma = (c: RGB) => c[0] * .2126 + c[1] * .7152 + c[2] * .0722;

/** What the forward pass lit a surface with (`was`) and the sun's own part of it, and what it should have been lit with (`now`): the pixel's new colour. */
export function relight(color: RGB, was: RGB, now: RGB, sun: RGB): RGB {
  // More light than ambient and sun could make on the brightest surface is a torch, a lamp, a glowing thing or light through a
  // leaf: that part is left alone.
  const most = luma([was[0] + sun[0], was[1] + sun[1], was[2] + sun[2]]) * BRIGHTEST_ALBEDO / Math.PI, l = luma(color);
  const over = Math.min(1, Math.max(0, (l / Math.max(most, 1e-9) - 1) / (LAMPLIT_BY - 1))), part = most * (1 - (1 - LAMPLIT_SHARE) * over * over * (3 - 2 * over)), share = l > most ? part / l : 1;
  return [0, 1, 2].map(i => color[i] * (1 - share + share * (now[i] + sun[i]) / Math.max(was[i] + sun[i], 1e-7))) as unknown as RGB;
}

/** 32 sectors of the half circle a slice sees, each worth the same light on the surface: the bits from `low` to `high` (0..1). */
export function sectors(low: number, high: number) {
  const from = Math.min(32, Math.max(0, Math.round(low * 32))), to = Math.min(32, Math.max(0, Math.round(high * 32))), n = to - from;
  return n <= 0 ? 0 : n >= 32 ? 0xffffffff : ((2 ** n - 1) * 2 ** from) >>> 0;
}
export function bitCount(v: number) {
  v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}
