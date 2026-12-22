import type * as THREE from 'three';
import { perfOn } from '../../core/perf-flags';

/**
 * A depth pass draws many kinds of mesh with one material: WebGLShadowMap uses one depth material for every caster that needs no
 * alpha test (and the props' casters share their custom one, pois.ts), and the far shadow draws with a scene-wide override
 * material (far-shadow.ts). three.js keys a program on instancing and skinning, so a pass going from a boulder's instanced mesh to a
 * plain one had the program looked up again on every switch (3.5 lookups a frame walking with the torch at night, seed 7741, and on
 * every redraw of the sun's maps). Each kind of mesh gets its own twin of the material, with the same shaders, so each material keeps
 * the program it was given.
 */
export function steadyDepthPrograms(renderer: THREE.WebGLRenderer) {
  const twins = new WeakMap<THREE.Material, (THREE.Material | undefined)[]>();
  const draw = renderer.renderBufferDirect;
  renderer.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
    // The shadow pass draws with no scene; an override material is the same case in a render of its own.
    const shared = scene ? material === (scene as THREE.Scene).overrideMaterial : (material as THREE.MeshDepthMaterial).isMeshDepthMaterial;
    if (shared && perfOn('depthTwins')) {
      const kind = meshKind(object, geometry);
      if (kind) material = twin(material, kind);
    }
    draw.call(renderer, camera, scene, geometry, material, object, group);
  };
  function twin(source: THREE.Material, kind: number) {
    let list = twins.get(source);
    if (!list) {
      const made: (THREE.Material | undefined)[] = list = [];
      twins.set(source, made);
      const gone = () => { for (const m of made) m?.dispose(); made.length = 0; source.removeEventListener('dispose', gone); twins.delete(source); };
      source.addEventListener('dispose', gone);
    }
    let copy = list[kind];
    if (!copy) {
      copy = list[kind] = source.clone();
      // clone() leaves a patched material's shader hooks behind.
      for (const hook of ['onBeforeCompile', 'customProgramCacheKey'] as const) if (Object.prototype.hasOwnProperty.call(source, hook)) Object.assign(copy, { [hook]: source[hook] });
    }
    // What WebGLShadowMap.getDepthMaterial sets on the material it hands over, for this caster and this draw.
    copy.visible = source.visible; copy.side = source.side; copy.alphaTest = source.alphaTest;
    const from = source as THREE.MeshDepthMaterial, to = copy as THREE.MeshDepthMaterial;
    to.wireframe = from.wireframe; to.alphaMap = from.alphaMap; to.map = from.map;
    to.clipShadows = from.clipShadows; to.clippingPlanes = from.clippingPlanes; to.clipIntersection = from.clipIntersection;
    if (from.isMeshDepthMaterial) { to.displacementMap = from.displacementMap; to.displacementScale = from.displacementScale; to.displacementBias = from.displacementBias; }
    return copy;
  }
}

/** Which of three.js's program variants a mesh needs: 0 for a plain one, else bits for instanced, instance colours, skinned and morphed. */
export function meshKind(object: THREE.Object3D, geometry: THREE.BufferGeometry) {
  const mesh = object as THREE.InstancedMesh & THREE.SkinnedMesh;
  return (mesh.isInstancedMesh ? 1 + (mesh.instanceColor ? 2 : 0) : 0) + (mesh.isSkinnedMesh ? 4 : 0) + (geometry.morphAttributes.position ? 8 : 0);
}
