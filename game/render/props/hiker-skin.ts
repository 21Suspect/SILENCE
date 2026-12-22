import * as THREE from 'three';
import { FOREARM, UPPER_ARM } from './crew-arm';
import { perfOn } from '../../core/perf-flags';
import { takesBodies } from '../world/body-shadows';

/**
 * The clothed hiker (tools/assets/hiker): one skinned body over the joints of hiker-model.ts, sewn, hung and baked in Blender. The joints'
 * own simple pieces stay as the shape the fall, the first aid and the shadows measure; once this has loaded they are no longer drawn.
 *
 * It is cut into the parts the game hides separately. Each hangs on the joint whose `visible` it follows, and all share one vertex buffer,
 * one skeleton and one material, so a whole hiker with a pack is seven draws (it was twelve). Each part has three coarser levels over the
 * same vertices (tools/assets/hiker/lod.mjs), drawn once their error is under half a pixel.
 */
type Meta = {
  vertices: number; kinds: string[]; bindArm: number;
  layout: Record<'position' | 'uv' | 'normal' | 'joint' | 'weight' | 'kind' | 'index', [at: number, count: number]> & { coarse?: [at: number, count: number] };
  regions: Record<Region, [start: number, count: number]>;
  levels?: { errors: number[]; regions: Record<Region, [start: number, count: number][]> };
};
type Region = 'coat' | 'hood' | 'arm0' | 'arm1' | 'leg0' | 'leg1' | 'pack';
type Skin = { meta: Meta; attributes: Record<string, THREE.BufferAttribute>; index: Uint16Array | Uint32Array; coarse?: Uint16Array; kind: Uint8Array; maps: { map: THREE.Texture; normalMap: THREE.Texture; surface: THREE.Texture; weave: THREE.Texture } };
type Side = { s: number; arm: THREE.Mesh; elbow: THREE.Mesh; leg: THREE.Mesh; calf: THREE.Mesh; foot: THREE.Mesh };
export type Joints = { root: THREE.Object3D; torso: THREE.Mesh; head: THREE.Mesh; sides: Side[] };

/** The packed file as vertex buffers (tools/assets/hiker/maps.py writes both halves). */
export function readHikerSkin(meta: Meta, buffer: ArrayBuffer, maps: Skin['maps']): Skin {
  const at = (name: Exclude<keyof Meta['layout'], 'coarse'>) => meta.layout[name], kind = new Uint8Array(buffer, ...at('kind'));
  return {
    meta, kind, maps, index: meta.vertices < 65536 ? new Uint16Array(buffer, ...at('index')) : new Uint32Array(buffer, ...at('index')),
    coarse: meta.layout.coarse && new Uint16Array(buffer, ...meta.layout.coarse),
    attributes: {
      position: new THREE.BufferAttribute(new Float32Array(buffer, ...at('position')), 3), uv: new THREE.BufferAttribute(new Float32Array(buffer, ...at('uv')), 2),
      normal: new THREE.BufferAttribute(new Int8Array(buffer, ...at('normal')), 4, true), skinIndex: new THREE.BufferAttribute(new Uint8Array(buffer, ...at('joint')), 4),
      skinWeight: new THREE.BufferAttribute(new Uint8Array(buffer, ...at('weight')), 4, true),
      weave: new THREE.BufferAttribute(Float32Array.from(kind, k => WEAVE[meta.kinds[k]] ?? 0), 1),
    },
  };
}

let shared: Promise<Skin | undefined> | undefined;
let loaded: Skin | undefined;

