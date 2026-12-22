import * as THREE from 'three';
import { farShadowGLSL, type FarShadow } from '../world/far-shadow';
import { createMeshSurface } from '../world/surface-support';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { readModel } from '../gpu/model-loader';
import { splitSeeThrough } from '../gpu/see-through';
import { freeze } from '../world/static';
import type { SolidCollider } from '../../sim/world/collision';
import * as layout from '../../sim/world/world-layout';
import type { PoiFootprint, PoiPlacement } from '../../sim/world/world-layout';
import { WORLD_V2 } from '../../sim/world/world-flags';
import worldAssets from '../../data/world-assets.json';
import type { Ladder } from '../../sim/player/ladders';
import type { DoorSpec } from './doors';
import type { GpuWarmup } from '../gpu/gpu-warmup';
import { perfOn } from '../../core/perf-flags';
import { dressProp } from './prop-materials';
import { createScatterBatches, type ScatterModel } from './scatter-batches';
import { mergeParts } from './merge-parts';
import { canStreamAtlas, loadDistantProp, type AtlasStream } from './prop-textures';
import propLods from '../../data/prop-lod.json';

/** Model-local footprint (Y up, metres, Y=0 is the ground), as written by the Blender export. */
export type ModelCollider = ({ kind: 'box'; x: number; z: number; halfX: number; halfZ: number; yaw?: number } |
  { kind: 'capsule'; ax: number; az: number; bx: number; bz: number; radius: number }) & { minY: number; maxY: number; tag?: string };
/** A ladder in model-local metres: the line from `bottom` to `top`, and where to stand after topping out. */
export type ModelLadder = { bottom: readonly [number, number, number]; top: readonly [number, number, number]; exit: readonly [number, number, number]; width?: number };
export type PoiAsset = { url: string; radius: number; colliders?: ModelCollider[]; hooks?: Record<string, readonly [number, number, number]>; ladders?: ModelLadder[];
  /** Hinged door leaves (game/render/props/doors.ts): each names another asset, a GLB of just the leaf. */
  doors?: DoorSpec[];
  /** Rooms (model-local boxes, min and max corners) and the hook of the lamp lighting each: loose things inside take their light. */
  rooms?: { min: number[]; max: number[]; lamp?: string | null }[] };
/** A ladder in world metres, ready for game/sim/player/ladders.ts. `id` is `<placement id>#<index in the asset's ladders>`. */
export type WorldLadder = Ladder & { placement: string };
/** A scatter entry has the same shape as a POI; `scale` is optional and uniform. */
export type Placement = PoiPlacement & { scale?: number };
export type PoiOptions = {
  assets?: Record<string, PoiAsset>; placements?: Placement[]; scatter?: Placement[];
  /** Injected in tests; defaults to GLTFLoader. */
  load?: (url: string) => Promise<{ scene: THREE.Object3D }>;
  /** Seat every placement on the terrain under its whole footprint (see seatPlacement). Defaults to WORLD_V2; off, Y is the terrain at the origin. */
  seat?: boolean;
  /** Metres of draw distance per metre of an asset's radius (PIXEL_RANGE); 0 keeps each placement's own distance (tests). */
  pixelRange?: number;
  /** The island-wide sun shadow (far-shadow.ts), which props take past the sun's own 72 m map. */
  farShadow?: FarShadow;
  /** Radians a screen pixel spans (the view's height over its rows): picks each prop's mesh level of detail. None draws every prop whole. */
  pixelAngle?: () => number;
  /** The mesh levels (tools/assets/prop-lod.mjs); defaults to game/data/prop-lod.json when the GLBs come from the real loader. */
  lods?: Record<string, PropLod>;
};
/** A prop's mesh levels: per level its error in metres and, per primitive in load order, where its index list sits in the file. */
export type PropLod = { url: string; prims: { vertices: number; indices: number }[]; levels: { error: number; triangles: number; prims: { offset: number; count: number; wide: boolean }[] }[] };
/**
 * A level is chosen where its error is under half a pixel at the prop's nearest surface, so the change cannot be seen; it goes
 * back to the finer one only past LOD_BACK of that, so standing at a boundary never flickers between them.
 */
const LOD_PIXELS = .5, LOD_BACK = 1.25;
/** The shadow maps draw a level within this error even where the view draws the whole model: a sun texel is 1.8 cm, and the depth
 *  they store is already pushed 7 mm and the slope back (propDepth) with the sun's own bias on top. Rocks cast with the plain depth
 *  material, whose biases hold about 7 mm, so theirs stay within 3 mm. */
const SHADOW_ERROR = .01, ROCK_SHADOW_ERROR = .003;
/** Draws `mesh` into shadow maps with `index`, fewer triangles over the same vertices, whenever the view's list has more: three.js
 *  reads geometry.index at the draw itself, after onBeforeShadow. */
function castCoarser(mesh: THREE.Mesh, index: THREE.BufferAttribute) {
  let held: THREE.BufferAttribute | null = null;
  mesh.onBeforeShadow = (_renderer, _object, _camera, _shadowCamera, geometry) => {
    const drawn = geometry.index;
    if (drawn && drawn.count > index.count) { held = drawn; geometry.setIndex(index); }
  };
  mesh.onAfterShadow = (_renderer, _object, _camera, _shadowCamera, geometry) => { if (held) { geometry.setIndex(held); held = null; } };
}

const DEFAULT_DRAW = 150, LOAD_MARGIN = 60, HIDE_MARGIN = 12, SCATTER_STEP = 1.5;
/**
 * How far a thing is drawn: its own placement's distance, or out to where it is about a pixel across (330 m per metre of its radius
 * at 1080 lines and the game's 69 degree view), up to the whole island (1200 m). A fixed 150 m, as before, had the cabin, the
 * chapel and the huts appear out of nothing as one walked towards them; now a building is there from anywhere it can be seen.
 * Over the last quarter of that distance it dissolves (PROP_FADE below), so it is gone before it is switched off.
 */
const PIXEL_RANGE = 330, ISLAND_RANGE = 1200;
const PROP_FADE = `
  float propFadeHash(vec2 c){return fract(52.9829189*fract(dot(c,vec2(.06711056,.00583715))));}`;
