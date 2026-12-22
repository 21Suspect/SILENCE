import * as THREE from 'three';
import { freeze } from '../world/static';

/**
 * Scattered props drawn only where something can see them. One instanced mesh per primitive and mesh level held every copy within
 * its draw distance, with bounds that spanned the island, so every copy was drawn for every camera: by the start 327 of their 500
 * thousand triangles lay outside the view, and all 438 thousand of them in the sun's shadow pass lay outside its box. Here each
 * primitive and level has a list for the eye and one for the lights, filled just before each is drawn (the scene's hook for
 * cameras, the shadow map's for lights, as the forest's batches are), and a list of every copy at the coarsest level for the
 * island-wide shadow map (far-shadow.ts), which draws from a scene of its own.
 */
export type ScatterPart = {
  /** The geometry at each mesh level, whole first; all over the same vertex buffers (pois.ts levels). */
  geometries: readonly THREE.BufferGeometry[];
  material: THREE.Material | THREE.Material[];
  /** The primitive's place in its model. */
  rel: THREE.Matrix4;
  depth?: THREE.Material;
};

/** A copy that left every view stays listed for this many renders, so turning back and forth, or the water's mirrored view between
 *  two views, does not rewrite the lists (vegetation-batches.ts KEEP_CALLS). */
const KEEP = 40;

type Copy = { matrix: THREE.Matrix4; box: THREE.Box3; level: number; cast: number; seen: number; drawn: boolean; casting: boolean };
type Lists = { view: THREE.InstancedMesh[]; shadow: THREE.InstancedMesh[] };

export type ScatterModel = {
  /** The camera's meshes, every level, for the GPU warm-up (they are made empty). */
  readonly views: THREE.InstancedMesh[];
  /** The copies listed for the eye and for the island-wide shadow. */
  readonly listed: number;
  /** A new set of copies: `begin`, `add` each within its draw distance, `end`. `cast` is the level its shadows take. */
  begin(): void;
  add(matrix: THREE.Matrix4, level: number, cast?: number): void;
  end(): void;
  dispose(): void;
};

