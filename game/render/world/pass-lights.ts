import type * as THREE from 'three';
import { perfOn } from '../../core/perf-flags';

/** The camera layers each render of the scene draws: the opaque pass (0 and the far horizon's 2), the water pass (1), and the
 * water's mirror image, far (3) then near (0). Every light has to be seen by all of them. three.js keeps one light state for a
 * scene at each nesting depth and gives it a new version when the set of lights differs from the last render's, and every lit
 * material then has its program looked up again on its next draw: with no light on layer 1, the water pass emptied the set each
 * frame and all 161 lit materials in view went through getParameters and getProgramCacheKey again (1.3 ms of CPU a frame,
 * seed 7741, noon). What the water pass draws has its own shaders and reads no light, so nothing looks different. */
export const PASS_LAYERS = [0, 1, 3] as const;

export function litInEveryPass(light: THREE.Light) {
  // The reflection needs layer 3 whatever the switch says: without it the mirrored land has no sun.
  light.layers.enable(3);
  if (perfOn('steadyLightState')) light.layers.enable(1);
}