/** A model's materials dissolve by a screen-space dither between uPropFade.x and .y metres from the eye, by its origin. */
function fadeMaterial(material: THREE.Material, fade: { value: THREE.Vector2 }, farShadow?: FarShadow) {
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.uniforms.uPropFade = fade;
    if (farShadow) Object.assign(shader.uniforms, farShadow.uniforms);
    shader.vertexShader = `uniform vec2 uPropFade;varying float vPropFade;varying vec3 vPropFarWorld;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        vec4 propOrigin=vec4(0.,0.,0.,1.);
        #ifdef USE_INSTANCING
          propOrigin=instanceMatrix*propOrigin;
        #endif
        propOrigin=modelMatrix*propOrigin;
        vPropFade=1.-smoothstep(uPropFade.x,uPropFade.y,distance(propOrigin.xz,cameraPosition.xz));
        vec4 propPoint=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          propPoint=instanceMatrix*propPoint;
        #endif
        vPropFarWorld=(modelMatrix*propPoint).xyz;
      }`);
    shader.fragmentShader = `varying float vPropFade;varying vec3 vPropFarWorld;${PROP_FADE}\n${farShadow ? farShadowGLSL : 'float farShadow(vec3 p,float b){return 1.;}'}\n${shader.fragmentShader}`.replace('#include <clipping_planes_fragment>',
      '#include <clipping_planes_fragment>\n  if(vPropFade<1.&&vPropFade<propFadeHash(floor(gl_FragCoord.xy)))discard;')
      // Past the sun's own 72 m map (shadows.ts) the island-wide one carries the shadows of the trees and the land on a building.
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  {float w=smoothstep(26.,34.,distance(vPropFarWorld.xz,cameraPosition.xz));if(w>0.){float far=mix(1.,farShadow(vPropFarWorld,.6),w);reflectedLight.directDiffuse*=far;reflectedLight.directSpecular*=far;}}');
  };
  material.customProgramCacheKey = () => `${key}-fade${farShadow ? '-far' : ''}`;
  material.needsUpdate = true;
}

/**
 * A model-local (x, z) in world metres: exactly where a THREE.Object3D at (p.x, ·, p.z)
 * with rotation.y = p.yaw and uniform scale would put it. Rotating about +Y by yaw maps
 * local +X to (cos, -sin) and local +Z to (sin, cos), the same axes solidContact uses.
 */
export function placePoint(p: Placement, lx: number, lz: number, out = { x: 0, z: 0 }) {
  const s = p.scale ?? 1, c = Math.cos(p.yaw), n = Math.sin(p.yaw);
  out.x = p.x + s * (lx * c + lz * n); out.z = p.z + s * (lz * c - lx * n);
  return out;
}

const scratch = { x: 0, z: 0 }, origin = new THREE.Vector3();
/**
 * A model-local point in world metres. An upright placement turns about Y only, exactly as before; a seated
 * (tilted) one is moved by its full rotation `q` about the origin (p.x, ground, p.z), so hooks follow the tilt.
 */
function localToWorld(p: Placement, ground: number, q: THREE.Quaternion | undefined, lx: number, ly: number, lz: number, out = new THREE.Vector3()) {
  const s = p.scale ?? 1;
  if (!q) { placePoint(p, lx, lz, scratch); return out.set(scratch.x, ground + ly * s, scratch.z); }
  return out.set(lx * s, ly * s, lz * s).applyQuaternion(q).add(origin.set(p.x, ground, p.z));
}

/** Yaw composes by addition, since both rotate about the same axis in the same sense. `q` is a seated placement's rotation (see seatPlacement). */
export function worldColliders(asset: PoiAsset, p: Placement, ground: number, q?: THREE.Quaternion): SolidCollider[] {
  const s = p.scale ?? 1, a = new THREE.Vector3(), b = new THREE.Vector3(), result: SolidCollider[] = [];
  for (const c of asset.colliders ?? []) {
    const tag = c.tag ? { tag: c.tag } : {};
    if (c.kind === 'box') {
      localToWorld(p, ground, q, c.x, 0, c.z, a);
      result.push({ kind: 'box', x: a.x, z: a.z, halfX: c.halfX * s, halfZ: c.halfZ * s, yaw: p.yaw + (c.yaw ?? 0), minY: a.y + c.minY * s, maxY: a.y + c.maxY * s, ...tag });
    } else {
      localToWorld(p, ground, q, c.ax, 0, c.az, a); localToWorld(p, ground, q, c.bx, 0, c.bz, b);
      const y = (a.y + b.y) / 2;
      result.push({ kind: 'capsule', ax: a.x, az: a.z, bx: b.x, bz: b.z, radius: c.radius * s, minY: y + c.minY * s, maxY: y + c.maxY * s, ...tag });
    }
  }
  return result.filter(c => Object.values(c).every(v => typeof v !== 'number' || Number.isFinite(v)));
}

export function worldHook(asset: PoiAsset, p: Placement, ground: number, name: string, q?: THREE.Quaternion): THREE.Vector3 | undefined {
  const h = asset.hooks?.[name];
  if (!h || h.length < 3 || !h.every(Number.isFinite)) return undefined;
  return localToWorld(p, ground, q, h[0], h[1], h[2]);
}

/** Ladder points go through the same placement transform as hooks: position, yaw and scale about the model origin. */
export function worldLadder(asset: PoiAsset, p: Placement, ground: number, index: number, q?: THREE.Quaternion): WorldLadder | undefined {
  const l = asset.ladders?.[index], s = p.scale ?? 1;
  if (!l || ![l.bottom, l.top, l.exit].every(v => (v?.length ?? 0) >= 3 && v.every(Number.isFinite))) return undefined;
  const at = (v: readonly [number, number, number]) => { const w = localToWorld(p, ground, q, v[0], v[1], v[2]); return { x: w.x, y: w.y, z: w.z }; };
  return { id: `${p.id}#${index}`, placement: p.id, bottom: at(l.bottom), top: at(l.top), exit: at(l.exit), width: (l.width ?? .45) * s };
}

// --- seating: where an object's base meets the ground ------------------------------------------------

