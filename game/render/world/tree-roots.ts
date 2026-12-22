/**
 * The roots round the player (root-system.ts grows them, root-mesh.ts makes them), a square of the ground at a time. They are small
 * things in deep undergrowth, seen from a few steps away: beyond ROOT_FADE_NEAR they sink into the ground with the soil they lift, and
 * nothing further out is made at all (within the seats' 46 m they were 900,000 points, within these 27 m a tenth of that).
 */
import * as THREE from 'three';
import { TERRAIN_CHUNK, vegetationExclusion } from '../../sim/world/world';
import { smooth } from '../../sim/world/world-noise';
import { createSlice, runSlice, type Slice } from '../../core/time-slice';
import { perfOn } from '../../core/perf-flags';
import { blankSample, createCollarMesh, stemRadius, tileSampler, treeCollar, type SeatSource } from './ground-seat';
import { growRoots } from './root-system';
import { addRoots, createRootWood, type RootWood } from './root-mesh';
import { treeYaw } from './tree-pose';

/** Half a terrain tile. */
const SQUARE = TERRAIN_CHUNK / 2, BUILD = 27, DROP = 34;
type Tree = Parameters<SeatSource['tree']>[0];
export type TreeRootsOptions = {
  scene: THREE.Scene;
  cell: (cx: number, cz: number) => { trees: readonly Tree[] };
  /** The built terrain tile's mesh data, and the ground material that draws the soil over roots. */
  tile: (tx: number, tz: number) => { geometry: THREE.BufferGeometry; roots: THREE.Material } | undefined;
  source: () => SeatSource | undefined;
};
type Square = { x: number; z: number; geometry: THREE.BufferGeometry; soil?: THREE.Mesh; wood: THREE.Mesh[] };
const scratch = blankSample();

