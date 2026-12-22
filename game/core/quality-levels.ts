/**
 * What each quality level sets. The world is the same at every level: the same trees, plants, weather and light stand in the same
 * places, so nobody sees less of the forest or of what walks in it than a friend on a faster machine. What changes is how far the
 * modelled plants and trees reach before their pictures take over, how finely the ground is worked out, and the shadows, the edges
 * and the mist. Every level draws at the full resolution the player chose: none draws fewer pixels and scales them up.
 *
 * Where a frame goes was measured at 1920 x 1080 on two GPUs (2026-12-22, spawn trail at noon): an RTX 5070 Ti needs 5.3 ms on
 * High, the two-unit Radeon in a Ryzen 7 9700X 431 ms, of which 388 are the scene itself: the ground's shading alone about 200,
 * the sun's shadow map 60, 4x MSAA 80. The old Low changed none of those three much and saved less than half.
 *
 * Pure: no DOM, no three.js (tests/core/quality-levels.test.mjs).
 */
export const QUALITY_LEVELS = ['low', 'medium', 'high', 'ultra'] as const;
export type QualityLevel = typeof QUALITY_LEVELS[number];
/** `auto` picks one of the levels for the machine (auto-quality.ts); `custom` is hand-set. */
export type Quality = QualityLevel | 'auto' | 'custom';

/** The part of the settings a level decides. */
export type Picture = {
  /** The sun's shadow map, texels a side; and how often it may be redrawn (0: as often as it needs, else Hz). */
  shadows: number; shadowRate: number;
  waterDetail: number; reflections: number;
  fog: number;
  ambientOcclusion: number;
  /** 0 off, 1 the edge pass alone, 2 and 4 with that many MSAA samples. */
  aa: number;
  anisotropy: number;
  /** How the near ground is worked out: 0 lean, 1 with a short relief, 2 whole (render/world/terrain.ts). */
  groundDetail: number;
  /** How far modelled trees and plants reach before their simpler copies and pictures take over: 0 to 3 (forestReach below). */
  forestDetail: number;
};

export const LEVELS: Record<QualityLevel, Picture> = {
  low: { shadows: 1024, shadowRate: 0, waterDetail: 0, reflections: 256, fog: .5, ambientOcclusion: 1, aa: 1, anisotropy: 4, groundDetail: 0, forestDetail: 0 },
  medium: { shadows: 2048, shadowRate: 0, waterDetail: 1, reflections: 512, fog: .75, ambientOcclusion: 1, aa: 1, anisotropy: 8, groundDetail: 1, forestDetail: 1 },
  high: { shadows: 4096, shadowRate: 0, waterDetail: 2, reflections: 768, fog: 1, ambientOcclusion: 2, aa: 4, anisotropy: 16, groundDetail: 2, forestDetail: 2 },
  ultra: { shadows: 4096, shadowRate: 0, waterDetail: 2, reflections: 1024, fog: 1, ambientOcclusion: 2, aa: 4, anisotropy: 16, groundDetail: 2, forestDetail: 3 },
};
export const PICTURE_KEYS = Object.keys(LEVELS.high) as (keyof Picture)[];

/** The choices of each setting, for the menu and for reading a save. */
export const PICTURE_CHOICES: { readonly [K in keyof Picture]: readonly number[] } = {
  shadows: [1024, 2048, 4096], shadowRate: [0, 30], waterDetail: [0, 1, 2], reflections: [256, 512, 768, 1024], fog: [.5, .75, 1],
  ambientOcclusion: [0, 1, 2], aa: [0, 1, 2, 4], anisotropy: [1, 2, 4, 8, 16],
  groundDetail: [0, 1, 2], forestDetail: [0, 1, 2, 3],
};

/** The rows the hand-overs of trees and plants were judged at (tree-range.ts, undergrowth.ts REACH). */
const JUDGED_ROWS = 1440;
/**
 * The share of their full distances at which the forest's hand-overs happen. A tree 53 m away on 1440 rows is as many pixels tall as
 * one 40 m away on 1080, so fewer rows hand over nearer with nothing to see; on top of that each level gives up (or adds) a little.
 * In steps of a twentieth: every change places the forest anew.
 */
export function forestReach(forestDetail: number, rows: number) {
  const level = [.8, .92, 1, 1.25][Math.max(0, Math.min(3, Math.round(forestDetail)))];
  const sized = Math.max(.7, Math.min(1, (rows > 0 ? rows : JUDGED_ROWS) / JUDGED_ROWS));
  return Math.max(.55, Math.min(1.25, Math.round(level * sized * 20) / 20));
}