/**
 * The model-local rectangle (centre and half extents, unscaled metres) an object stands on: the footprint the layout
 * declares for it, else the bounds of its colliders, else a square of side `radius`.
 */
export function footprintOf(asset: PoiAsset, declared?: PoiFootprint): PoiFootprint {
  if (declared) return declared;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  const take = (x: number, z: number, rx: number, rz: number) => { x0 = Math.min(x0, x - rx); x1 = Math.max(x1, x + rx); z0 = Math.min(z0, z - rz); z1 = Math.max(z1, z + rz); };
  for (const c of asset.colliders ?? []) {
    if (c.kind === 'box') { const co = Math.abs(Math.cos(c.yaw ?? 0)), si = Math.abs(Math.sin(c.yaw ?? 0)); take(c.x, c.z, co * c.halfX + si * c.halfZ, si * c.halfX + co * c.halfZ); }
    else { take((c.ax + c.bx) / 2, (c.az + c.bz) / 2, Math.abs(c.bx - c.ax) / 2 + c.radius, Math.abs(c.bz - c.az) / 2 + c.radius); }
  }
  if (!(x1 >= x0 && z1 >= z0)) { const h = (asset.radius ?? 1) * .5; return { cx: 0, cz: 0, hx: h, hz: h }; }
  return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2 };
}

/** Rocks and the mine's rock face are modelled to reach below their origin: they are meant to be sunk into the slope, not sat on it. */
const isSunk = (asset: PoiAsset) => (asset.colliders ?? []).some(c => c.minY < -.2);

/** Where a placement really stands. `placement` is the input, with a tilted prop's extra yaw; `quaternion` exists only when it tilts. */
export type Seat = { ground: number; placement: Placement; quaternion?: THREE.Quaternion };

const TILT_LIMIT = 22 * Math.PI / 180, YAW_JITTER = .2, SAMPLE_SPACING = .4, EMBED_PER_METRE = .05, EMBED_MAX = .06;
/** A deterministic 0..1 from a placement id (FNV-1a with a finaliser), so repeats of one asset never match. */
function unit(id: string, salt: number) {
  let h = Math.imul(2166136261 ^ salt, 16777619);
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/**
 * Seats a placement on the terrain under its whole footprint instead of at one point.
 *  - 'tilt' (small things lying on the ground): a plane is fitted through the terrain under the footprint, the object lies
 *    along it (at most 22 degrees) with its base resting on the highest support sample. The id varies yaw.
 *  - otherwise it stays upright and its base is the lowest terrain sample under the footprint, less a small embed
 *    (proportional to its size, at most 6 cm), so nothing floats and posts look driven in.
 *  - sunk assets (rocks) keep the terrain at their origin.
 */
export function seatPlacement(asset: PoiAsset, p: Placement, heightAt: (x: number, z: number) => number): Seat {
  if (/^rock_[a-d]$/.test(p.asset)) {
    // Scanned rocks have a buried skirt, but their downhill rim must also
    // intersect the bank. A centre-only sample left shelves hanging in air.
    const r = footprintOf(asset, p.footprint), scale = p.scale ?? 1, w = {x: 0, z: 0};
    let ground = heightAt(p.x, p.z);
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
      const u = i / 4 - 1, v = j / 4 - 1;
      if (u * u + v * v > 1) continue;
      placePoint(p, r.cx + u * r.hx, r.cz + v * r.hz, w);
      ground = Math.min(ground, heightAt(w.x, w.z));
    }
    return {ground: ground - .035 * scale, placement: p};
  }
  if (isSunk(asset)) return { ground: heightAt(p.x, p.z), placement: p };
  const s = p.scale ?? 1, rect = p.asset === 'shovel' ? { cx: 0, cz: -.04, hx: .13, hz: .74 } : footprintOf(asset, p.footprint), tilt = p.fit === 'tilt';
  if (p.fit === 'run') {
    // A length of something continuous: it follows the ground from one end to the other, dead straight, so lengths meet.
    const half = (p.asset.startsWith('wall') ? 2 : 3.9) * s, c = Math.cos(p.yaw), n = Math.sin(p.yaw);   // a guard rail is 7.8 m long, a length of field wall 4 m
    const a = heightAt(p.x - c * half, p.z + n * half), b = heightAt(p.x + c * half, p.z - n * half);
    const q = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.yaw)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.atan2(b - a, half * 2)));
    return { ground: (a + b) / 2, placement: p, quaternion: q };
  }
  const placed: Placement = tilt ? { ...p, yaw: p.yaw + (unit(p.id, 1) - .5) * 2 * YAW_JITTER } : p;
  const nx = Math.min(9, Math.max(3, Math.ceil(2 * rect.hx * s / SAMPLE_SPACING) + 1)), nz = Math.min(9, Math.max(3, Math.ceil(2 * rect.hz * s / SAMPLE_SPACING) + 1));
  const lx: number[] = [], lz: number[] = [], h: number[] = [], w = { x: 0, z: 0 };
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    lx.push(rect.cx + (i / (nx - 1) * 2 - 1) * rect.hx); lz.push(rect.cz + (j / (nz - 1) * 2 - 1) * rect.hz);
    placePoint(placed, lx[lx.length - 1], lz[lz.length - 1], w); h.push(heightAt(w.x, w.z));
  }
  // Assemblies include cloth hems, ash and rail ties only millimetres above zero.
  const embed = Math.min(['camp', 'logstack', 'mine'].includes(p.asset) ? .005 : EMBED_MAX, EMBED_PER_METRE * 2 * Math.max(rect.hx, rect.hz) * s);
  if (!tilt) {
    let low = Infinity; for (const y of h) low = Math.min(low, y);
    return { ground: low - embed, placement: placed };
  }
  // The plane's slope along the object's own axes: the samples form a symmetric grid, so each axis is independent.
  let su = 0, sv = 0, uu = 0, vv = 0;
  for (let k = 0; k < h.length; k++) { const u = (lx[k] - rect.cx) * s, v = (lz[k] - rect.cz) * s; su += u * h[k]; sv += v * h[k]; uu += u * u; vv += v * v; }
  const gu = uu > 0 ? su / uu : 0, gv = vv > 0 ? sv / vv : 0, c = Math.cos(placed.yaw), n = Math.sin(placed.yaw);
  let gx = gu * c + gv * n, gz = -gu * n + gv * c; // local +X is (cos, -sin) and local +Z is (sin, cos) in world x, z
  const slope = Math.hypot(gx, gz), cap = Math.tan(TILT_LIMIT);
  if (slope > cap) { gx *= cap / slope; gz *= cap / slope; }
  const q = new THREE.Quaternion().setFromUnitVectors(THREE.Object3D.DEFAULT_UP, new THREE.Vector3(-gx, 1, -gz).normalize())
    .multiply(new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, placed.yaw));
  // Rest on the terrain support plane; sinking to its lowest sample buries thin tools.
  const restOnTop = !['canline', 'fence'].includes(p.asset) && slope <= cap;
  let ground = restOnTop ? -Infinity : Infinity; const at = new THREE.Vector3();
  for (let k = 0; k < h.length; k++) {
    at.set(lx[k] * s, 0, lz[k] * s).applyQuaternion(q);
    const support = heightAt(p.x + at.x, p.z + at.z) - at.y;
    ground = restOnTop ? Math.max(ground, support) : Math.min(ground, support);
  }
  return { ground: ground - (restOnTop ? Math.min(embed, .008) : embed), placement: placed, quaternion: q };
}

