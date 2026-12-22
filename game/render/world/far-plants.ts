import { startWorldWorker } from './start-world-worker';
import * as THREE from 'three';
import type { FarShadow } from './far-shadow';
import { createImpostorAtlas, impostorMaterial, buildImpostors, orderImpostor, mapsLoaded, type ImpostorInstance } from './impostors';
import { FAR, FLORA, type Flora } from '../../sim/world/ecology';
import { forestScale } from './tree-range';

/**
 * The undergrowth past where it is streamed (undergrowth.ts: 30 to 48 m by plant): the very
 * same plants, grown by the same ecology and made by the same rules (far-plants-worker.ts), each the impostor of its own model
 * (impostors.ts). Each kind takes over across the band where its streamed plants dissolve out (the last 7 m of its range) and
 * dissolves in turn once a few pixels tall. The island's 190,000 plants are grown in a worker nearest first and come in as they
 * are grown, a few chunks a frame.
 */
/** `as`: drawn with another plant's models (marram is sedge bleached). */
type PlantKind = { flora: Flora; range: number; models: { geometry: THREE.BufferGeometry; material: THREE.Material }[]; as?: Flora };
export type PlantSource = { plants?: PlantKind[] };
const CHUNK = 96;
/** Floats per plant as the worker posts them (far-plants-worker.ts): x, y, z, yaw, size, stretch, flora, variant, tint r, g, b. */
const PLANT_STRIDE = 11;

export function createFarPlants(scene: THREE.Scene, renderer: THREE.WebGLRenderer, source: PlantSource, eye: THREE.Vector3, farShadow?: FarShadow) {
  let atlas: ReturnType<typeof createImpostorAtlas> | undefined, material: THREE.Material | undefined, worker: Worker | undefined, disposed = false;
  const kinds = new Map<number, { row: number; count: number; range: number; name: Flora; widen: number; fade?: readonly [number, number, number, number] }>(), pending: Float32Array[] = [];
  const chunks = new Map<string, { items: ImpostorInstance[]; built?: { meshes: THREE.Mesh[]; dispose(): void }; dirty: boolean; x: number; z: number; reach: number }>();
  const eyeUniform = { value: eye }, since = performance.now();

  function prepare() {
    const plants = source.plants;
    if (!plants || atlas) return !!atlas;
    const maps = plants.flatMap(k => k.models.map(m => m.material as THREE.MeshStandardMaterial)).flatMap(m => [m.map, m.alphaMap]).filter((t): t is THREE.Texture => !!t);
    if (!mapsLoaded(maps, since)) return false;
    const models: { parts: { geometry: THREE.BufferGeometry; material: THREE.Material; foliage: boolean }[] }[] = [];
    for (const k of plants) {
      const shared = k.as && kinds.get(FLORA.indexOf(k.as));
      kinds.set(FLORA.indexOf(k.flora), { row: shared ? shared.row : models.length, count: shared ? shared.count : k.models.length, range: k.range, name: k.flora, widen: FAR[k.flora]?.widen ?? 1 });
      for (const m of k.models) models.push({ parts: [{ geometry: m.geometry, material: m.material, foliage: true }] });
    }
    atlas = createImpostorAtlas(renderer, models, { frame: 128, clear: [.05, .07, .03] });
    atlas.bake();
    // Lit as the far level of the streamed plants is: hardly any light through the leaf, and of the sky's light the share their
    // own occlusion leaves (floor.glb's vertex colour averages .7 to .86), which is never painted into their colour.
    material = impostorMaterial(atlas, scene, eyeUniform, { fadeIn: [0, 1], instanceFade: true, sky: .78, reach: forestScale.plants }, farShadow, 'plants');
    return true;
  }
  function take(data: Float32Array) {
    for (let o = 0; o < data.length; o += PLANT_STRIDE) {
      const kind = kinds.get(data[o + 6]);
      if (!kind) continue;
      const out = FAR[kind.name]?.out ?? [120, 160], size = data[o + 4];
      kind.fade ??= [kind.range - 7, kind.range, out[0], out[1]];
      const x = data[o], z = data[o + 2], key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
      let chunk = chunks.get(key);
      if (!chunk) chunks.set(key, chunk = { items: [], dirty: true, x: (Math.floor(x / CHUNK) + .5) * CHUNK, z: (Math.floor(z / CHUNK) + .5) * CHUNK, reach: 0 });
      chunk.reach = Math.max(chunk.reach, out[1]);
      chunk.items.push({ x, y: data[o + 1], z, yaw: data[o + 3], height: size * data[o + 5], width: size * kind.widen, model: kind.row + (data[o + 7] % kind.count),
        tint: [data[o + 8], data[o + 9], data[o + 10]], fade: kind.fade });
      chunk.dirty = true;
    }
  }
  return {
    /** Starts growing the island's plants (the distant terrain's height grid), nearest the player first. */
    start(grid: { heights: Float32Array; n: number; step: number; x0: number }, at: THREE.Vector3) {
      if (worker || disposed) return;
      try {
        worker = startWorldWorker('plants');
        worker.onmessage = (event: MessageEvent<{ data: Float32Array; done: boolean }>) => { pending.push(event.data.data); if (event.data.done) { worker?.terminate(); worker = undefined; } };
        const heights = grid.heights.slice();
        worker.postMessage({ heights, n: grid.n, step: grid.step, x0: grid.x0, cx: at.x, cz: at.z }, [heights.buffer]);
      } catch { worker = undefined; }
    },
    /** Takes what has been grown and rebuilds at most two chunks a frame, so a batch never stalls one. */
    update() {
      if (!prepare()) return;
      while (pending.length) take(pending.shift()!);
      let rebuilt = 0;
      // A chunk is drawn only while some of its plants can be in view: past every kind's fade-out it costs nothing.
      // And nearest chunk first, among the far trees and the far rocks (impostors.ts orderImpostor has why).
      for (const chunk of chunks.values()) if (chunk.built) { const d = Math.hypot(chunk.x - eye.x, chunk.z - eye.z), shown = d < chunk.reach + CHUNK * .71; for (const m of chunk.built.meshes) { m.visible = shown; orderImpostor(m, d); } }
      for (const chunk of chunks.values()) {
        if (!chunk.dirty) continue;
        chunk.built?.dispose();
        chunk.built = buildImpostors(scene, chunk.items, undefined, material!, 'Distant undergrowth', { chunk: 1e6, tall: 2 });
        chunk.dirty = false;
        if (++rebuilt >= 2) break;
      }
    },
    dispose() { disposed = true; worker?.terminate(); for (const c of chunks.values()) c.built?.dispose(); material?.dispose(); atlas?.dispose(); },
  };
}
