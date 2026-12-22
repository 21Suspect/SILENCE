import * as THREE from 'three';
import { perfOn } from '../../core/perf-flags';

/**
 * three.js draws a see-through, double-sided material in two passes (its back faces, then its front faces) by switching the
 * material's side and setting needsUpdate each time, so each pane of window glass had its program looked up again and its
 * uniform list rebuilt twice a frame. Two materials that stay one-sided, on two groups over the whole index list, are the same
 * two passes in the same order with the same shaders, and nothing changes between frames. Any geometry drawn in this mesh's
 * place (a mesh level of detail) needs the same groups.
 */
export function splitSeeThrough(root: THREE.Object3D) {
  if (!perfOn('splitGlass')) return;
  root.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const front = mesh.material;
    let pair = pairs.get(front);
    if (!pair) {
      if (!front.transparent || front.side !== THREE.DoubleSide || front.forceSinglePass) return;
      const back = front.clone();
      // clone() leaves a patched material's shader hooks behind.
      for (const hook of ['onBeforeCompile', 'customProgramCacheKey'] as const) if (Object.prototype.hasOwnProperty.call(front, hook)) Object.assign(back, { [hook]: front[hook] });
      back.side = THREE.BackSide; front.side = THREE.FrontSide;
      pairs.set(front, pair = [back, front]);
    }
    // Panes may share a material or a geometry: each mesh gets the pair, each geometry the two groups once.
    mesh.material = pair;
    if (!grouped.has(mesh.geometry)) { grouped.add(mesh.geometry); mesh.geometry.addGroup(0, Infinity, 0); mesh.geometry.addGroup(0, Infinity, 1); }
  });
}
const pairs = new WeakMap<THREE.Material, THREE.Material[]>(), grouped = new WeakSet<THREE.BufferGeometry>();
