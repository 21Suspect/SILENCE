import type * as THREE from 'three';
import { perfOn } from '../../core/perf-flags';
import { forestReach } from '../../core/quality-levels';

/**
 * Where the streamed trees (forest.ts) dissolve into their impostors (far-forest.ts), metres from the eye [from, to]; both read it
 * here so the two halves of the dither stay one band. Trees beyond 55 m were about a million of the forest view's 3.3 million
 * triangles, sprays and limbs of a few pixels each that 4x MSAA shades again for every triangle touching a pixel. The hard case is
 * a row of pines against the sky (the road bridge, 78,-118, at 15:12): there the two were made to match, .518 of the crowns' stretch
 * covered against .510 in the pictures and a brightness of .0145 against .0148 (foliage-shading.ts centreCoverage, impostors.ts).
 * ?perf-off=nearImpostors keeps 83 to 98 m and the old atlas.
 */
export const TREE_HAND_FAR: readonly [number, number] = [83, 98];
export const TREE_HAND_NEAR: readonly [number, number] = [53, 68];
/** The island impostors' texels a view, [across, up], when they stand in from 53 m: a tree 25 m tall is about 440 px there at
 *  1440 rows, against 256 texels up before. Across, 224 still holds 20 texels a metre of a spruce, above what the screen shows.
 *  The atlas grows from 66 to 87 MiB with its mips. */
export const NEAR_FRAME: readonly [number, number] = [224, 384];
export const nearImpostors = () => perfOn('nearImpostors');

/**
 * The share of their full distances at which the streamed forest hands over to its pictures (quality-levels.ts forestReach), as the
 * shaders read it: x multiplies a squared distance before it is held against a band, so one number moves every band of a thing and
 * of its picture together, and the two halves of a dither stay one band. `trees` also carries the young growth, the stones, stumps,
 * logs and branches; `plants` the undergrowth, which is rebuilt on its own.
 */
export const forestScale = { trees: { value: 1 }, plants: { value: 1 } };
/** What the settings ask for now (engine.ts resize puts the level and the rows of the output on the scene). */
export const wantedReach = (scene: THREE.Scene) => perfOn('forestReach')
  ? forestReach((scene.userData.graphicsForest as number | undefined) ?? 2, (scene.userData.graphicsRows as number | undefined) ?? 0) : 1;
/** scene.userData key: far-forest.ts sets it once the island's impostors stand, and only then do the streamed trees come in. */
export const IMPOSTORS_STAND = 'treeImpostorsStand';
