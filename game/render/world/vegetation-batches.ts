import * as THREE from 'three';

export type VegetationBatchDefinition = {
  id: string;
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  capacity: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  customDepthMaterial?: THREE.Material;
  customDistanceMaterial?: THREE.Material;
  layer?: number;
  name?: string;
  radius?: number;
  spatial?: boolean;
  sectorSize?: number;
  /** Drawn only into shadow maps (the crowns' stand-in casters, forest.ts): merged batches keep it out of every other pass. */
  shadowOnly?: boolean;
};

export type VegetationBatchHandle = { mesh: THREE.InstancedMesh; index: number };

type Sector = {
  definition: VegetationBatchDefinition;
  mesh: THREE.InstancedMesh;
  sourceGeometry: THREE.BufferGeometry;
  count: number;
  bounds: THREE.Box3;
  lastUsed: number;
  /** Merged batches: the sector is a CPU store copied into its definition's one drawn mesh (see `Merged`), never drawn itself. */
  staged: boolean;
  /** The last render call (`stamp`) whose camera could see it, and whether it is in the drawn mesh now. */
  seen: number;
  drawn: boolean;
  distance: number;
};

type BatchState = { count: number; sx: number; sz: number; sector?: Sector };

/** One definition's drawn meshes in a merged batcher (one per ring of RINGS, one for a shadow-only definition), and the sectors whose
 *  instances they hold. */
type Merged = { meshes: THREE.InstancedMesh[]; rings: readonly number[]; sectors: Sector[]; dirty: boolean };

/**
 * A merged definition is drawn as two meshes, its sectors within 40 m of the eye and the rest, each nearest first. three.js sorts the
 * draws of one material by distance, so every model's near trees go before any model's far ones, close to the front-to-back order of
 * the sector meshes; as one mesh a model's far crowns were often drawn before another model's near ones and then shaded over. GPU-bound
 * (2560 x 1920, forest station, five rounds interleaved): sector meshes 11.18 ms a frame, one mesh a definition 11.42, two 11.30, for
 * 14 draws more than one.
 */
const RINGS: readonly number[] = [40, Infinity];

/** A sector that has left every frustum stays in the drawn mesh for this many render calls (a second or so of frames): turning
 *  back and forth, or the water's mirrored view between two main views, does not rewrite the buffer each time. */
const KEEP_CALLS = 40;
const frustumScratch = new THREE.Frustum(), matrixScratch = new THREE.Matrix4(), boxScratch = new THREE.Box3();
/** Counts renders of any batcher's scene, so a sector last seen while its batcher was the hidden copy is not taken as seen just now. */
let renderStamp = 0;

export type VegetationBatcherOptions = {
  /** Asked at each `begin()`: merge the sectors of each spatial definition into a few drawn meshes (see below). A change takes effect
   *  at the next rebuild. */
  merge?: () => boolean;
};

/** Keep instance transforms in world space for wind and root deformation.
 * Each mesh has its own bounds for the view, shadow and reflection cameras.
 *
 * Merged (`options.merge`): a spatial definition is drawn from two meshes (RINGS) instead of one per sector. The sectors are still
 * filled as before, but as CPU stores; before every render of the scene (`prepare`, from scene.onBeforeRender) the sectors whose
 * bounds that camera can see are copied, nearest first, into the definition's meshes. The same instances reach the GPU as with one
 * mesh per sector (the same sector culling, the instance culling in the shaders after it) for a draw or two per definition: the
 * forest's crowns were 16 models x 2 levels x some 10 sectors, four or five trees a draw. A shadow-only definition is copied for the
 * shadow cameras about to draw (`prepareShadow`, from the shadow map's render) and is out of every other pass, where it cost an empty
 * draw per sector. A spatial definition that casts and is seen (the trunks) is a single sector: its 192 m sectors were seldom culled.
 */
