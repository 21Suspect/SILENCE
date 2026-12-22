import * as THREE from 'three';
import type { Grade } from './final-image';

/**
 * The look of each time of day, as numbers: the exposure (the same indoors and out, final-image.ts exposureOf), white balance, saturation,
 * contrast, split toning, the night grade, vignette, grain and bloom. Three keys (noon, the golden hour either side of sunset,
 * and night) blended by the sun's elevation (the sine of its angle above the horizon). Pure, so it can be tested and tuned.
 */
type Key = Omit<Grade, 'shadows' | 'highlights'> & { shadows: readonly [number, number, number]; highlights: readonly [number, number, number] };

export const NOON: Key = {
  // Neutral to a touch warm: the cool shadow tint and the near-zero white balance read as a cold blue forest.
  // The anchor is the whole day's exposure, the wood, open ground and rooms alike: at 5.8 (where the old metering eye settled
  // looking into the wood) a sunlit clearing (the pad, the road, the beach) burned near white, "blinding" in play (2026-11-29).
  // 4.8 with the shade's own light raised (sky.ts SKY_NOON_LIFT): the wood is lit by more sky, not by a wider exposure, so the open
  // ground stays under the 5.8 that blinded. Contrast 1.15 and near-neutral shadows: with the shade readable, the old cool shadow
  // tint (.91 of red) and the flat 1.065 left noon a teal wash; sun and shade now differ in warmth because the lights do.
  // The day goes through the softer film (AgX): sun patches five times as bright as the shade beside them (post/ambient-light.ts)
  // burned out and went orange on ACES. It is flatter and paler through the middle, hence the contrast of 1.28. Its saturation is
  // plain 1 since the ground lost its mirror shine (terrain.ts LOOSE_SHEEN), the grey veil that 1.06 had been set against.
  // 4.0 (it was 4.7): the user found the day too bright (2026-12-22). A clearing's floor went from .47 of white to .38, the wood's
  // from .21 to .15; at 3.4 the shade under the trees closed up.
  minExposure: .4, maxExposure: 9, anchor: 4.0, bias: 0, temperature: .13, tint: -.015, saturation: 1, contrast: 1.28, film: 1,
  shadows: [.975, 1.005, 1.0], highlights: [1.05, 1.01, .95], scotopic: 0, vignette: .17, grain: 0, bloom: .05,
};
export const GOLDEN: Key = {
  // Kept at 10: the user compared the morning at 10 and at 6.2 (2026-11-29) and found 10 right and 6.2 too dark; only noon was
  // too bright (see NOON).
  minExposure: .4, maxExposure: 14, anchor: 10, bias: 0, temperature: .36, tint: -.04, saturation: .92, contrast: 1.07, film: 0,
  shadows: [.92, 1.01, 1.055], highlights: [1.12, .99, .85], scotopic: 0, vignette: .18, grain: 0, bloom: .068,
};
export const NIGHT: Key = {
  // The night's exposure decides how readable a moonlit wood is without the torch. Nothing closes it for a lamp or for the torch:
  // the cabin's lantern is set to read at it (prop-materials.ts), and the torch's light is soft up close (flashlight.ts TORCH_NEAR).
  // Blue, short of the first night key (white balance -.3, blue shadows, blue rod shift: a night frame 2.7 times bluer than red).
  // Neutral-warm (.86) read plain grey and 1.3 not blue enough; this key with the rod shift gives about 1.8.
  minExposure: .4, maxExposure: 90, anchor: 90, bias: 0, temperature: -.10, tint: -.075, saturation: .90, contrast: 1.035, film: 0,
  shadows: [.85, 1.07, 1.095], highlights: [1.04, 1.01, .94], scotopic: 1, vignette: .25, grain: 0, bloom: .073,
};

function blend(a: Key, b: Key, t: number): Key {
  const mix = (x: number, y: number) => x + (y - x) * t, mix3 = (x: readonly number[], y: readonly number[]) => [mix(x[0], y[0]), mix(x[1], y[1]), mix(x[2], y[2])] as const;
  // Exposure limits blend in log space: from 9 to 260 is a range of stops, not of units.
  const logMix = (x: number, y: number) => Math.exp(Math.log(x) + (Math.log(y) - Math.log(x)) * t);
  return {
    minExposure: logMix(a.minExposure, b.minExposure), maxExposure: logMix(a.maxExposure, b.maxExposure), bias: mix(a.bias, b.bias),
    anchor: logMix(a.anchor, b.anchor),
    temperature: mix(a.temperature, b.temperature), tint: mix(a.tint, b.tint), saturation: mix(a.saturation, b.saturation), contrast: mix(a.contrast, b.contrast), film: mix(a.film, b.film),
    shadows: mix3(a.shadows, b.shadows), highlights: mix3(a.highlights, b.highlights), scotopic: mix(a.scotopic, b.scotopic),
    vignette: mix(a.vignette, b.vignette), grain: mix(a.grain, b.grain), bloom: mix(a.bloom, b.bloom),
  };
}

const smooth = (x: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** The key for a sun elevation (sine): night below -0.12, golden hour round 0.05, noon above 0.35. */
export function gradeKey(elevation: number): Key {
  if (elevation <= .05) return blend(NIGHT, GOLDEN, smooth(elevation, -.12, .05));
  return blend(GOLDEN, NOON, smooth(elevation, .05, .35));
}

export function gradeFor(elevation: number, out?: Grade): Grade {
  const k = gradeKey(elevation), g = out ?? { ...k, shadows: new THREE.Color(), highlights: new THREE.Color() } as Grade;
  Object.assign(g, { ...k, shadows: g.shadows, highlights: g.highlights });
  g.shadows.setRGB(k.shadows[0], k.shadows[1], k.shadows[2]); g.highlights.setRGB(k.highlights[0], k.highlights[1], k.highlights[2]);
  return g;
}

/**
 * How thick the ground mist is: thickest from dusk to after dawn, thinning to about half when the sun is high and has
 * warmed the air, so a bright day shows its distance (the lake, the ridges) and the night closes in.
 */
// The mist under a high sun is an eleventh of the night's (it was a half, then a sixth): a clear summer day over alpine lake country is crisp, and
// at .5 and then .34 the island's range and the far mountains read through it as pale cut-outs. Dawn, dusk and night keep it all.
// .09 at noon (it was .16): with the shade lit, the mist at 40 m stood in front of the wood like early morning's.
export const fogDensityFor = (elevation: number) => 1 - .91 * smooth(elevation, .08, .5);