/** SCATTER_PLACEMENTS may or may not be exported yet; reading it off the namespace keeps both builds valid. */
const optionalList = (name: string): Placement[] => {
  const value = (layout as unknown as Record<string, unknown>)[name];
  return Array.isArray(value) ? value as Placement[] : [];
};

type Entry = {
  /** The placement as it stands (a tilted prop has its extra yaw), `ground` its origin height and `quaternion` its tilt, if any. */
  p: Placement; model: Model; ground: number; quaternion?: THREE.Quaternion; draw: number; shown: boolean; scatter: boolean;
  colliders: SolidCollider[]; enabled: boolean; matrix: THREE.Matrix4; hooks: Map<string, THREE.Vector3>; object?: THREE.Object3D;
  /** The placed model's meshes in load order, and the mesh level it shows (-1 whole). */
  lodMeshes?: THREE.Mesh[]; lod?: number;
};
type Model = {
  name: string; def: PoiAsset; entries: Entry[]; status: 'idle' | 'loading' | 'ready' | 'failed';
  scene?: THREE.Object3D; scatterX: number; scatterZ: number; repack: boolean;
  /** Per primitive of a scattered model: its instanced mesh, the same at each mesh level (index i is level i), and its place in the model. */
  prims: { mesh: THREE.InstancedMesh; levels: THREE.InstancedMesh[]; rel: THREE.Matrix4 }[];
  /** The scattered copies, listed for each camera and light (scatter-batches.ts); `prims` with ?perf-off=scatterCull. */
  batch?: ScatterModel;
  /** True while the GPU warm-up (game/render/gpu/gpu-warmup.ts) is still bringing this model's textures in; nothing of it is drawn until then. */
  warming?: boolean;
  atlas?: AtlasStream;
  /** Settles once `warming` has ended (undefined without the warm-up). */
  ready?: Promise<void>;
  /** Its whole meshes' geometries in load order, and per level the same with fewer triangles (the same vertex buffers). */
  base?: THREE.BufferGeometry[]; lods?: { error: number; geometries: THREE.BufferGeometry[] }[];
  /** The level shadows are drawn with at least: 0 whole, n the n-th of `lods`. */
  cast?: number;
  /** Settles once the GLB is in (the shared source scene) or has failed (undefined); set when loading begins. */
  done?: Promise<THREE.Object3D | undefined>;
};
/** A placement as it really stands, for gameplay that hangs things on it (doors). `loadRange` and `drawRange` apply the same distances as the model itself. */
export type PoiSeat = { id: string; asset: string; def: PoiAsset; placement: Placement; ground: number; quaternion?: THREE.Quaternion;
  loadRange: (x: number, z: number) => boolean; drawRange: (x: number, z: number, wasShown: boolean) => boolean };

/**
 * Hand-authored places in the rebuilt world. Collision and hooks come from metadata and
 * exist from the first frame; each GLB streams in once the player is near, is loaded once
 * per asset, and is cloned (shared geometry and materials) per placement. Scatter pieces
 * are instanced instead of cloned (scatter-batches.ts).
 */