export function createScatterBatches(scene: THREE.Scene, farShadow?: { addCasterRoot(root: THREE.Object3D): void; removeCasterRoot(root: THREE.Object3D): void; invalidate(): void }) {
  const group = new THREE.Group(); group.name = 'Scattered props'; scene.add(group);
  freeze(group);
  // Not in the scene: the island's shadow map takes it into its own for its pass.
  const far = new THREE.Group(); far.name = 'Scattered props (island shadow)';
  farShadow?.addCasterRoot(far);
  const models = new Set<ReturnType<typeof createModel>>();
  const frustum = new THREE.Frustum(), projection = new THREE.Matrix4(), lightFrustums: THREE.Frustum[] = [], sphere = new THREE.Box3();
  const matrix = new THREE.Matrix4();
  let renders = 0;

  function createModel(name: string, parts: readonly ScatterPart[], capacity: number) {
    const local = new THREE.Box3(), piece = new THREE.Box3();
    for (const part of parts) {
      const g = part.geometries[0];
      if (!g.boundingBox) g.computeBoundingBox();
      local.union(piece.copy(g.boundingBox!).applyMatrix4(part.rel));
    }
    const copies: Copy[] = [];
    let count = 0, viewStale = true, shadowStale = true;
    const levels = parts[0]?.geometries.length ?? 0;
    const instanced = (geometry: THREE.BufferGeometry, part: ScatterPart, label: string) => {
      const mesh = new THREE.InstancedMesh(geometry, part.material, capacity);
      mesh.name = label; mesh.count = 0; mesh.visible = false; mesh.receiveShadow = true;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.boundingSphere = new THREE.Sphere();
      freeze(mesh);
      return mesh;
    };
    const lists: Lists[] = parts.map(part => {
      const view = part.geometries.map((geometry, level) => {
        const mesh = instanced(geometry, part, level ? `Scatter ${name} (level ${level})` : `Scatter ${name}`);
        group.add(mesh); return mesh;
      });
      const shadow = part.geometries.map((geometry, level) => {
        const mesh = instanced(geometry, part, `${view[level].name} shadow`);
        mesh.castShadow = true; mesh.customDepthMaterial = part.depth; group.add(mesh); return mesh;
      });
      return { view, shadow };
    });
    // The island-wide map is .83 m a texel: the coarsest level is the whole copy to it.
    const island = parts.map(part => {
      const mesh = instanced(part.geometries[part.geometries.length - 1], part, `Scatter ${name} (island shadow)`);
      mesh.frustumCulled = false; far.add(mesh); return mesh;
    });

    /** Copies the chosen copies into each part's mesh of each level, its bounds theirs. */
    function fill(which: 'view' | 'shadow', chosen: (copy: Copy) => boolean) {
      for (let level = 0; level < levels; level++) {
        let n = 0;
        sphere.makeEmpty();
        for (let c = 0; c < count; c++) {
          const copy = copies[c];
          if ((which === 'view' ? copy.level : copy.cast) !== level || !chosen(copy)) continue;
          for (let p = 0; p < parts.length; p++) lists[p][which][level].setMatrixAt(n, matrix.multiplyMatrices(copy.matrix, parts[p].rel));
          sphere.union(copy.box); n++;
        }
        for (const list of lists) {
          const mesh = list[which][level];
          mesh.count = n; mesh.visible = n > 0;
          if (!n) continue;
          sphere.getBoundingSphere(mesh.boundingSphere!);
          mesh.instanceMatrix.clearUpdateRanges(); mesh.instanceMatrix.addUpdateRange(0, n * 16); mesh.instanceMatrix.needsUpdate = true;
        }
      }
    }
    const drawn = (copy: Copy) => copy.drawn, casting = (copy: Copy) => copy.casting;
    /** The lights' meshes that hold anything: only these are shown and hidden round each render (most models hold nothing). */
    const lit: THREE.InstancedMesh[] = [];

    const meshes = [...lists.flatMap(l => [...l.view, ...l.shadow]), ...island];
    const model = {
      views: lists.flatMap(l => l.view),
      get listed() { return count; },
      begin() { count = 0; },
      add(at: THREE.Matrix4, level: number, cast = level) {
        if (count >= capacity) return;
        const copy = copies[count] ??= { matrix: new THREE.Matrix4(), box: new THREE.Box3(), level: 0, cast: 0, seen: -Infinity, drawn: false, casting: false };
        // The list is rebuilt in the model's order, so a copy may take another's slot: it starts unseen, and the next prepare says.
        copy.matrix.copy(at); copy.box.copy(local).applyMatrix4(at); copy.level = level; copy.cast = cast; copy.seen = -Infinity; copy.drawn = copy.casting = false;
        count++;
      },
      end() {
        viewStale = shadowStale = true;
        parts.forEach((part, p) => {
          const mesh = island[p];
          for (let c = 0; c < count; c++) mesh.setMatrixAt(c, matrix.multiplyMatrices(copies[c].matrix, part.rel));
          mesh.count = count; mesh.visible = count > 0;
          if (count) { mesh.instanceMatrix.clearUpdateRanges(); mesh.instanceMatrix.addUpdateRange(0, count * 16); mesh.instanceMatrix.needsUpdate = true; }
        });
      },
      /** Before a render by a camera whose frustum this is. */
      view(seen: THREE.Frustum) {
        for (let c = 0; c < count; c++) {
          const copy = copies[c];
          if (seen.intersectsBox(copy.box)) copy.seen = renders;
          const now = renders - copy.seen <= KEEP;
          if (now !== copy.drawn) { copy.drawn = now; viewStale = true; }
        }
        if (viewStale) { fill('view', drawn); viewStale = false; }
        // The lights' lists are drawn into shadow maps only.
        for (const mesh of lit) mesh.visible = false;
      },
      /** Before shadow maps are drawn with these light frustums (`all`: a point light draws, whose six views are not worked out). */
      shadow(lights: readonly THREE.Frustum[], all: boolean) {
        for (let c = 0; c < count; c++) {
          const copy = copies[c];
          let now = all;
          if (!now) for (const light of lights) if (light.intersectsBox(copy.box)) { now = true; break; }
          if (now !== copy.casting) { copy.casting = now; shadowStale = true; }
        }
        if (shadowStale) {
          fill('shadow', casting); shadowStale = false; lit.length = 0;
          for (const list of lists) for (const mesh of list.shadow) if (mesh.count) lit.push(mesh);
        }
        this.restore();
      },
      /** Outside rendering the lights' lists are shown: the sun's map is dealt out over frames by the casters it finds (shadows.ts). */
      restore() { for (const mesh of lit) mesh.visible = true; },
      dispose() {
        for (const mesh of meshes) { mesh.removeFromParent(); mesh.dispose(); }
        models.delete(model);
      },
    };
    models.add(model);
    return model;
  }

  // The lists are made for each camera and each set of lights just before three.js culls and draws with them.
  const renderStart = scene.onBeforeRender, renderEnd = scene.onAfterRender;
  type ShadowRender = (lights: THREE.Light[], scene: THREE.Scene, camera: THREE.Camera) => void;
  let shadowMap: (THREE.WebGLShadowMap & { render: ShadowRender }) | undefined, shadowRender: ShadowRender | undefined, watching: ShadowRender | undefined;
  function watchShadows(renderer: THREE.WebGLRenderer) {
    // three.js makes a new shadow map renderer after a lost context.
    if (shadowMap === renderer.shadowMap) return;
    const map = shadowMap = renderer.shadowMap as THREE.WebGLShadowMap & { render: ShadowRender }, render = shadowRender = map.render;
    map.render = watching = function (lights, s, camera) {
      if (s === scene && map.enabled && (map.autoUpdate || map.needsUpdate) && lights.length) prepareShadow(lights);
      render.call(map, lights, s, camera);
    };
  }
  function prepareShadow(lights: THREE.Light[]) {
    let n = 0, all = false;
    for (const light of lights) {
      const shadow = light.shadow as THREE.LightShadow | undefined;
      if (!shadow || (!shadow.autoUpdate && !shadow.needsUpdate)) continue;
      if ((light as THREE.PointLight).isPointLight) { all = true; continue; }
      // The very frustum three.js is about to draw this shadow with.
      shadow.updateMatrices(light);
      (lightFrustums[n] ??= new THREE.Frustum()).copy(shadow.getFrustum()); n++;
    }
    // No shadow is drawn this time (the sun's map is drawn now and then): keep the lists, they are only drawn into one.
    if (!n && !all) return;
    lightFrustums.length = n;
    for (const model of models) model.shadow(lightFrustums, all);
  }
  const before: THREE.Scene['onBeforeRender'] = function (this: THREE.Scene, ...args) {
    renderStart.apply(this, args);
    const [renderer, , camera] = args;
    watchShadows(renderer);
    // A camera that does not draw them (the water's far mirrored pass) leaves the lists to the next one.
    if (!group.visible || !camera.layers.test(group.layers)) return;
    renders++;
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const model of models) model.view(frustum);
  };
  const after: THREE.Scene['onAfterRender'] = function (this: THREE.Scene, ...args) {
    renderEnd.apply(this, args);
    for (const model of models) model.restore();
  };
  scene.onBeforeRender = before; scene.onAfterRender = after;

  return {
    group,
    model: createModel,
    dispose() {
      // Unhooked only if nothing has wrapped these since; a wrapper left in place finds no models.
      if (scene.onBeforeRender === before) scene.onBeforeRender = renderStart;
      if (scene.onAfterRender === after) scene.onAfterRender = renderEnd;
      if (shadowMap && shadowMap.render === watching) shadowMap.render = shadowRender!;
      for (const model of [...models]) model.dispose();
      farShadow?.removeCasterRoot(far);
      group.removeFromParent();
    },
  };
}