export function createTreeRoots({ scene, cell, tile, source }: TreeRootsOptions) {
  const group = new THREE.Group(); group.name = 'Tree roots'; group.matrixAutoUpdate = false; scene.add(group);
  const squares = new Map<string, Square>(), sample = tileSampler((tx, tz) => tile(tx, tz)?.geometry);
  const calm = createSlice(1), urgent = createSlice(5);
  let job: Generator<void, void, void> | undefined, slice = calm, pending = 0, soilPoints = 0, woodPoints = 0, grow = growRoots, lay = addRoots;
  const tileOf = (x: number, z: number) => tile(Math.floor(x / 2), Math.floor(z / 2));
  const gapTo = (x: number, z: number, p: { x: number; z: number }) => Math.hypot(Math.max(0, x * SQUARE - p.x, p.x - (x + 1) * SQUARE), Math.max(0, z * SQUARE - p.z, p.z - (z + 1) * SQUARE));
  const drop = (key: string) => {
    const s = squares.get(key);
    if (s?.soil) { group.remove(s.soil); soilPoints -= s.soil.geometry.attributes.position.count; s.soil.geometry.dispose(); }
    for (const mesh of s?.wood ?? []) { group.remove(mesh); woodPoints -= mesh.geometry.attributes.position.count; mesh.geometry.dispose(); }
    squares.delete(key);
  };
  const place = (geometry: THREE.BufferGeometry, material: THREE.Material, name: string, order: number) => {
    const mesh = new THREE.Mesh(geometry, material);
    // No shadow of its own: a few centimetres of wood and soil, which the ambient light seats.
    mesh.name = name; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.renderOrder = order;
    group.add(mesh);
    return mesh;
  };
  function* build(x: number, z: number, src: SeatSource, slice: Slice): Generator<void, void, void> {
    const here = tileOf(x, z), all = cell(Math.floor(x / 2), Math.floor(z / 2)).trees;
    if (!here) return;
    const soil = createCollarMesh(), wood = new Map<THREE.Material, RootWood>(), closed = new Map<number, boolean>();
    const stems = all.map(tree => ({ x: tree.x, z: tree.z, r: stemRadius(src.tree(tree)) }));
    /** Roads, water, floors: asked for once a square metre, it is a dear question. A trodden path is none of them. */
    const blocked = (px: number, pz: number) => {
      const i = Math.floor(px), j = Math.floor(pz), k = (i + 4096) * 8192 + j + 4096;
      let shut = closed.get(k);
      if (shut === undefined) closed.set(k, shut = vegetationExclusion(i + .5, j + .5) > .8 && !(sample(i + .5, j + .5, scratch) && scratch.biome[0] > .35));
      return shut;
    };
    for (const [nth, tree] of all.entries()) {
      if (Math.floor(tree.x / SQUARE) !== x || Math.floor(tree.z / SQUARE) !== z) continue;
      // Any ground not built yet: the square is tried again later.
      if (!sample(tree.x, tree.z, scratch)) return;
      const model = src.tree(tree), yaw = treeYaw(tree), { species, material, tint } = src.roots(tree);
      const collar = treeCollar({ x: tree.x, z: tree.z, yaw, seed: tree.seed, girth: model.girth, height: model.height, foot: model.foot, giant: tree.old }, -scratch.nx / scratch.ny, -scratch.nz / scratch.ny);
      let bare = false;
      const system = grow({ x: tree.x, z: tree.z, seed: tree.seed, species, stem: stems[nth].r, starts: model.foot.arms.map(a => ({ angle: a.angle - yaw, half: a.width * model.girth * .5, bark: model.foot.radius(a.angle, .2 / model.height) * model.girth })) }, {
        ground: (px, pz) => { if (sample(px, pz, scratch)) return scratch.y; bare = true; return 0; },
        worn: (px, pz) => sample(px, pz, scratch) ? smooth(scratch.biome[0], .25, .8) : 0,
        blocked, others: stems.filter((stem, i) => i !== nth && Math.hypot(stem.x - tree.x, stem.z - tree.z) < 7),
      });
      if (slice.over()) yield;
      let into = wood.get(material);
      if (!into) wood.set(material, into = createRootWood());
      if (bare || !lay(system, collar.round, sample, soil, into, tint, { x: tree.x, y: tree.y, z: tree.z, yaw, girth: model.girth, height: model.height, foot: model.foot, skin: model.skin })) return;
      if (slice.over()) yield;
    }
    const key = `${x},${z}`, square: Square = { x, z, geometry: here.geometry, wood: [] };
    drop(key);
    // Before the seats and the terrain under them (ground-seat.ts, terrain.ts): what lies below is depth-rejected.
    if (soil.vertices) { square.soil = place(soil.geometry(), here.roots, 'Soil over the roots of a square', .42); soilPoints += soil.vertices; }
    for (const [material, part] of wood) if (part.vertices) { square.wood.push(place(part.geometry(), material, 'Root wood of a square', .4)); woodPoints += part.vertices; }
    squares.set(key, square);
  }
  // Dev: `await import('/game/render/world/root-system.ts?t=1')` after an edit, then __ROOTS__(its growRoots, addRoots) grows every root in view anew.
  if (import.meta.env?.DEV && typeof window !== 'undefined') (window as unknown as { __ROOTS__: unknown }).__ROOTS__ = (g?: typeof growRoots, a?: typeof addRoots) => { grow = g ?? grow; lay = a ?? lay; job = undefined; for (const key of [...squares.keys()]) drop(key); };
  return {
    get pending() { return pending; },
    get stats() { return { squares: squares.size, soilPoints, woodPoints, pending }; },
    update(player: { x: number; z: number }) {
      const src = source(), on = perfOn('treeRoots') && perfOn('groundSeats');
      group.visible = on;
      if (!on || !src) { pending = 0; return; }
      for (const [key, s] of squares) {
        const here = tileOf(s.x, s.z);
        // (A tile built anew stands on other heights.)
        if (!here || gapTo(s.x, s.z, player) > DROP) drop(key);
        else if (s.soil) s.soil.material = here.roots;
      }
      let next: [number, number] | undefined, best = Infinity;
      pending = job ? 1 : 0;
      for (let z = Math.floor((player.z - BUILD) / SQUARE); z <= Math.floor((player.z + BUILD) / SQUARE); z++) for (let x = Math.floor((player.x - BUILD) / SQUARE); x <= Math.floor((player.x + BUILD) / SQUARE); x++) {
        const gap = gapTo(x, z, player), here = tileOf(x, z);
        if (gap > BUILD || !here || squares.get(`${x},${z}`)?.geometry === here.geometry) continue;
        pending++;
        if (gap < best) { best = gap; next = [x, z]; }
      }
      if (!job && next) { slice = best < 12 ? urgent : calm; job = build(next[0], next[1], src, slice); }
      if (job && runSlice(job, slice)) job = undefined;
    },
    dispose() {
      job = undefined;
      for (const key of [...squares.keys()]) drop(key);
      scene.remove(group);
    },
  };
}
