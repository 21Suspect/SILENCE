/**
 * The settings of the fine occlusion (ambient-occlusion.ts), free of three.js so they can be tested.
 */

/** What each setting level (0 off, 1 medium, 2 high) costs and buys. Slices are the directions per pixel, steps the samples per side of a slice.
 * The directions turn every frame and the result accumulates over about eight frames, so two slices a frame gather what more would in one. */
export const aoQuality = (level: number) => level >= 2 ? { on: true, slices: 2, steps: 8, scale: .5 } : level === 1 ? { on: true, slices: 2, steps: 5, scale: .5 } : { on: false, slices: 0, steps: 0, scale: .5 };

/** How far it looks, in metres. It was .7: with every sample a wall, more threw a dark halo round each tuft. Now that a sample is only as
 * thick as a blade or a branch (AO_THICK), light passes behind it, and two metres reach the hollow under a bush, a log and a trunk's roots. */
export const AO_RADIUS = 2;
/** How thick anything in the depth buffer is taken to be (metres): what is behind that is open again. A leaf is thinner, a trunk thicker. */
export const AO_THICK = .16;
/** Past FADE_NEAR metres the effect thins out, gone at FADE_FAR: there two metres are a few pixels. */
export const AO_FADE_NEAR = 26, AO_FADE_FAR = 60;

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Distance falloff of the whole effect (1 near, 0 far). */
export const aoDistanceFade = (viewDistance: number) => 1 - smooth(AO_FADE_NEAR, AO_FADE_FAR, viewDistance);