export function createVegetationBatcher(group: THREE.Group, sectorSize = 192, options: VegetationBatcherOptions = {}) {
  const sectors = new Map<string, Sector>();
  const states = new Map<VegetationBatchDefinition, BatchState>();
  const merges = new Map<VegetationBatchDefinition, Merged>();
  const point = new THREE.Vector3();
  let generation = 0, merging = false;

  /** Merged batching: whether a definition's sectors are stores copied into one mesh (true), or a single sector of its own. */
  const staged = (definition: VegetationBatchDefinition) => merging && definition.spatial !== false && (!definition.castShadow || !!definition.shadowOnly);
  const spatial = (definition: VegetationBatchDefinition) => definition.spatial !== false && (!merging || staged(definition));

  /** R180 releases attribute buffers when their geometry is disposed. Share one geometry for ordinary batches and give custom
   * instance attributes their own geometry so evicting a sector cannot invalidate sibling VAOs. */
  const ownGeometry = (source: THREE.BufferGeometry) =>
    Object.values(source.attributes).some(attribute => attribute instanceof THREE.InstancedBufferAttribute) ? source.clone() : source;

  function instanced(definition: VegetationBatchDefinition, size: number) {
    const {geometry: source, material, name, layer} = definition;
    const mesh = new THREE.InstancedMesh(ownGeometry(source), material, size);
    mesh.count = 0;
    mesh.name = name ?? '';
    mesh.castShadow = definition.castShadow ?? false;
    mesh.receiveShadow = definition.receiveShadow ?? true;
    mesh.customDepthMaterial = definition.customDepthMaterial;
    mesh.customDistanceMaterial = definition.customDistanceMaterial;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.boundingSphere = new THREE.Sphere();
    if (layer !== undefined) mesh.layers.set(layer);
    return mesh;
  }

  function createSector(definition: VegetationBatchDefinition): Sector {
    const store = staged(definition);
    const mesh = instanced(definition, spatial(definition) ? Math.ceil(definition.capacity / 2) : definition.capacity);
    if (!store) group.add(mesh);
    const sector: Sector = {definition, mesh, sourceGeometry: definition.geometry, count: 0, bounds: new THREE.Box3(), lastUsed: generation, staged: store, seen: -Infinity, drawn: false, distance: 0};
    if (store) mergedOf(definition).sectors.push(sector);
    return sector;
  }

  function mergedOf(definition: VegetationBatchDefinition) {
    let merged = merges.get(definition);
    if (!merged) {
      const rings = definition.shadowOnly ? [Infinity] : RINGS;
      const meshes = rings.map(() => {
        const mesh = instanced(definition, definition.capacity);
        mesh.visible = false;
        if (definition.shadowOnly) mesh.userData.shadowOnly = true;
        group.add(mesh);
        return mesh;
      });
      merged = {meshes, rings, sectors: [], dirty: true};
      merges.set(definition, merged);
    }
    return merged;
  }

  function allocate(definition: VegetationBatchDefinition, x: number, z: number, radius = definition.radius ?? 1, y = 0, verticalRadius = radius): VegetationBatchHandle | undefined {
    let state = states.get(definition);
    if (!state) { state = {count: 0, sx: 0, sz: 0}; states.set(definition, state); }
    if (state.count >= definition.capacity) return;
    const extent = definition.sectorSize ?? sectorSize, split = spatial(definition);
    const sx = split ? Math.floor(x / extent + .5) : 0;
    const sz = split ? Math.floor(z / extent + .5) : 0;
    let sector = state.sector;
    // A single tree or grass patch contributes many consecutive instances to
    // the same sector. Reuse that lookup until the sector or LOD changes.
    if (!sector || sx !== state.sx || sz !== state.sz || sector.count >= sector.mesh.instanceMatrix.count) {
      const base = `${definition.id}|${sx},${sz}`;
      let key = base;
      sector = sectors.get(key);
      if (sector && sector.count >= sector.mesh.instanceMatrix.count) {
        key = base + '|overflow';
        sector = sectors.get(key);
      }
      if (!sector) {
        sector = createSector(definition);
        sectors.set(key, sector);
      }
      // Both the sector and its overflow are full: drop the instance rather than write past the end of the buffers.
      if (sector.count >= sector.mesh.instanceMatrix.count) return;
      state.sector = sector;
      state.sx = sx;
      state.sz = sz;
    }
    state.count++;
    sector.bounds.expandByPoint(point.set(x - radius, y - verticalRadius, z - radius));
    sector.bounds.expandByPoint(point.set(x + radius, y + verticalRadius, z + radius));
    return {mesh: sector.mesh, index: sector.count++};
  }

  function upload(attribute: THREE.BufferAttribute, count: number) {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, count * attribute.itemSize);
    attribute.needsUpdate = true;
  }

  function release(sector: Sector) {
    const {mesh, sourceGeometry} = sector;
    group.remove(mesh);
    mesh.dispose();
    if (mesh.geometry !== sourceGeometry) mesh.geometry.dispose();
    const merged = merges.get(sector.definition);
    if (merged) { const i = merged.sectors.indexOf(sector); if (i >= 0) merged.sectors.splice(i, 1); merged.dirty = true; }
  }

  function clear() {
    for (const sector of sectors.values()) release(sector);
    sectors.clear();
    for (const [definition, {meshes}] of merges) for (const mesh of meshes) { group.remove(mesh); mesh.dispose(); if (mesh.geometry !== definition.geometry) mesh.geometry.dispose(); }
    merges.clear();
    for (const state of states.values()) state.sector = undefined;
  }

  /** Copies `list` (nearest first) into the definition's drawn meshes, each ring's sectors into its own. */
  function compact(merged: Merged, list: Sector[]) {
    for (const sector of merged.sectors) sector.drawn = false;
    let from = 0;
    merged.meshes.forEach((target, ring) => {
      let to = from;
      while (to < list.length && list[to].distance < merged.rings[ring]) to++;
      fill(target, list.slice(from, to));
      from = to;
    });
    merged.dirty = false;
  }

  /** One drawn mesh holds `list`: matrices, colours and every per-instance attribute, its bounds theirs, shown when it has any. */
  function fill(target: THREE.InstancedMesh, list: Sector[]) {
    const matrices = target.instanceMatrix.array as Float32Array;
    let n = 0;
    boxScratch.makeEmpty();
    for (const sector of list) {
      const source = sector.mesh, count = sector.count;
      sector.drawn = true;
      matrices.set((source.instanceMatrix.array as Float32Array).subarray(0, count * 16), n * 16);
      if (source.instanceColor) {
        target.instanceColor ??= new THREE.InstancedBufferAttribute(new Float32Array(target.instanceMatrix.count * 3), 3).setUsage(THREE.DynamicDrawUsage);
        (target.instanceColor.array as Float32Array).set((source.instanceColor.array as Float32Array).subarray(0, count * 3), n * 3);
      }
      for (const [name, attribute] of Object.entries(source.geometry.attributes)) {
        if (!(attribute instanceof THREE.InstancedBufferAttribute) || attribute === source.instanceMatrix) continue;
        const into = target.geometry.getAttribute(name) as THREE.InstancedBufferAttribute | undefined;
        if (into && into !== attribute) (into.array as Float32Array).set((attribute.array as Float32Array).subarray(0, count * attribute.itemSize), n * attribute.itemSize);
      }
      boxScratch.union(sector.bounds);
      n += count;
    }
    target.count = n;
    if (n) {
      boxScratch.getBoundingSphere(target.boundingSphere!);
      upload(target.instanceMatrix, n);
      if (target.instanceColor) upload(target.instanceColor, n);
      for (const attribute of Object.values(target.geometry.attributes)) if (attribute instanceof THREE.InstancedBufferAttribute) upload(attribute, n);
    }
    target.visible = n > 0;
  }

  /** Whether the group and all its parents are shown (the forest's hidden rebuild copy is not). */
  function shown() {
    for (let o: THREE.Object3D | null = group; o; o = o.parent) if (!o.visible) return false;
    return true;
  }

  const byDistance = (a: Sector, b: Sector) => a.distance - b.distance;
  const eye = new THREE.Vector3();

  return {
    begin() {
      const merge = !!options.merge?.();
      // The switch flipped: every sector and drawn mesh is made again the other way.
      if (merge !== merging) { clear(); merging = merge; }
      generation++;
      for (const state of states.values()) { state.count = 0; state.sector = undefined; }
      for (const sector of sectors.values()) {
        sector.count = 0;
        sector.bounds.makeEmpty();
      }
    },
    allocate,
    place(definition: VegetationBatchDefinition, matrix: THREE.Matrix4, radius = definition.radius ?? 1) {
      const e = matrix.elements;
      const handle = allocate(definition, e[12], e[14], radius, e[13]);
      if (handle) handle.mesh.setMatrixAt(handle.index, matrix);
      return handle;
    },
    count(definition: VegetationBatchDefinition) {
      return states.get(definition)?.count ?? 0;
    },
    end() {
      for (const [key, sector] of sectors) {
        const {mesh, count} = sector;
        mesh.count = count;
        if (!sector.staged) mesh.visible = count > 0;
        if (!count) {
          if (generation - sector.lastUsed > 8) {
            release(sector);
            sectors.delete(key);
          }
          continue;
        }
        sector.lastUsed = generation;
        if (sector.staged) continue;
        sector.bounds.getBoundingSphere(mesh.boundingSphere!);
        upload(mesh.instanceMatrix, count);
        if (mesh.instanceColor) upload(mesh.instanceColor, count);
        for (const attribute of Object.values(mesh.geometry.attributes)) {
          if (attribute instanceof THREE.InstancedBufferAttribute) upload(attribute, count);
        }
      }
      // Every drawn mesh is filled again for the next camera that renders it.
      for (const merged of merges.values()) { merged.dirty = true; for (const sector of merged.sectors) sector.drawn = false; }
    },
    /**
     * Merged batching, before a render of the scene by `camera` (scene.onBeforeRender): each drawn mesh holds the sectors that camera
     * can see, nearest first, and any it saw in the last KEEP_CALLS renders. Shadow-only meshes are hidden from it (`prepareShadow`
     * shows them to the shadow pass; `restore` puts them back). Nothing to do for a batcher whose copy is hidden.
     */
    prepare(camera: THREE.Camera) {
      if (!merging || !merges.size || !shown()) return;
      const stamp = ++renderStamp;
      frustumScratch.setFromProjectionMatrix(matrixScratch.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      eye.setFromMatrixPosition(camera.matrixWorld);
      for (const [definition, merged] of merges) {
        if (definition.shadowOnly) { merged.meshes[0].visible = false; continue; }
        if (!camera.layers.test(merged.meshes[0].layers)) continue;
        let rewrite = merged.dirty;
        for (const sector of merged.sectors) {
          if (!sector.count) continue;
          if (frustumScratch.intersectsBox(sector.bounds)) { sector.seen = stamp; if (!sector.drawn) rewrite = true; }
          else if (sector.drawn && stamp - sector.seen > KEEP_CALLS) rewrite = true;
        }
        if (!rewrite) continue;
        const list: Sector[] = [];
        for (const sector of merged.sectors) if (sector.count && stamp - sector.seen <= KEEP_CALLS) { sector.distance = sector.bounds.distanceToPoint(eye); list.push(sector); }
        compact(merged, list.sort(byDistance));
      }
    },
    /** Merged batching, as the shadow maps are about to be drawn (`lights`: three's shadow casting lights for this render): each
     *  shadow-only mesh holds the sectors those lights' shadow cameras can see, and is shown to the shadow pass. */
    prepareShadow(lights: THREE.Light[]) {
      if (!merging || !shown()) return;
      const frustums: THREE.Frustum[] = [];
      let all = false;
      for (const light of lights) {
        const shadow = light.shadow as THREE.LightShadow | undefined;
        if (!shadow || (!shadow.autoUpdate && !shadow.needsUpdate)) continue;
        // A point light's six views are not worth working out: everything goes (no light here casts so).
        if ((light as THREE.PointLight).isPointLight) { all = true; break; }
        // The very frustum three.js is about to draw this shadow with (it asks the same, a moment later, with nothing changed between).
        shadow.updateMatrices(light);
        frustums.push(shadow.getFrustum().clone());
      }
      for (const [definition, merged] of merges) {
        if (!definition.shadowOnly) continue;
        const list = merged.sectors.filter(sector => sector.count && (all || frustums.some(f => f.intersectsBox(sector.bounds))));
        if (merged.dirty || list.length !== merged.sectors.filter(sector => sector.drawn).length || list.some(sector => !sector.drawn)) compact(merged, list);
        merged.meshes[0].visible = merged.meshes[0].count > 0;
      }
    },
    /** After a render of the scene: shadow-only meshes are visible again outside rendering (the sun's map is dealt out over frames
     *  by the casters it finds visible, shadows.ts). */
    restore() {
      if (!merging) return;
      for (const [definition, merged] of merges) if (definition.shadowOnly) merged.meshes[0].visible = merged.meshes[0].count > 0;
    },
    dispose() {
      clear();
      states.clear();
    },
  };
}