export function createPois(scene: THREE.Scene, heightAt: (x: number, z: number) => number,
  collisions?: { replace: (name: string, colliders: SolidCollider[]) => void }, options: PoiOptions = {}) {
  const assets = options.assets ?? worldAssets as unknown as Record<string, PoiAsset>;
  // Mesh levels only for the real GLBs (an injected loader's models are not the ones the levels were made from).
  const lodTable: Record<string, PropLod> = options.lods ?? (options.load ? {} : propLods as unknown as Record<string, PropLod>);
  const root = new THREE.Group(); root.name = 'World POIs'; scene.add(root);
  // Thin, double-sided cloth and plank faces need slope-aware shadow depth.
  // PolygonOffset alone does not change the RGBA-packed depth Three samples. The depth itself carries the same bias: that is what the
  // lights compare with (gpu/shadow-depth.ts).
  // Apply this only to authored props, preserving tight tree/rock contact shadows.
  const propDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  propDepth.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('gl_FragColor = packDepthToRGBA( fragCoordZ )',
      'gl_FragDepth = min( 1.0, fragCoordZ + min( 0.0003, 2.5 * max( abs( dFdx( fragCoordZ ) ), abs( dFdy( fragCoordZ ) ) ) + 0.00003 ) ); gl_FragColor = packDepthToRGBA( gl_FragDepth )');
  };
  propDepth.customProgramCacheKey = () => 'silence-prop-slope-depth-v2';

  const scatterBatches = perfOn('scatterCull') ? createScatterBatches(scene, options.farShadow) : undefined;

  const models = new Map<string, Model>(), entries = new Map<string, Entry>(), warned = new Set<string>();
  const solidColliders: SolidCollider[] = [], ladders: WorldLadder[] = [], unlisted = new Set<string>();
  let version = 1, dirty = false, updated = false, disposed = false, loader: GLTFLoader | undefined, lastX = Infinity, lastZ = Infinity;
  const warnOnce = (key: string, message: string) => { if (!warned.has(key)) { warned.add(key); console.warn(`SILENCE: ${message}`); } };

  const add = (p: Placement, scatter: boolean) => {
    const def = assets[p.asset];
    if (!def) { unlisted.add(p.asset); return; }
    if (entries.has(p.id)) { warnOnce(`id:${p.id}`, `placement id "${p.id}" is used twice; the later one is skipped.`); return; }
    let model = models.get(p.asset);
    if (!model) models.set(p.asset, model = { name: p.asset, def, entries: [], status: 'idle', prims: [], scatterX: Infinity, scatterZ: Infinity, repack: true });
    // One seat for everything: the model, its colliders, hooks, ladders and (scattered) instance matrix share this ground and tilt.
    const seat: Seat = p.y !== undefined ? { ground: p.y, placement: p } : (options.seat ?? WORLD_V2) ? seatPlacement(def, p, heightAt) : { ground: heightAt(p.x, p.z), placement: p };
    const { ground, quaternion } = seat, placed = seat.placement, s = p.scale ?? 1, hooks = new Map<string, THREE.Vector3>();
    for (const name of Object.keys(def.hooks ?? {})) { const v = worldHook(def, placed, ground, name, quaternion); if (v) hooks.set(name, v); }
    const draw = Math.max(p.draw ?? DEFAULT_DRAW, Math.min(ISLAND_RANGE, (def.radius ?? 6) * s * (options.pixelRange ?? PIXEL_RANGE)));
    const entry: Entry = { p: placed, model, ground, quaternion, draw, shown: false, scatter, enabled: true, hooks,
      colliders: worldColliders(def, placed, ground, quaternion), object: undefined,
      matrix: new THREE.Matrix4().compose(new THREE.Vector3(p.x, ground, p.z), quaternion ?? new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.yaw), new THREE.Vector3(s, s, s)) };
    model.entries.push(entry); entries.set(p.id, entry);
    // Like hooks and colliders, ladders exist from the first frame, before any GLB has loaded.
    for (let i = 0; i < (def.ladders?.length ?? 0); i++) { const ladder = worldLadder(def, placed, ground, i, quaternion); if (ladder) ladders.push(ladder); }
  };
  for (const p of options.placements ?? layout.POI_PLACEMENTS) add(p, false);
  for (const p of options.scatter ?? optionalList('SCATTER_PLACEMENTS')) add(p, true);
  if (unlisted.size) warnOnce('unlisted', `world-assets.json has no entry for ${[...unlisted].join(', ')}; those placements are skipped.`);

  const collect = () => { solidColliders.length = 0; for (const e of entries.values()) if (e.enabled) solidColliders.push(...e.colliders); };
  const commit = () => { collect(); version++; collisions?.replace('pois', solidColliders); };
  collect(); collisions?.replace('pois', solidColliders);

  const radiusOf = (e: Entry) => e.model.def.radius ?? 6;
  // Distances are to the placement's centre; the asset radius turns that into distance to its nearest surface.
  const within = (e: Entry, x: number, z: number, margin: number) => { const r = e.draw + margin + radiusOf(e); return (e.p.x - x) ** 2 + (e.p.z - z) ** 2 < r * r; };

  /** The model's mesh levels over its own vertex buffers, if the level file matches the GLB (counts per primitive). */
  function levels(model: Model, meshes: THREE.Mesh[], data: ArrayBuffer | undefined) {
    const lod = lodTable[model.name];
    if (!lod || !data) return;
    const fits = meshes.length === lod.prims.length && meshes.every((m, i) => m.geometry.getAttribute('position').count === lod.prims[i].vertices && m.geometry.index?.count === lod.prims[i].indices);
    if (!fits) { warnOnce(`lod:${model.name}`, `"${model.name}" has changed since its mesh levels were made (node tools/assets/prop-lod.mjs ${model.name}); it is drawn whole.`); return; }
    model.base = meshes.map(m => m.geometry);
    model.lods = lod.levels.map(level => ({ error: level.error, geometries: meshes.map((mesh, i) => {
      const source = mesh.geometry, at = level.prims[i], g = new THREE.BufferGeometry();
      // The same attribute objects, so the same buffers on the GPU: only the index list is new.
      for (const [name, attribute] of Object.entries(source.attributes)) g.setAttribute(name, attribute);
      g.setIndex(new THREE.BufferAttribute(at.wide ? new Uint32Array(data, at.offset, at.count) : new Uint16Array(data, at.offset, at.count), 1));
      // Window glass is drawn as two groups (see-through.ts); its levels must be too.
      for (const group of source.groups) g.addGroup(group.start, group.count, group.materialIndex);
      if (!source.boundingSphere) source.computeBoundingSphere();
      g.boundingSphere = source.boundingSphere; g.boundingBox = source.boundingBox; g.name = `${source.name} (within ${level.error} m)`;
      return g;
    }) }));
  }

  /** Each shown placement of a model with mesh levels takes the coarsest whose error is under half a pixel at its nearest surface. */
  function chooseLevels(model: Model, x: number, z: number, angle: number) {
    const lods = model.lods!;
    for (const e of model.entries) {
      if (!e.shown || !e.lodMeshes) continue;
      const s = e.p.scale ?? 1, near = Math.max(1, Math.hypot(e.p.x - x, e.p.z - z) - radiusOf(e) * s), pixel = near * angle / s;
      let level = -1;
      for (let i = 0; i < lods.length; i++) if (lods[i].error < pixel * LOD_PIXELS * (i <= (e.lod ?? -1) ? LOD_BACK : 1)) level = i;
      if (level === e.lod) continue;
      e.lod = level;
      const geometries = level < 0 ? model.base! : lods[level].geometries;
      e.lodMeshes.forEach((mesh, i) => { mesh.geometry = geometries[i]; });
    }
  }

  function finish(model: Model, gltf: { scene: THREE.Object3D }, lodData?: ArrayBuffer) {
    const source = gltf.scene;
    if (disposed) { disposeTree(source); return; }
    // An exported lamp or camera would otherwise be cloned into every placement and cost a light each.
    const stray: THREE.Object3D[] = []; source.traverse(o => { if ((o as THREE.Light).isLight || (o as THREE.Camera).isCamera) stray.push(o); });
    for (const o of stray) o.removeFromParent();
    // Window glass is see-through: it neither throws a shadow nor takes one.
    source.traverse(o => { if (o instanceof THREE.Mesh) { const clear = !Array.isArray(o.material) && o.material.transparent; o.castShadow = !clear; o.receiveShadow = !clear; } });
    splitSeeThrough(source);
    source.updateMatrixWorld(true);
    model.scene = source; model.status = 'ready';
    const inverse = new THREE.Matrix4().copy(source.matrixWorld).invert();
    const rock = model.name.startsWith('rock_') || model.name === 'minerock';
    let meshes: THREE.Mesh[] = []; source.traverse(o => { if (o instanceof THREE.Mesh && !(o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o); });
    levels(model, meshes, lodData);
    // Primitives on the same scanned maps become one draw (merge-parts.ts).
    if (perfOn('propMerge')) {
      const merged = mergeParts(source, meshes, model.lods ?? []);
      meshes = merged.meshes;
      if (model.lods) { model.base = meshes.map(m => m.geometry); model.lods = merged.levels; }
    }
    model.cast = perfOn('shadowLod') ? (model.lods ?? []).filter(l => l.error <= (rock ? ROCK_SHADOW_ERROR : SHADOW_ERROR)).length : 0;
    // Its materials dissolve over the last quarter of its farthest placement's distance (fadeMaterial).
    {
      const end = model.entries.length ? Math.max(...model.entries.map(e => e.draw + radiusOf(e))) : ISLAND_RANGE;
      const fade = { value: new THREE.Vector2(end * .75, end) }, done = new Set<THREE.Material>();
      for (const mesh of meshes) for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) if (!done.has(m)) { done.add(m); fadeMaterial(m, fade, options.farShadow); }
    }
    // Shared geometry, lazy triangle grids: precise supports without per-frame raycasts.
    let supportsChanged = false;
    for (const e of model.entries) {
      if (!e.colliders.some(c => c.tag === 'rock') && !['cabin','chapel','hut'].includes(model.name)) continue;
      supportsChanged = true;
      const surfaces = meshes.map(mesh => createMeshSurface(mesh.geometry, new THREE.Matrix4().multiplyMatrices(e.matrix, new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld))));
      const surface = (x:number,z:number) => { let y=-Infinity; for(const sample of surfaces)y=Math.max(y,sample(x,z)??-Infinity); return Number.isFinite(y)?y:undefined; };
      for(const c of e.colliders)if(c.tag==='rock')c.surfaceHeight=surface;
      const walls=(model.def.colliders??[]).filter(c=>c.kind==='box'&&c.tag?.endsWith('wall')) as Extract<ModelCollider,{kind:'box'}>[];
      if(walls.length){
        const x0=Math.min(...walls.map(c=>c.x-c.halfX)),x1=Math.max(...walls.map(c=>c.x+c.halfX)),z0=Math.min(...walls.map(c=>c.z-c.halfZ)),z1=Math.max(...walls.map(c=>c.z+c.halfZ));
        const at=placePoint(e.p,(x0+x1)/2,(z0+z1)/2),scale=e.p.scale??1;
        e.colliders.push({kind:'box',x:at.x,z:at.z,halfX:(x1-x0)*scale/2,halfZ:(z1-z0)*scale/2,yaw:e.p.yaw,minY:e.ground+Math.max(...walls.map(c=>c.maxY))*scale,maxY:e.ground+model.def.radius*2,tag:'climb roof',surfaceHeight:surface});
      }
    }
    const scattered = model.entries.filter(e => e.scatter);
    // Scattered copies share one instanced mesh per primitive, and one more per mesh level: each copy goes to the level its own
    // distance picks (repack), so a far power pole or boulder is drawn with fewer triangles of the same mesh, as a placed prop is.
    const instancedOf = (geometry: THREE.BufferGeometry, mesh: THREE.Mesh, label: string) => {
      const instanced = new THREE.InstancedMesh(geometry, mesh.material, scattered.length);
      if (!model.name.startsWith('rock_') && model.name !== 'minerock') instanced.customDepthMaterial = propDepth;
      instanced.name = label; instanced.castShadow = true; instanced.receiveShadow = true; instanced.count = 0; instanced.visible = false;
      instanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage); root.add(instanced); freeze(instanced);
      return instanced;
    };
    if (scattered.length && scatterBatches) model.batch = scatterBatches.model(model.name, meshes.map((mesh, i) => ({
      geometries: [mesh.geometry, ...(model.lods ?? []).map(l => l.geometries[i])], material: mesh.material,
      rel: new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld), depth: rock ? undefined : propDepth })), scattered.length);
    else if (scattered.length) meshes.forEach((mesh, i) => {
      model.prims.push({ mesh: instancedOf(mesh.geometry, mesh, `Scatter ${model.name}`), levels: (model.lods ?? []).map(l => instancedOf(l.geometries[i], mesh, `Scatter ${model.name} (within ${l.error} m)`)),
        rel: new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld) });
    });
    for (const e of model.entries) {
      if (e.scatter) continue;
      const object = source.clone(true); object.name = `POI ${e.p.id}`;
      object.position.set(e.p.x, e.ground, e.p.z); object.scale.setScalar(e.p.scale ?? 1);
      if (e.quaternion) object.quaternion.copy(e.quaternion); else object.rotation.y = e.p.yaw;
      object.visible = e.shown; e.object = object; root.add(object);
      // Placed once and never moved: stop three re-deriving every node's matrix each frame.
      object.traverse(o => { if (o instanceof THREE.Mesh && !model.name.startsWith('rock_') && model.name !== 'minerock') o.customDepthMaterial = propDepth; o.updateMatrix(); o.matrixAutoUpdate = false; });
      object.updateMatrixWorld(true);
      if (model.lods) {
        const list: THREE.Mesh[] = []; object.traverse(o => { if (o instanceof THREE.Mesh && !(o as THREE.SkinnedMesh).isSkinnedMesh) list.push(o); });
        e.lodMeshes = list; e.lod = -1;
        if (model.cast) list.forEach((mesh, i) => { if (mesh.castShadow && !mesh.geometry.groups.length) castCoarser(mesh, model.lods![model.cast! - 1].geometries[i].index!); });
      }
    }
    // Hooks and collision already came from the manifest. Only the few models that added
    // a walkable surface need to rebuild the island's collision list after their GLB arrives.
    if (supportsChanged || !perfOn('staticColliders')) commit();
    model.repack = true; dirty = true;
    // Ask for the textures and shader programs to be built a little at a time, now, instead of all in the frame the model is first drawn.
    const warm = perfOn('streamWarmup') ? scene.userData.gpuWarmup as GpuWarmup | undefined : undefined;
    let release: () => void = () => {};
    if (warm) {
      const textures: THREE.Texture[] = [];
      source.traverse(o => { if (o instanceof THREE.Mesh) for (const m of Array.isArray(o.material) ? o.material : [o.material]) for (const v of Object.values(m)) if (v instanceof THREE.Texture) textures.push(v); });
      const urgent = () => model.entries.some(e => within(e, lastX, lastZ, 0)), cancelled = () => disposed;
      // Until its textures are on the GPU (they arrive in tiles) the model stays hidden: a half-uploaded map would show as black patches.
      model.warming = true; model.ready = new Promise<void>(resolve => { release = resolve; });
      const done = () => { model.warming = false; model.repack = true; dirty = true; release(); };
      warm.add({ label: model.name, textures, object: source, urgent, cancelled, onDone: done });
      for (const object of model.batch?.views ?? model.prims.flatMap(prim => [prim.mesh, ...prim.levels])) warm.add({ label: `${model.name} (scatter)`, textures: [], object, urgent, cancelled });
    }
  }

  const distanceToModel = (m: Model, x: number, z: number) => {
    let d = Infinity;
    for (const e of m.entries) d = Math.min(d, Math.hypot(e.p.x - x, e.p.z - z) - radiusOf(e) * (e.p.scale ?? 1));
    return d;
  };
  function begin(model: Model) {
    model.status = 'loading';
    const fail = (error: unknown) => { model.status = 'failed'; warnOnce(`load:${model.name}`, `"${model.name}" could not load (${model.def.url}); its colliders stay.${error instanceof Error ? ` ${error.message}` : ''}`); };
    let request: Promise<{ scene: THREE.Object3D }>;
    const { gpuWarmup, limitLod } = scene.userData;
    const distant = !options.load && perfOn('atlasStreaming') && perfOn('streamWarmup') && gpuWarmup && limitLod &&
      typeof createImageBitmap === 'function' && (canStreamAtlas(model.name) || (model.name === 'helipad' && perfOn('slabDelivery'))) &&
      distanceToModel(model, lastX, lastZ) > 120 ? { gpuWarmup, limitLod } : undefined;
    const register = (atlas: AtlasStream) => { if (disposed) atlas.dispose(); else model.atlas = atlas; };
    try {
      if (options.load) request = options.load(model.def.url);
      else if (distant && canStreamAtlas(model.name)) request = loadDistantProp(model.def.url, model.name, distant, register);
      else request = new Promise((resolve,reject)=>readModel(loader ??= new GLTFLoader(),model.def.url,resolve,reject));
    } catch (error) { request = Promise.reject(error); }
    // `done` settles when the model can be shown: loaded, and (when the GPU warm-up is on) its textures built.
    // Library-textured props (tiled.py) get their shared maps before anything is shown or warmed.
    // Its mesh levels come with it (a small file of index lists); a level file that cannot load leaves the prop whole.
    const lod = lodTable[model.name], levels = lod ? fetch(lod.url).then(r => r.ok ? r.arrayBuffer() : undefined).catch(() => undefined) : Promise.resolve(undefined);
    model.done = request.then(async gltf => {
      const slab = await dressProp(gltf.scene, model.name === 'helipad' ? distant : undefined);
      if (slab) register(slab);
      finish(model, gltf, await levels); await model.ready; return model.scene;
    }).catch(error => { fail(error); return undefined; });
  }

  const tmp = new THREE.Matrix4();
  let previousAngle = -1, previousLod = false, streaming = false;
  function repack(model: Model, x: number, z: number) {
    let changed = false;
    const lods = model.lods ?? [], counts = new Array(lods.length + 1).fill(0), angle = options.pixelAngle && perfOn('propLod') ? options.pixelAngle() : 0;
    model.batch?.begin();
    for (const e of model.entries) {
      if (!e.scatter) continue;
      const shown = !model.warming && within(e, x, z, e.shown ? HIDE_MARGIN : 0);
      if (shown !== e.shown) { e.shown = shown; changed = true; }
      if (!shown) continue;
      // The coarsest level whose error is under half a pixel at the copy's nearest surface (chooseLevels' rule).
      let level = 0;
      if (angle > 0) { const s = e.p.scale ?? 1, pixel = Math.max(1, Math.hypot(e.p.x - x, e.p.z - z) - radiusOf(e) * s) * angle / s; for (let i = 0; i < lods.length; i++) if (lods[i].error < pixel * LOD_PIXELS) level = i + 1; }
      model.batch?.add(e.matrix, level, Math.max(level, model.cast ?? 0));
      for (const prim of model.prims) (level ? prim.levels[level - 1] : prim.mesh).setMatrixAt(counts[level], tmp.multiplyMatrices(e.matrix, prim.rel));
      counts[level]++;
    }
    model.batch?.end();
    for (const prim of model.prims) [prim.mesh, ...prim.levels].forEach((mesh, level) => {
      const n = counts[level]; mesh.count = n; mesh.instanceMatrix.needsUpdate = true; if (n) mesh.computeBoundingSphere(); mesh.visible = n > 0;
    });
    model.scatterX = x; model.scatterZ = z; model.repack = false;
    return changed;
  }

  return {
    solidColliders,
    /** The group every placed model hangs in: it casts into the island-wide sun shadow (far-shadow.ts) as well as the near one. */
    root,
    /** Every ladder of every placement, in world space. Fixed once the placements are. */
    ladders,
    /** Changes whenever the collider list does; the engine re-registers it then. */
    get collisionVersion() { return version; },
    /** Returns true when shadow casters changed (a model arrived, or something crossed its draw distance). */
    update(player: THREE.Vector3) {
      updated = true;
      let changed = dirty; dirty = false;
      const x = player.x, z = player.z, angle = options.pixelAngle?.() ?? 0, lod = perfOn('propLod');
      if (!changed && !streaming && x === lastX && z === lastZ && angle === previousAngle && lod === previousLod && perfOn('stillProps')) return false;
      streaming = false;
      const now = performance.now();
      lastX = x; lastZ = z; previousAngle = angle; previousLod = lod;
      for (const model of models.values()) {
        if (model.status === 'idle' && model.entries.some(e => within(e, x, z, LOAD_MARGIN))) begin(model);
        if (model.status !== 'ready') continue;
        if (model.atlas && !model.warming) {
          model.atlas.update(distanceToModel(model, x, z), now);
          if (model.atlas.busy) streaming = true;
        }
        for (const e of model.entries) {
          if (e.scatter || !e.object) continue;
          // Hysteresis, as with distantProps in terrain.ts: no flicker (and no shadow churn) on the boundary.
          const shown = !model.warming && within(e, x, z, e.shown ? HIDE_MARGIN : 0);
          if (shown !== e.shown) { e.shown = e.object.visible = shown; changed = true; }
        }
        if ((model.batch || model.prims.length) && (model.repack || Math.hypot(x - model.scatterX, z - model.scatterZ) > SCATTER_STEP) && repack(model, x, z)) changed = true;
        // (perf A/B: with 'propLod' off every prop goes back to whole.)
        if (model.lods && angle > 0) chooseLevels(model, x, z, lod ? angle : 1e-12);
      }
      return changed;
    },
    /** World position of a model-local hook, or undefined if the placement or hook does not exist. Available before the GLB loads. */
    hook(placementId: string, hookName: string): THREE.Vector3 | undefined { return entries.get(placementId)?.hooks.get(hookName)?.clone(); },
    /** The drawn copy of a placed prop once its model has loaded (hidden or shown with its draw distance); a child added to it follows it. */
    objectOf(placementId: string): THREE.Object3D | undefined { return entries.get(placementId)?.object; },
    /** Every placement (hand-placed and scattered) as it stands: its seat, ground and tilt. Fixed once the placements are. */
    seats(): PoiSeat[] {
      return [...entries.values()].map(e => ({ id: e.p.id, asset: e.p.asset, def: e.model.def, placement: e.p, ground: e.ground, quaternion: e.quaternion,
        loadRange: (x, z) => within(e, x, z, LOAD_MARGIN), drawRange: (x, z, wasShown) => within(e, x, z, wasShown ? HIDE_MARGIN : 0) }));
    },
    /** Whether world-assets.json lists this asset at all. */
    known: (name: string) => !!assets[name],
    /**
     * A fresh, hidden copy of a listed asset's GLB inside the POI group (loaded once, geometry and materials shared), for a
     * piece that moves by itself, like a door leaf. Undefined when the asset is not listed or cannot load.
     */
    async spawn(name: string, label = name): Promise<THREE.Object3D | undefined> {
      const def = assets[name];
      if (disposed) return undefined;
      if (!def) { warnOnce(`spawn:${name}`, `world-assets.json has no entry for ${name}.`); return undefined; }
      let model = models.get(name);
      if (!model) models.set(name, model = { name, def, entries: [], status: 'idle', prims: [], scatterX: Infinity, scatterZ: Infinity, repack: true });
      if (model.status === 'idle') begin(model);
      const source = await model.done;
      if (!source || disposed) return undefined;
      const object = source.clone(true); object.name = label; object.visible = false; root.add(object);
      object.traverse(o => { if (o instanceof THREE.Mesh) o.customDepthMaterial = propDepth; });
      return object;
    },
    /** The placed model root once its GLB has loaded (a scatter piece has none). */
    object(placementId: string): THREE.Object3D | undefined { return entries.get(placementId)?.object; },
    /** Lets later gameplay (an opened door, a toppled shelf) remove or restore a placement's collision. */
    setCollidersEnabled(placementId: string, enabled: boolean) {
      const e = entries.get(placementId); if (!e || e.enabled === enabled) return;
      e.enabled = enabled; commit();
    },
    /** True once the first update has started every load that is in range and none is still in flight. */
    ready() { if (!updated || streaming) return false; for (const m of models.values()) if (m.status === 'loading') return false; return true; },
    stats() {
      const count = (status: Model['status']) => [...models.values()].filter(m => m.status === status).length;
      return { placements: entries.size, models: models.size, loading: count('loading'), loaded: count('ready'), failed: count('failed'),
        colliders: solidColliders.length, visible: [...entries.values()].filter(e => e.shown).length, instances: [...models.values()].reduce((n, m) => n + (m.batch?.listed ?? (m.prims[0] ? m.prims[0].mesh.count + m.prims[0].levels.reduce((k, l) => k + l.count, 0) : 0)), 0) };
    },
    dispose() {
      disposed = true; scene.remove(root); collisions?.replace('pois', []);
      for (const model of models.values()) model.atlas?.dispose();
      scatterBatches?.dispose();
      for (const m of models.values()) { for (const prim of m.prims) { prim.mesh.dispose(); for (const l of prim.levels) l.dispose(); } if (m.scene) disposeTree(m.scene); for (const l of m.lods ?? []) for (const g of l.geometries) g.dispose(); }
      propDepth.dispose(); models.clear(); entries.clear();
    },
  };
}

/** Geometry, materials and their textures are shared by every clone, so this runs once per asset. */
function disposeTree(object: THREE.Object3D) {
  const textures = new Set<THREE.Texture>(), materials = new Set<THREE.Material>();
  object.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) { materials.add(m); for (const v of Object.values(m)) if (v instanceof THREE.Texture) textures.add(v); }
  });
  textures.forEach(t => t.dispose()); materials.forEach(m => m.dispose());
}

export type Pois = ReturnType<typeof createPois>;