/** Loads once for all hikers, through the default manager, so that the start-up veil waits for it. Nothing in Node, where the tests run. */
export function loadHikerSkin() {
  if (typeof document === 'undefined') return undefined;
  return shared ??= (async () => {
    const base = 'world/hiker/', textures = new THREE.TextureLoader(), file = new THREE.FileLoader().setResponseType('arraybuffer');
    const [{ default: json }, buffer, map, normalMap, surface, weave] = await Promise.all([import('../../data/hiker.json'), file.loadAsync(base + 'hiker.bin') as Promise<ArrayBuffer>,
      textures.loadAsync(base + 'color.jpg'), textures.loadAsync(base + 'normal.jpg'), textures.loadAsync(base + 'surface.jpg'), textures.loadAsync('world/materials/canvas/normal.jpg')]);
    map.colorSpace = THREE.SRGBColorSpace;
    // The names say what each holds: the texture compressor keeps normals to a different bar than colour.
    for (const [t, name] of [[map, 'color'], [normalMap, 'normal'], [surface, 'surface'], [weave, 'weave-normal']] as const) { t.anisotropy = 8; t.name = 'hiker-' + name; }
    weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
    return loaded = readHikerSkin(json as unknown as Meta, buffer, { map, normalMap, surface, weave });
  })().catch(error => { console.warn('SILENCE: the hikers\' clothes could not load; they keep their simple shapes.', error); return undefined; });
}

// What each of the four wears besides the coat, as a factor on the baked colour: hat, neck tube, pack, sleeping mat.
const OUTFITS: Record<string, [number, number, number]>[] = [
  { hat: [.42, .78, 1.45], tube: [1.05, 1, .95], pack: [1, 1, 1], mat: [1, 1, 1] },
  { hat: [4.1, 5.6, 5.4], tube: [3.3, 1.5, .9], pack: [.75, .84, 1.35], mat: [.9, 1.55, 1.1] },
  { hat: [.55, .95, 1.15], tube: [.75, .78, .85], pack: [1.5, 1.1, .85], mat: [1.1, 1, .7] },
  { hat: [2.9, 2.6, .9], tube: [1.5, 1.35, .95], pack: [.62, .64, .72], mat: [2.6, 1.5, .55] },
];
const COAT = new Set(['jacket', 'flap']), PACK = new Set(['pack', 'lid', 'pocket']);
// The coat is painted in a grey of .62, so that any colour goes over it; the owner's colour is taken a little down, as worn cloth is.
const COAT_GREY = .62, WORN = .86;

// How deep the threads show: heavy canvas on the pack, a tight shell on the coat, felted wool on hat and tube, none on rubber, glass and skin.
const WEAVE: Record<string, number> = { jacket: .34, flap: .34, trousers: .62, gaiters: .7, pack: .9, lid: .9, pocket: .9, padding: .7, belt: .7, webbing: .8, compress: .8, hat: 1, tube: .8, band: .8 };
// The atlas is one scale throughout; this many canvas tiles across it put the threads about a millimetre apart.
const WEAVE_TILES = 26;

