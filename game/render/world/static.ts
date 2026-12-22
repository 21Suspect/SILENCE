import type * as THREE from 'three';
import { perfOn } from '../../core/perf-flags';

/**
 * For things put down once and never moved again: their matrices are worked out now and three.js leaves them alone. Its
 * updateMatrixWorld re-derives every object's local and world matrix on every frame (the scene moves nothing itself, but its own
 * update forces the whole tree), and some 600 of 1,140 objects were the forest's and undergrowth's batches, the ground's tiles and
 * the props' instanced copies, which never move (seed 7741). Freezes `object` and all under it: nothing may move it, or anything
 * above it, afterwards. A child added later under a frozen parent is placed as usual.
 */
export function freeze(object: THREE.Object3D) {
  if (!perfOn('staticMatrices')) return;
  object.updateWorldMatrix(true, true);
  object.traverse(o => { o.matrixAutoUpdate = false; o.matrixWorldAutoUpdate = false; });
}