/** Threads over the baked folds. At arm's length the atlas alone (about 1 mm a texel) reads as moulded plastic; the maps' own mips take it away again with distance. */
function patchWeave(material: THREE.MeshStandardMaterial, weave: THREE.Texture) {
  material.onBeforeCompile = shader => {
    shader.uniforms.uWeave = { value: weave };
    shader.vertexShader = 'attribute float weave;varying float vWeave;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWeave=weave;');
    shader.fragmentShader = 'uniform sampler2D uWeave;varying float vWeave;\n' + shader.fragmentShader.replace('#include <normal_fragment_maps>',
      THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', `mapN.xy *= normalScale;
        mapN.xy += (texture2D(uWeave, vNormalMapUv * ${WEAVE_TILES.toFixed(1)}).xy * 2. - 1.) * vWeave;`));
  };
  material.customProgramCacheKey = () => 'hiker-weave';
}

/** Which level to draw: 0 the whole mesh, k the k-th coarser one, the last whose error is under half a pixel `away` metres off (`scale`: the projection's height factor, `lines` of the picture). */
export function hikerLevel(errors: readonly number[], away: number, scale: number, lines: number) {
  const half = away / Math.max(scale * lines, 1e-6);
  let level = 0; while (level < errors.length && errors[level] < half) level++;
  return level;
}
const EYE = new THREE.Vector3(), BODY = new THREE.Vector3();

const ONE = new THREE.Vector3(1, 1, 1);
/** The body bends at the waist between the legs, which stay under the hips, and the leaning back: the pelvis takes about half of the lean. */
class HikerSkeleton extends THREE.Skeleton {
  private lean = new THREE.Quaternion();
  private joints: Joints;
  private pelvis: THREE.Object3D;
  constructor(bones: THREE.Object3D[], inverses: THREE.Matrix4[], joints: Joints, pelvis: THREE.Object3D) { super(bones as THREE.Bone[], inverses); this.joints = joints; this.pelvis = pelvis; }
  override update() {
    // Not yet set if the base class ever updates while it is built.
    if (this.pelvis) {
      const { root, torso } = this.joints;
      this.pelvis.matrix.compose(torso.position, this.lean.identity().slerp(torso.quaternion, .45), ONE);
      this.pelvis.matrixWorld.multiplyMatrices(root.matrixWorld, this.pelvis.matrix);
    }
    super.update();
  }
}

/** Dresses the joints. `done` is called with the material once the clothes are on (at once, if they have loaded before). */
export function wearHikerSkin(joints: Joints, coat: number, index: number, done?: (material: THREE.MeshStandardMaterial) => void, ready = loaded) {
  const { root, torso, head, sides } = joints;
  let gone = false, worn: { material: THREE.MeshStandardMaterial; skeleton: THREE.Skeleton; meshes: THREE.SkinnedMesh[]; pack: THREE.SkinnedMesh; hidden: THREE.Material } | undefined;
  let pack = true, opacity = 1;
  function dress(skin: Skin | undefined) {
    if (!skin || gone) return;
    const { meta, attributes, maps, kind } = skin, colour = new THREE.Color(coat).multiplyScalar(WORN / COAT_GREY), tint = new Float32Array(meta.vertices * 3), outfit = OUTFITS[Math.max(0, index) % OUTFITS.length];
    for (let i = 0; i < meta.vertices; i++) {
      const name = meta.kinds[kind[i]], t = COAT.has(name) ? undefined : outfit[PACK.has(name) ? 'pack' : name];
      if (COAT.has(name)) colour.toArray(tint, i * 3); else for (let k = 0; k < 3; k++) tint[i * 3 + k] = t ? t[k] : 1;
    }
    const color = new THREE.BufferAttribute(tint, 3);
    const material = new THREE.MeshStandardMaterial({ map: maps.map, normalMap: maps.normalMap, roughnessMap: maps.surface, aoMap: maps.surface, roughness: 1, metalness: 0, vertexColors: true, alphaHash: true, opacity,
      // Single cloth: the inside of the hood shows behind the face.
      side: THREE.DoubleSide });
    material.name = 'Hiker clothes'; patchWeave(material, maps.weave);
    // The bind pose: the arms held out from the sides, everything else at rest.
    const pelvis = new THREE.Object3D(), rest = (x: number, y: number, z: number, turn = 0) => new THREE.Matrix4().makeRotationZ(turn).setPosition(x, y, z);
    const bones: THREE.Object3D[] = [pelvis, torso, head], bind = [rest(0, 0, 0), rest(0, 0, 0), rest(0, .722, -.018)];
    for (const { s, arm, elbow, leg, calf, foot } of sides) {
      const shoulder = rest(s * .219, .52, 0, s * meta.bindArm * Math.PI / 180);
      bones.push(arm, elbow, leg, calf, foot);
      bind.push(shoulder, shoulder.clone().multiply(rest(0, -UPPER_ARM, 0)), rest(s * .1, 0, 0), rest(s * .1, -.412, 0), rest(s * .1, -.823, 0));
    }
    const skeleton = new HikerSkeleton(bones, bind.map(m => m.invert()), joints, pelvis), identity = new THREE.Matrix4();
    const cut = (region: keyof Meta['regions'], parent: THREE.Object3D, x: number, y: number, z: number, radius: number) => {
      const g = new THREE.BufferGeometry(), [start, count] = meta.regions[region];
      for (const [name, a] of Object.entries(attributes)) g.setAttribute(name, a);
      g.setAttribute('color', color);
      // The whole mesh first, then its coarser levels: one index buffer, and the level is the stretch of it that is drawn.
      const coarser = skin.coarse && meta.levels ? meta.levels.regions[region] : [], runs: [number, number][] = [[0, count]];
      const index = new Uint16Array(coarser.reduce((sum, l) => sum + l[1], count)); index.set(skin.index.subarray(start, start + count));
      for (const [from, size] of coarser) { const end = runs[runs.length - 1][0] + runs[runs.length - 1][1]; index.set(skin.coarse!.subarray(from, from + size), end); runs.push([end, size]); }
      g.setIndex(new THREE.BufferAttribute(meta.vertices < 65536 ? index : skin.index.subarray(start, start + count), 1)); g.setDrawRange(0, count);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, y, z), radius);
      const mesh = new THREE.SkinnedMesh(g, material);
      mesh.name = 'Hiker ' + region; mesh.receiveShadow = true; mesh.bind(skeleton, identity); mesh.boundingSphere = g.boundingSphere.clone();
      if (runs.length > 1) mesh.onBeforeRender = (renderer, _scene, camera) => {
        const away = EYE.setFromMatrixPosition(camera.matrixWorld).distanceTo(BODY.setFromMatrixPosition(mesh.matrixWorld));
        const [from, size] = runs[perfOn('hikerLod') ? hikerLevel(meta.levels!.errors, away, camera.projectionMatrix.elements[5], renderer.domElement.height) : 0]; g.setDrawRange(from, size);
      };
      // A torch throws a hiker's shadow through its own map, redrawn every frame someone stands in the beam. The sun's and the moon's of a
      // body is worked out in the light pass instead (world/body-shadows.ts), so their maps, drawn now and then, are given nothing. A shadow
      // edge is softer than the cloth's folds: a coarse level will do, the next one past 6 m.
      mesh.castShadow = true; let first = 0, many = 0;
      mesh.onBeforeShadow = (_renderer, _object, _view, light) => {
        ({ start: first, count: many } = g.drawRange);
        const away = takesBodies(light, torso);
        if (!away) g.setDrawRange(first, 0); else if (runs.length > 1) g.setDrawRange(...runs[Math.min(runs.length - 1, away > 6 ? 3 : 2)]);
      };
      mesh.onAfterShadow = () => { g.setDrawRange(first, many); };
      parent.add(mesh); return mesh;
    };
    const meshes = [cut('coat', torso, 0, .3, 0, .6), cut('hood', head, 0, .03, 0, .34)], bag = cut('pack', torso, 0, .3, .1, .7);
    sides.forEach(({ arm, leg }, i) => meshes.push(cut(i ? 'arm1' : 'arm0', arm, 0, -.1, 0, UPPER_ARM + FOREARM + .2), cut(i ? 'leg1' : 'leg0', leg, 0, -.1, 0, 1.15)));
    // Whoever hides the jacket for a camera inside it does so by the torso's layers.
    meshes[0].layers = bag.layers = torso.layers; bag.visible = pack;
    const hidden = new THREE.MeshBasicMaterial({ visible: false });
    for (const part of [torso, head, ...sides.flatMap(s => [s.arm, s.elbow, s.leg, s.calf, s.foot])]) part.material = hidden;
    worn = { material, skeleton, meshes: [...meshes, bag], pack: bag, hidden };
    done?.(material); root.userData.dressed = true;
  }
  if (ready) dress(ready); else void loadHikerSkin()?.then(dress);
  return {
    pack(value: boolean) { pack = value; if (worn) worn.pack.visible = value; },
    opacity(value: number) { opacity = value; if (worn) worn.material.opacity = value; },
    dispose() {
      gone = true; if (!worn) return;
      // Geometry holds only an index of its own; the shared vertex buffers stay for the next hiker.
      for (const m of worn.meshes) { m.removeFromParent(); m.geometry.dispose(); }
      worn.material.dispose(); worn.hidden.dispose(); worn.skeleton.dispose(); worn = undefined;
    },
  };
}
