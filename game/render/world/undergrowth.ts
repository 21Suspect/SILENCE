import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SimplifyModifier } from 'three/addons/modifiers/SimplifyModifier.js';
import { WORLD_RADIUS, biomeAt, noise, structureClearance } from '../../sim/world/world';
import { createEcology, type Flora, type GrownPlant } from '../../sim/world/ecology';
import type { LayoutCell, LayoutTree } from '../../sim/world/placement';
import { createVegetationBatcher, type VegetationBatchDefinition } from './vegetation-batches';
import { createSlice, runSlice, runToEnd, type Slice } from '../../core/time-slice';
import { perfOn } from '../../core/perf-flags';
import { INSTANCE_CULL_HEADER, instanceCullGLSL, instanceCullSwitch } from './instance-cull';
import { foliageLite } from './foliage-shading';
import { lodDitherGLSL } from './lod-dither';
import { coastDistance, beachWidth } from '../../sim/world/coastal-geography';
import { WORLD_V2 } from '../../sim/world/world-flags';

type Plant = {
  x: number; y: number; z: number; sx: number; sz: number;
  sine: number; cosine: number; size: number; stretch: number; tint: number; kind: number; dry: number; soilR:number; soilG:number; soilB:number;
};
type GroundCover = { fine: Plant[]; tussock: Plant[]; ivy: Plant[]; rosette: Plant[]; meadow: Plant[] };
/** `variants`: a level whose variants are one draw (mergeVariants), the variant a plant's own; `parts` its variants as they were. */
type Batch = VegetationBatchDefinition & {
  variants?: number; parts?: Batch[];
  reach?: { radius:number; wind:number; brush:number; centerY:number; halfY:number };
};

function hash(x: number, z: number, salt = 0) {
  let n = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(salt, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

const smooth01 = (x: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function patch(x: number, z: number) {
  return .5 + Math.sin(x * .17 + Math.sin(z * .11) * 1.9) * .23 + Math.cos(z * .21 - x * .073) * .19;
}

/**
 * A lighter copy of a mesh for far away: every point is snapped to a grid and points sharing a cell become one, so
 * triangles smaller than a cell vanish. The cell is grown until at most `keep` of the triangles are left. It works on
 * meshes of loose cards (leaves, fronds), where collapsing edges one at a time cannot get far.
 */
function gridSimplify(source: THREE.BufferGeometry, keep: number) {
  const geometry = source.index ? source : mergeVertices(source), position = geometry.attributes.position, index = geometry.index!;
  geometry.computeBoundingBox();
  const size = geometry.boundingBox!.getSize(new THREE.Vector3()), names = Object.keys(geometry.attributes), target = index.count / 3 * keep;
  let best: { remap: Int32Array; firsts: number[]; triangles: number[] } | undefined;
  for (let cell = Math.max(size.x, size.y, size.z) / 96; ; cell *= 1.25) {
    const cells = new Map<string, number>(), remap = new Int32Array(position.count), firsts: number[] = [], triangles: number[] = [];
    for (let i = 0; i < position.count; i++) {
      const key = `${Math.round(position.getX(i) / cell)},${Math.round(position.getY(i) / cell)},${Math.round(position.getZ(i) / cell)}`;
      let at = cells.get(key); if (at === undefined) { at = firsts.length; cells.set(key, at); firsts.push(i); }
      remap[i] = at;
    }
    for (let i = 0; i < index.count; i += 3) {
      const a = remap[index.getX(i)], b = remap[index.getX(i + 1)], c = remap[index.getX(i + 2)];
      if (a !== b && b !== c && a !== c) triangles.push(a, b, c);
    }
    best = { remap, firsts, triangles };
    if (triangles.length / 3 <= target || cell > Math.max(size.x, size.y, size.z) / 6) break;
  }
  const result = new THREE.BufferGeometry();
  for (const name of names) {
    const from = geometry.attributes[name], array = new (from.array.constructor as Float32ArrayConstructor)(best.firsts.length * from.itemSize);
    for (let i = 0; i < best.firsts.length; i++) for (let k = 0; k < from.itemSize; k++) array[i * from.itemSize + k] = from.array[best.firsts[i] * from.itemSize + k];
    result.setAttribute(name, new THREE.BufferAttribute(array, from.itemSize, from.normalized));
  }
  result.setIndex(best.triangles);
  return result;
}

function grassPatch(variant: number, blades=32, segments=3, widthScale=1) {
  const vertices: number[] = [], uvs: number[] = [], indices: number[] = [];
  // Exact photographed blade regions in the Grass Medium 02 atlas (glTF V points down).
  const regions = [
    [.012, .198, .012, .988], [.145, .290, .165, .865],
    [.345, .448, .127, .738], [.855, .998, .010, .995],
  ];
  for (let blade = 0; blade < blades; blade++) {
    const random = (salt: number) => hash(blade, variant, salt);
    const angle = random(304) * Math.PI * 2;
    const rootAngle = blade * 2.399963 + variant;
    const radius = Math.sqrt(random(305)) * .043;
    const x = Math.cos(rootAngle) * radius, z = Math.sin(rootAngle) * radius;
    const height = .052 + random(306) * .038;
    const width = (.013 + random(307) * .011)*widthScale;
    const bend = .022 + random(308) * .061;
    const region = regions[(blade + variant) % regions.length];
    const start = vertices.length / 3;
    for (let segment = 0; segment <= segments; segment++) {
      const t = segment / segments;
      const px = x + Math.cos(angle) * bend * t * t;
      const pz = z + Math.sin(angle) * bend * t * t;
      const py = .006 + height * t - height * .12 * Math.pow(t, 5);
      for (const side of [-1, 1]) {
        vertices.push(px - Math.sin(angle) * width * side * .5, py, pz + Math.cos(angle) * width * side * .5);
        uvs.push(side < 0 ? region[0] : region[1], region[3] + (region[2] - region[3]) * t);
      }
      if (segment < segments) {
        const a = start + segment * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  return geometry;
}

/**
 * A patch of the leafy carpet: single leaves from an ambientCG leaf atlas (CC0), each a card bent once along its length.
 * `regions` are the leaves' rectangles in the atlas at 2048 px wide (x, y, width, height, measured from the opacity map). Ivy leaves
 * lie scattered and nearly flat over a disc; rosette leaves arch out from one centre. 4 triangles a leaf, so a patch of
 * 14 leaves is 56: cheap enough to carpet the floor near the player, where the ground texture alone reads flat.
 */
const IVY_LEAVES = [[92, 1420, 790, 603], [103, 33, 676, 636], [130, 756, 700, 633], [1211, 1415, 630, 586], [1283, 809, 580, 496], [1271, 109, 517, 539]];
const ROSETTE_LEAVES = [[1191, 79, 326, 879], [1692, 74, 245, 869], [85, 104, 218, 803], [456, 134, 211, 768], [853, 133, 198, 798]];
function leafPatch(variant: number, rosette: boolean, leaves: number, grow = 1) {
  const regions = rosette ? ROSETTE_LEAVES : IVY_LEAVES, vertices: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (let leaf = 0; leaf < leaves; leaf++) {
    const random = (salt: number) => hash(leaf + variant * 97, rosette ? 7 : 3, salt);
    const [rx, ry, rw, rh] = regions[(leaf + variant) % regions.length];
    // The rosette atlas is half as tall as it is wide (2048 x 1024 where the rectangles were measured, packed at 1024 x 512):
    // over 2048 its leaves showed only their top halves, stretched twice as long.
    const tall = rosette ? 1024 : 2048;
    const u0 = rx / 2048, u1 = (rx + rw) / 2048, vBase = 1 - (ry + rh) / tall, vTip = 1 - ry / tall;
    // Ivy: 6 to 10 cm leaves over a 17 cm disc, close to the ground; rosette: 11 to 19 cm leaves from the middle.
    const length = (rosette ? .11 + random(1) * .08 : .06 + random(1) * .04) * grow, width = length * rw / rh;
    const yaw = rosette ? leaf * 2.399963 + variant + random(2) * .4 : random(2) * Math.PI * 2;
    const reach = rosette ? random(3) * .015 : Math.sqrt(random(3)) * .19;
    const bx = Math.cos(yaw + (rosette ? 0 : random(4) * 6.283)) * reach, bz = Math.sin(yaw + (rosette ? 0 : random(4) * 6.283)) * reach;
    const by = rosette ? .004 : .004 + random(5) * .02;
    const pitch = rosette ? .5 + random(6) * .5 : .12 + random(6) * .4, droop = rosette ? .5 + random(7) * .4 : .15 + random(7) * .2;
    const dx = Math.cos(yaw), dz = Math.sin(yaw), sx = -dz, sz = dx;
    const start = vertices.length / 3;
    for (let row = 0; row <= 2; row++) {
      const t = row / 2, angle = pitch - droop * t * t;
      // Along the leaf: out by cos and up by sin of its angle, the angle falling toward the tip as it arches over.
      const along = length * t, lift = Math.sin(pitch) * along - droop * length * t * t * t * .5;
      const out = Math.cos(angle) * along;
      for (const side of [-1, 1]) {
        vertices.push(bx + dx * out + sx * width * .5 * side, by + Math.max(-.002, lift), bz + dz * out + sz * width * .5 * side);
        uvs.push(side < 0 ? u0 : u1, vBase + (vTip - vBase) * t);
      }
      if (row < 2) { const a = start + row * 2; indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  return geometry;
}

/**
 * A clump of tall, lush grass: blades cut from ambientCG Foliage001 (CC0; eight long deep-green blades photographed flat,
 * rectangles measured from the opacity map), each a strip bent outward and over. 20 to 45 cm tall, about 30 cm across.
 * Near: 28 blades in 3 segments (168 triangles); further out fewer, wider blades.
 */
const MEADOW_BLADES = [[307, 117, 67, 1742], [75, 188, 112, 1671], [1106, 230, 71, 1637], [695, 193, 75, 1657], [847, 201, 156, 1656], [1494, 223, 105, 1638], [426, 161, 171, 1696], [1293, 289, 139, 1575]];
function meadowPatch(variant: number, blades: number, segments: number, widen = 1) {
  const vertices: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (let blade = 0; blade < blades; blade++) {
    const random = (salt: number) => hash(blade, variant + 40, salt);
    const [rx, ry, rw, rh] = MEADOW_BLADES[(blade * 3 + variant) % MEADOW_BLADES.length];
    const u0 = rx / 2048, u1 = (rx + rw) / 2048, vBase = 1 - (ry + rh) / 2048, vTip = 1 - ry / 2048;
    const lean = random(1) * Math.PI * 2, rootAngle = blade * 2.399963 + variant, radius = Math.sqrt(random(2)) * .17;
    const x = Math.cos(rootAngle) * radius, z = Math.sin(rootAngle) * radius;
    // Taller in the middle of the clump, shorter and more bent at its rim.
    // Each blade leans away from the clump's middle, so neighbouring clumps' blades interleave into one sward.
    const height = (.14 + random(3) * random(3) * .34) * (1 - radius * 1.6), width = (.007 + random(4) * .007) * widen, bend = .04 + random(5) * .12 + radius * .5;
    const start = vertices.length / 3;
    for (let segment = 0; segment <= segments; segment++) {
      const t = segment / segments;
      const out = Math.atan2(z, x) * .7 + lean * .3, px = x + Math.cos(out) * bend * t * t, pz = z + Math.sin(out) * bend * t * t, py = .004 + height * t - height * .18 * t * t * t;
      for (const side of [-1, 1]) {
        vertices.push(px - Math.sin(lean) * width * side, py, pz + Math.cos(lean) * width * side);
        uvs.push(side < 0 ? u0 : u1, vBase + (vTip - vBase) * t);
      }
      if (segment < segments) { const a = start + segment * 2; indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  return geometry;
}

/** Photographed botanical textures, original UVs, and a terrain-rooted streaming understory. */
export function createUndergrowth(
  scene: THREE.Scene,
  heightAt: (x: number, z: number) => number,
  exclusion: (x: number, z: number) => number,
  /** The forest layout's 32 m cells (trees, rocks, logs, stumps): the plants grow round them. */
  layoutCell: (cx: number, cz: number) => LayoutCell,
  rootEdge: (tree: LayoutTree, angle: number) => number,
  staged = false,
) {
  const group = new THREE.Group();
  group.name = 'Photographic forest understory';
  scene.add(group);
  const textureSet = new Set<THREE.Texture>();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.MeshStandardMaterial[] = [];
  const fine: Batch[] = [], midFine: Batch[] = [], farFine: Batch[] = [], tussocks: Batch[] = [], farTussocks: Batch[] = [], ferns: Batch[] = [], farFerns: Batch[] = [];
  // The leafy carpet, three detail levels each like the fine grass: [near, mid, far].
  const ivy: Batch[][] = [[], [], []], rosettes: Batch[][] = [[], [], []], meadow: Batch[][] = [[], [], []];
  const groundCover = new Map<string, GroundCover>();
  // Two copies of the ring of plants. One is on screen while the other is rebuilt a few milliseconds per frame (game/core/time-slice.ts), and
  // they swap when it is whole; rebuilt in one go, the ring cost 8 to 60 ms every 4 m of walking.
  const buffers = [new THREE.Group(), new THREE.Group()];
  buffers[1].visible = false; group.add(buffers[0], buffers[1]);
  const cullPlants = perfOn('plantCull');
  const sharePrograms = perfOn('plantPrograms');
  const leanPayload = perfOn('forestPayload');
  const options = { shareStatic: perfOn('vegetationShare'), merge: () => cullPlants };
  const batchers = [createVegetationBatcher(buffers[0], undefined, options), createVegetationBatcher(buffers[1], undefined, options)];
  let shown = 0, target = 0, vegetation = batchers[0], job: Generator<void, void, void> | undefined;
  const playSlice = createSlice(3), startupSlice = createSlice(15), warmSlice = createSlice(1.5);
  let definitionSerial = 0;
  const timeUniform = { value: 0 };
  const eyeUniform = { value: new THREE.Vector3(0, 2, 12) };
  const CELL = 6.4;
  const GRASS_RANGE = 33, TUSSOCK_RANGE=20, FERN_RANGE = 48, CARPET_RANGE = 26, MEADOW_RANGE = 33;
  const STREAM_STEP=3.5, STREAM_BUFFER=4.5, FERN_LOD_START=12, FERN_LOD_END=16, TUSSOCK_LOD=[6,9] as const;
  const warmCells: {cx:number;cz:number;key:string;distance2:number}[] = [];
  const lastPosition = new THREE.Vector3(Infinity, 0, Infinity);
  let disposed = false, loaded = false, failed = false;
  // Where every fern, tussock, shrub, herb and celandine grows, and how dense the short grass is: game/sim/world/ecology.ts.
  const ecology = createEcology({ heightAt, exclusion, biomeAt, layoutCell, radius: WORLD_RADIUS }, CELL);

  const trackedTexture = (texture: THREE.Texture) => {
    texture.anisotropy = 8;
    textureSet.add(texture);
    return texture;
  };
  /** `fernLOD` makes this one half of a pair that dissolve into each other across `band` metres from the eye. */
  /** `rootShade`: darken the lowest few centimetres toward the soil (grass blade bases). Not for leaves lying on the ground,
   * which are all within those centimetres. */
  function prepareMaterial(source: THREE.MeshStandardMaterial, alpha: THREE.Texture, distance: number, breeze: number, fernLOD?:'near'|'far', band: readonly [number, number] = [FERN_LOD_START, FERN_LOD_END], rootShade = true) {
    const material = source.clone();
    const reflected=distance!==GRASS_RANGE, ditherRange={value:false};
    // The species and their two detail levels differ in four numbers and the
    // side of the dither band. Reuse the compiled lighting program for all of them.
    const shape = new THREE.Vector4(distance, breeze, band[0], band[1]);
    const far = sharePrograms ? 'uPlantFar' : fernLOD === 'far' ? 'true' : 'false';
    // Albedo photographed in daylight must not be emitted again as light.
    // The previous emissive copy bypassed tree shadows and made every tuft glow.
    material.color.set(0xfaf5e2);
    material.emissiveMap = null;
    material.emissive.set(0x000000);
    material.emissiveIntensity = 0;
    material.transparent = false;
    material.alphaMap = alpha;
    material.alphaTest = .43;
    material.alphaToCoverage = true;
    material.alphaHash = reflected;
    if(reflected)material.onBeforeRender=renderer=>{ditherRange.value=(renderer.getRenderTarget()?.samples??0)<2;};
    material.side = THREE.DoubleSide;
    material.depthWrite = true;
    material.roughness = .92;
    material.metalness = 0;
    // The packed roughness map is also bound as metalness in the source files.
    // The shader would sample it a second time and multiply the result by zero.
    if (leanPayload) material.metalnessMap = null;
    material.normalScale.set(.55, .55);
    // Every map uses the unmodified source mesh UVs; the separate mask shares glTF orientation.
    for (const value of Object.values(material)) if (value instanceof THREE.Texture) trackedTexture(value);
    material.onBeforeCompile = shader => {
      shader.uniforms.uUnderstoryTime = timeUniform;
      shader.uniforms.uUnderstoryEye = eyeUniform;shader.uniforms.uInstanceCull = instanceCullSwitch;
      if(reflected)shader.uniforms.uUnderstoryDither=ditherRange;
      if (sharePrograms) {
        shader.uniforms.uPlantShape = { value: shape };
        if (fernLOD) shader.uniforms.uPlantFar = { value: fernLOD === 'far' };
      }
      const fernVarying=fernLOD?'varying float vFernBlend;' + (sharePrograms ? 'uniform bool uPlantFar;' : ''):'';
      const range = sharePrograms ? 'uPlantShape.x' : distance.toFixed(1);
      const wind = sharePrograms ? 'uPlantShape.y' : breeze.toFixed(3);
      const bandEdges = sharePrograms ? 'uPlantShape.z,uPlantShape.w' : `${band[0].toFixed(1)},${band[1].toFixed(1)}`;
      shader.vertexShader = `
        uniform float uUnderstoryTime;
        uniform vec3 uUnderstoryEye;
        ${sharePrograms ? 'uniform vec4 uPlantShape;' : ''}
        ${INSTANCE_CULL_HEADER}
        attribute vec2 plantSlope;
        attribute vec3 plantSoil;
        varying vec3 vPlantSoil;
        varying float vPlantRootShade;
        varying float vPlantFade;
        ${fernVarying}
        ${shader.vertexShader}
      `.replace(/void main\s*\(\s*\)\s*\{/,`void main(){
        #ifdef USE_INSTANCING
          vec2 awayFromPlayer=instanceMatrix[3].xz-uUnderstoryEye.xz;
          float distanceFromEye=length(awayFromPlayer);
          vPlantFade=1.-smoothstep(${range}-7.,${range},distanceFromEye);
          ${fernLOD?`vFernBlend=smoothstep(${bandEdges},distanceFromEye);`:''}
          if(vPlantFade<=0.${fernLOD?`||(${far}?vFernBlend<=0.:vFernBlend>=1.)`:''}){
            gl_Position=vec4(2.,2.,2.,1.);return;
          }
        #endif
        // A plant or patch is under 1.6 m tall and within about a metre of its root at its own scale.
        ${instanceCullGLSL(-.1,1.6,1.2)}
      `).replace('#include <begin_vertex>', `
        #include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 plantRoot = instanceMatrix[3].xyz;
          float plantScaleY = max(.01, length(instanceMatrix[1].xyz));
          vec3 acrossGround = mat3(instanceMatrix) * transformed;
          // Each root follows the actual local ground plane, including the river banks.
          transformed.y += dot(acrossGround.xz, plantSlope) / plantScaleY;
          float h = max(0., position.y);
          float wind = sin(uUnderstoryTime*.77 + plantRoot.x*.27 + plantRoot.z*.19);
          float flutter = sin(uUnderstoryTime*2.3 + plantRoot.x*.71 + h*19.);
          transformed.x += (wind*.7 + flutter*.15) * h*h * ${wind};
          transformed.z += cos(uUnderstoryTime*.59 + plantRoot.z*.34) * h*h * ${wind}*.35;
          float brush=1.-smoothstep(.2,.8,distanceFromEye);
          vec3 pushWorld=vec3(awayFromPlayer.x,0.,awayFromPlayer.y)/max(distanceFromEye,.08)*h*plantScaleY*.72*brush;
          mat3 plantBasis=mat3(instanceMatrix);
          vec3 inverseScale=vec3(dot(plantBasis[0],plantBasis[0]),dot(plantBasis[1],plantBasis[1]),dot(plantBasis[2],plantBasis[2]));
          transformed+=transpose(plantBasis)*pushWorld/max(inverseScale,vec3(.001));
          transformed.y-=h*.32*brush;

          vPlantRootShade = ${rootShade?'smoothstep(.008,.13,h*plantScaleY)':'1.'};
          vPlantSoil = plantSoil;
        #else
          vPlantFade=1.; vPlantRootShade=1.; vPlantSoil=vec3(.08,.07,.025);
          ${fernLOD?`vFernBlend=${far}?1.:0.;`:''}
        #endif
      `);
      shader.fragmentShader = `varying vec3 vPlantSoil; varying float vPlantRootShade; varying float vPlantFade; ${fernVarying}${reflected?'uniform bool uUnderstoryDither;':''}\n${lodDitherGLSL}\n${shader.fragmentShader}`
        .replace('#include <alphatest_fragment>', `
          // MSAA coverage smooths the photographed leaf edges. The distance fade is the complementary dither every hand-over uses
          // (lod-dither.ts): past it each plant goes on as its own impostor (far-plants.ts), which takes exactly the pixels this
          // gives up. Faded by coverage instead, the two overlapped and mid-band a quarter of the ground cover was missing.
          float alphaWidth=max(fwidth(diffuseColor.a),.0001);
          diffuseColor.a=smoothstep(alphaTest-alphaWidth,alphaTest+alphaWidth,diffuseColor.a);
          if(diffuseColor.a<.003||lodFadeDiscard(1.,vPlantFade))discard;
        `)
        .replace('#include <alphahash_fragment>', reflected?`
          ${fernLOD?`if(vFernBlend>0.&&vFernBlend<1.&&((getAlphaHashThreshold(vPosition)<vFernBlend)!=${far}))discard;`:''}
          if(uUnderstoryDither&&vPlantFade<1.&&vPlantFade<getAlphaHashThreshold(vPosition))discard;
        `:'')
        .replace('#include <color_fragment>', `
          #include <color_fragment>
          // Root color shares the damp litter palette rather than exposing a
          // bright card edge. Texture/color variation returns along each blade.
          diffuseColor.rgb=mix(vPlantSoil*.55,diffuseColor.rgb,vPlantRootShade);
        `)
        .replace('#include <lights_physical_pars_fragment>', `
          #include <lights_physical_pars_fragment>
          // Thin leaves transmit a little DIRECT light from behind. Three has
          // already applied the directional shadow to directLight.color here,
          // so transmission vanishes inside tree shadows, unlike emission.
          void RE_Direct_Plant(const in IncidentLight directLight,const in vec3 geometryPosition,const in vec3 geometryNormal,const in vec3 geometryViewDir,const in vec3 geometryClearcoatNormal,const in PhysicalMaterial material,inout ReflectedLight reflectedLight){
            RE_Direct_Physical(directLight,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
            float backlight=max(0.,dot(-geometryNormal,directLight.direction));
            reflectedLight.directDiffuse+=material.diffuseColor*directLight.color*backlight*.105*vPlantRootShade;
          }
          #undef RE_Direct
          #define RE_Direct RE_Direct_Plant
        `);
      foliageLite(shader);
    };
    material.customProgramCacheKey = () => sharePrograms
      ? `silence-understory-shared-v1-${reflected}-${!!fernLOD}-${rootShade}`
      : `silence-understory-streamed-v2-${distance}-${breeze}-${fernLOD??''}-${band[0]}-${band[1]}-${rootShade}`;
    materials.push(material);
    return material;
  }

  /** `cast`: the plant casts a sun shadow (its alpha cut out, as three.js does for alpha-tested materials). Only the near copies
   * cast: within the 12 to 20 m their bands reach, a fern's or shrub's shadow on the moss is what sits it in the floor. */
  function batch(geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial, capacity: number, layer?: number, name = 'Understory vegetation', cast = false, breeze?: number): Batch {
    geometry.computeBoundingSphere();
    const slopes = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
    slopes.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('plantSlope', slopes);
    const soil=new THREE.InstancedBufferAttribute(new Float32Array(capacity*3),3);soil.setUsage(THREE.DynamicDrawUsage);geometry.setAttribute('plantSoil',soil);
    geometries.push(geometry);
    const b: Batch = {id:`undergrowth-${definitionSerial++}`,geometry,material,capacity,layer,name,radius:2,spatial:false,castShadow:cast};
    // Test the scanned plants individually. A fern has over a thousand triangles,
    // whereas testing every patch of fine grass would cost more than it saves.
    if (breeze !== undefined && cullPlants) {
      let radius2 = 0, top = 0, bottom = 0;
      const p = geometry.getAttribute('position');
      for (let i=0;i<p.count;i++) {
        radius2 = Math.max(radius2, p.getX(i)**2 + p.getZ(i)**2);
        top = Math.max(top, p.getY(i)); bottom = Math.min(bottom, p.getY(i));
      }
      // Wind travels at most hypot(.85,.35) * breeze * height², and a passing player can brush tips away.
      b.reach = {radius: Math.sqrt(radius2), wind: breeze * top * top, brush: top * .72, centerY: (top+bottom)*.5, halfY: (top-bottom)*.5};
      b.cullMembers = true;
    }
    return b;
  }

  /**
   * The four variants of one level of a grown patch (short grass, swards, ivy, rosettes) as one draw instead of four: they share
   * their triangles (the same blades or leaves in the same order, only placed differently), so one index buffer serves all four and
   * each vertex reads its own variant's point, normal and uv from a small float texture, by the plant's variant (plantVariant) and
   * gl_VertexID. 48 of the main view's draws were these, at most a few hundred instances each. Undefined when the variants'
   * triangles differ (nothing to share).
   */
  function mergeVariants(list: Batch[]): Batch | undefined {
    const first = list[0].geometry, count = first.getAttribute('position').count, indices = first.index;
    if (list.length < 2 || !indices || list.some(b => b.geometry.getAttribute('position').count !== count || b.geometry.index?.count !== indices.count || !b.geometry.getAttribute('normal') || !b.geometry.getAttribute('uv'))) return;
    for (const b of list) for (let i = 0; i < indices.count; i++) if (b.geometry.index!.getX(i) !== indices.getX(i)) return;
    // Two texels a vertex: (x, y, z, u) and (normal, v); variant after variant.
    const width = 1024, height = Math.ceil(list.length * count * 2 / width), data = new Float32Array(width * height * 4);
    list.forEach((b, v) => {
      const p = b.geometry.getAttribute('position'), n = b.geometry.getAttribute('normal'), uv = b.geometry.getAttribute('uv');
      for (let i = 0; i < count; i++) data.set([p.getX(i), p.getY(i), p.getZ(i), uv.getX(i), n.getX(i), n.getY(i), n.getZ(i), uv.getY(i)], (v * count + i) * 8);
    });
    const vertices = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
    vertices.needsUpdate = true; textureSet.add(vertices);
    // Variant 0's own buffers stand in for the attributes three.js expects (bounds, counts); the shader reads none of them.
    const geometry = new THREE.BufferGeometry(), capacity = list.reduce((sum, b) => sum + b.capacity, 0);
    geometry.setIndex(indices.clone());
    for (const name of ['position', 'normal', 'uv']) geometry.setAttribute(name, first.getAttribute(name).clone());
    for (const [name, size] of [['plantSlope', 2], ['plantSoil', 3], ['plantVariant', 1]] as const) geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(THREE.DynamicDrawUsage));
    const patch = (shader: THREE.WebGLProgramParametersWithUniforms) => {
      shader.uniforms.uPlantVertices = { value: vertices }; shader.uniforms.uPlantVertexCount = { value: count };
      shader.vertexShader = `uniform highp sampler2D uPlantVertices;uniform int uPlantVertexCount;attribute float plantVariant;vec3 plantPosition,plantNormal;vec2 plantUv;\n${shader.vertexShader}`
        // After the fade and frustum early-outs (prepareMaterial), before the first read of the vertex.
        .replace('#include <uv_vertex>', `{int t=(int(plantVariant+.5)*uPlantVertexCount+gl_VertexID)*2,w=textureSize(uPlantVertices,0).x;
          vec4 a=texelFetch(uPlantVertices,ivec2(t%w,t/w),0),b=texelFetch(uPlantVertices,ivec2((t+1)%w,(t+1)/w),0);
          plantPosition=a.xyz;plantNormal=b.xyz;plantUv=vec2(a.w,b.w);}
        #define uv plantUv
        #include <uv_vertex>
        #undef uv`)
        .replace('#include <beginnormal_vertex>', '#define normal plantNormal\n#include <beginnormal_vertex>\n#undef normal')
        .replace('#include <begin_vertex>', '#define position plantPosition\n#include <begin_vertex>\n#undef position')
        .replace('max(0., position.y)', 'max(0., plantPosition.y)');
    };
    const source = list[0].material as THREE.MeshStandardMaterial, material = source.clone();
    material.onBeforeRender = source.onBeforeRender;
    material.onBeforeCompile = (shader, renderer) => { source.onBeforeCompile(shader, renderer); patch(shader); };
    material.customProgramCacheKey = () => `${source.customProgramCacheKey()}-variants`;
    materials.push(material); geometries.push(geometry);
    const merged: Batch = { ...list[0], id: `undergrowth-${definitionSerial++}`, geometry, material, capacity, variants: list.length, parts: list };
    if (list[0].castShadow) {
      // The shadow pass draws the same variants (three.js gives this material the sprays' alpha map, cut-off and side).
      const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      depth.onBeforeCompile = patch; depth.customProgramCacheKey = () => 'silence-plant-variants-depth';
      merged.customDepthMaterial = depth; materials.push(depth as unknown as THREE.MeshStandardMaterial);
    }
    return merged;
  }

  const loader = new GLTFLoader();
  const textureLoader = new THREE.TextureLoader();
  async function source(asset: string, file = `${asset}.gltf`) {
    const [gltf, alpha] = await Promise.all([
      loader.loadAsync(`/plantassets/${asset}/${file}`),
      textureLoader.loadAsync(`/plantassets/${asset}/alpha.png`),
    ]);
    alpha.flipY = false; trackedTexture(alpha);
    const meshes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
    gltf.scene.traverse(object => {
      if (object instanceof THREE.Mesh) {
        meshes.push(object as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>);
        const material = object.material as THREE.MeshStandardMaterial;
        for (const value of Object.values(material)) if (value instanceof THREE.Texture) trackedTexture(value);
      }
    });
    // By name: the built GLBs (tools/assets/plants/build.py) hold one plant per mesh, a, b, c...
    meshes.sort((a, b) => a.name.localeCompare(b.name));
    return { gltf, alpha, meshes };
  }
  // The carpet's leaf atlases (ambientCG LeafSet017 ivy and LeafSet020 rosette leaves, CC0), packed by hand into
  // public/plantassets/{ivy,rosette}_leaves: colour, alpha, OpenGL normal.
  const leafTexture = (folder: string, file: string, srgb = false) => textureLoader.loadAsync(`/plantassets/${folder}/${file}`).then(t => {
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return trackedTexture(t);
  });
  const leafSet = (folder: string) => Promise.all([leafTexture(folder, 'color.jpg', true), leafTexture(folder, 'alpha.png'), leafTexture(folder, 'normal.jpg')])
    .then(([color, alpha, normal]) => ({ color, alpha, normal }));
  async function fineGrassSource() {
    const asset = 'grass_medium_02';
    if (!leanPayload) {
      const { meshes, alpha } = await source(asset);
      for (const mesh of meshes) mesh.geometry.dispose();
      return { material: meshes[0].material, alpha };
    }
    // grassPatch generates all three geometry levels. The five original meshes
    // and their 272 KB buffer never enter the scene. Keep the glTF's UV origin,
    // repeat sampler and full-resolution maps, including the roughness channel.
    const [map, normalMap, roughnessMap, alpha] = await Promise.all([
      leafTexture(asset, `textures/${asset}_diff_1k.jpg`, true),
      leafTexture(asset, `textures/${asset}_nor_gl_1k.jpg`),
      leafTexture(asset, `textures/${asset}_arm_1k.jpg`),
      leafTexture(asset, 'alpha.png'),
    ]);
    for (const texture of [map, normalMap, roughnessMap]) {
      texture.flipY = false;
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    }
    alpha.flipY = false;
    const material = new THREE.MeshStandardMaterial({name: asset, map, normalMap, roughnessMap, side: THREE.DoubleSide});
    return { material, alpha };
  }
  let leafSets: { color: THREE.Texture; alpha: THREE.Texture; normal: THREE.Texture }[] = [];
  const leavesReady = Promise.all([leafSet('ivy_leaves'), leafSet('rosette_leaves'), leafSet('meadow_blades')]).then(sets => { leafSets = sets; });
  // The models and the separate leaf atlases have no dependencies on one another.
  const modelsReady = Promise.all([source('fern_02'), source('grass_medium_01', 'grass_medium_01.glb'),
    source('celandine_01', 'celandine_01.glb'), source('shrub_01', 'shrub_01.glb'), source('shrub_04', 'shrub_04.glb')]);
  const ready = Promise.all([leavesReady, modelsReady, fineGrassSource()]).then(([, sources, grass]) => {
    if (disposed) {
      grass.material.dispose();
      for (const { meshes } of sources) for (const mesh of meshes) { mesh.geometry.dispose(); mesh.material.dispose(); }
      for (const texture of textureSet) texture.dispose();
      return;
    }
    const [fern, lushGrass, celandine, herb, shrub] = sources;
    const fineMaterial = prepareMaterial(grass.material, grass.alpha, GRASS_RANGE, 1.4);
    grass.material.dispose();
    const leafMaterial = (set: typeof leafSets[number]) => {
      // No roughness map: the scans were shot fresh and glossy (ivy reads .3), and lying nearly flat they mirrored the bright
      // sky as grey-white flakes. Leaves on a forest floor carry a film of dust and damp; matte is right at this distance.
      const base = new THREE.MeshStandardMaterial({ map: set.color, normalMap: set.normal, side: THREE.DoubleSide });
      const material = prepareMaterial(base, set.alpha, CARPET_RANGE, .25, undefined, undefined, false);
      material.roughness = .82;
      base.dispose();
      return material;
    };
    const ivyMaterial = leafMaterial(leafSets[0]), rosetteMaterial = leafMaterial(leafSets[1]);
    // The tall grass keeps the root shading (its blade bases do meet the soil) and sways more.
    const meadowBase = new THREE.MeshStandardMaterial({ map: leafSets[2].color, normalMap: leafSets[2].normal, side: THREE.DoubleSide });
    const meadowMaterial = prepareMaterial(meadowBase, leafSets[2].alpha, MEADOW_RANGE, 1.1);
    meadowMaterial.roughness = .85; meadowBase.dispose();
    // The rosette scan is dandelion-bright (mean linear albedo .37/.45/.11 against the ivy's .15/.23/.10); in the forest's
    // shade it is the same kind of leaf, a little paler than ivy.
    // Both scans were shot fresh under studio light: ivy at linear .15/.23/.10, the rosette leaves dandelion-bright at
    // .37/.45/.11, both far greener than the ferns and moss round them. Taken down to a weathered forest-floor green: darker,
    // with green cut most so the leaves lose their neon cast (ivy to about .09/.11/.05).
    ivyMaterial.color.multiply(new THREE.Color(.6, .48, .5));
    rosetteMaterial.color.multiply(new THREE.Color(.42, .34, .38));
    // Tussocks are the deep green Grass Medium 01: the paler Medium 02 read as dry straw on the damp, mossy floor.
    const grassMaterial = prepareMaterial(lushGrass.meshes[0].material, lushGrass.alpha, TUSSOCK_RANGE, .6, 'near', TUSSOCK_LOD);
    const farGrassMaterial = prepareMaterial(lushGrass.meshes[0].material, lushGrass.alpha, TUSSOCK_RANGE, .6, 'far', TUSSOCK_LOD);
    const fernMaterial = prepareMaterial(fern.meshes[0].material, fern.alpha, FERN_RANGE, .17,'near');
    const farFernMaterial = prepareMaterial(fern.meshes[0].material, fern.alpha, FERN_RANGE, .17,'far');
    // One exposure/albedo scale across low grass and taller clumps prevents
    // identical atlas regions becoming abruptly brighter at a species/LOD edge.
    fernMaterial.color.set(0xf2f5d7);
    farFernMaterial.color.copy(fernMaterial.color);
    const simplifier = new SimplifyModifier();
    // Individually bowed blades retain exact photographs, veins, mottling, and alpha silhouettes.
    // A broad 32-blade cluster costs only 192 triangles and stays below 30cm after placement.
    for (let variant = 0; variant < 4; variant++) {
      fine.push(batch(grassPatch(variant), fineMaterial, 900, 2, 'Fine grass LOD'));
      // Fewer, larger leaves further out: the carpet keeps its cover as each leaf shrinks on screen.
      for (const [level, blades, segments, widen, capacity] of [[0, 36, 3, 1, 1400], [1, 20, 2, 1.4, 2600], [2, 11, 1, 2, 4200]] as const)
        // The swards cast sun shadows out to 18 m (their two nearer levels): the grass's own shade on the moss is what sets it in the
        // floor in sunlight, and AO alone darkens only at the blades' feet. Past 18 m the shadow is under a texel of the 72 m map.
        meadow[level].push(batch(meadowPatch(variant, blades, segments, widen), meadowMaterial, capacity, 2, 'Meadow grass', level < 2 && perfOn('grassShadows')));
      for (const [level, leaves, grow, capacity] of [[0, 22, 1, 900], [1, 13, 1.25, 1800], [2, 7, 1.6, 2400]] as const) {
        ivy[level].push(batch(leafPatch(variant, false, leaves, grow), ivyMaterial, capacity, 2, 'Ivy carpet'));
        rosettes[level].push(batch(leafPatch(variant, true, Math.max(3, Math.round(leaves * .55)), grow), rosetteMaterial, Math.round(capacity * .5), 2, 'Leaf rosettes'));
      }
      midFine.push(batch(grassPatch(variant,20,2,1.2),fineMaterial,1800, 2, 'Fine grass LOD'));
      farFine.push(batch(grassPatch(variant,16,1,1.65),fineMaterial,7200, 2, 'Fine grass LOD'));
    }
    if (perfOn('plantVariants')) for (const list of [fine, midFine, farFine, ...meadow, ...ivy, ...rosettes]) { const merged = mergeVariants(list); if (merged) list.splice(0, list.length, merged); }
    for (const mesh of lushGrass.meshes) {
      const geometry = mesh.geometry.clone();
      geometry.translate(0, .004, 0);
      tussocks.push(batch(geometry, grassMaterial, 480, undefined, 'Understory tussock', true, .6));
      // A scanned tussock is up to 1,660 triangles and some 900 stand within 20 m: over a million triangles, more than
      // every tree in view. Past a few metres it is drawn from a copy with about a quarter of them.
      farTussocks.push(batch(gridSimplify(geometry, .26), farGrassMaterial, 480, undefined, undefined, false, .6));
    }
    for (const sourceMesh of fern.meshes) {
      const geometry = sourceMesh.geometry.clone();
      // Stem bases intentionally sink by a few millimetres into the damp litter.
      geometry.translate(0, .01, 0);
      // Beyond 12 to 16 m a fern is drawn from this lighter copy, out to 48 m: some 1,700 of them at once. The edge
      // collapser gets stuck on these scans (each leaflet is its own island) and left up to 1,660 triangles a plant,
      // 2 million in all: the largest thing in the frame. Snapping the points to a coarse grid instead draws the same
      // frond outlines, which at that range are a few pixels wide, with about a fifth of the triangles.
      const lowDetail = perfOn('fernLod') ? gridSimplify(geometry, .2) : simplifier.modify(geometry, Math.floor(geometry.attributes.position.count * .66));
      ferns.push(batch(geometry, fernMaterial, 400, undefined, 'Understory fern', true, .17));
      farFerns.push(batch(lowDetail, farFernMaterial, 1400, undefined, undefined, false, .17));
    }
    // The other plants of the floor, each with a full copy near and a grid-simplified one further out that dissolve
    // into each other across `band`, like the ferns.
    const addSpecies = (name: string, from: typeof herb, flora: Flora, range: number, band: readonly [number, number], breeze: number, capacity: number) => {
      const near = prepareMaterial(from.meshes[0].material, from.alpha, range, breeze, 'near', band);
      const far = prepareMaterial(from.meshes[0].material, from.alpha, range, breeze, 'far', band);
      far.color.copy(near.color);
      const entry: Kind = { flora, range, band, near: [], far: [] };
      for (const mesh of from.meshes) {
        const geometry = mesh.geometry.clone();
        geometry.translate(0, -.006, 0);
        entry.near.push(batch(geometry, near, capacity, undefined, name, true, breeze));
        entry.far.push(batch(gridSimplify(geometry, .22), far, capacity * 2, undefined, `${name} distant`, false, breeze));
      }
      kinds.push(entry);
    };
    kinds.push({ flora: 'fern', near: ferns, far: farFerns, range: FERN_RANGE, band: [FERN_LOD_START, FERN_LOD_END] });
    kinds.push({ flora: 'tussock', near: tussocks, far: farTussocks, range: TUSSOCK_RANGE, band: TUSSOCK_LOD });
    addSpecies('Lesser celandine', celandine, 'celandine', 26, [8, 12], .5, 700);
    addSpecies('Woodland herbs', herb, 'herb', 34, [10, 14], .35, 300);
    addSpecies('Understory shrubs', shrub, 'shrub', 40, [12, 16], .22, 500);
    const sourceMaterials = new Set<THREE.Material>();
    for (const { meshes } of sources) for (const mesh of meshes) { mesh.geometry.dispose(); sourceMaterials.add(mesh.material); }
    sourceMaterials.forEach(material => material.dispose());
    loaded = true;
    group.userData.ready = true;
    lastPosition.set(Infinity, 0, Infinity);
  }).catch(error => {
    // Loading failures remain visible to diagnostics; they never create game HUD content.
    console.error('SILENCE: botanical assets could not be loaded.', error);
    group.userData.error = String(error);
    failed = true;
  });

  function makePlant(x: number, z: number, ix: number, iz: number, salt: number, kind: number, size: number, biome = biomeAt(x,z)): Plant {
    const y = heightAt(x, z),leaf=biome.grove+biome.heath*.55;
    const slopeX = (heightAt(x + .18, z) - heightAt(x - .18, z)) / .36;
    const slopeZ = (heightAt(x, z + .18) - heightAt(x, z - .18)) / .36;
    const yaw = hash(ix, iz, salt + 3) * Math.PI * 2;
    return {
      x, y: y - .012, z, sx: slopeX, sz: slopeZ, kind, size,
      sine:Math.sin(yaw),cosine:Math.cos(yaw),
      stretch: .75 + hash(ix, iz, salt + 7) * .58,
      tint: .77 + hash(ix, iz, salt + 11) * .32,
      dry:biome.heath*.83+biome.alpine*.45,
      soilR:.085*(1-leaf)+.091*leaf,soilG:.071*(1-leaf)+.061*leaf,soilB:.026*(1-leaf)+.023*leaf,
    };
  }
  // A cell of ground cover is 400 grass candidates and 35 tussocks: 3 ms on average and up to 27 ms near the coast and the POIs,
  // too much for one frame. It is built a row at a time and can stop between rows (see growGroundCover).
  const partialCover = new Map<string, { cell: GroundCover; row: number }>();
  function groundCoverRow(cx: number, cz: number, ax: number, cell: GroundCover) {
    for (let az = 0; az < 20; az++) {
      const ix = cx * 20 + ax, iz = cz * 20 + az;
      // Anywhere in its 32 cm square: a looser jitter left the clumps standing in visible rows.
      const x = (ix + hash(ix, iz, 1)) * .32;
      const z = (iz + hash(ix, iz, 2)) * .32;
      if (Math.hypot(x, z) > WORLD_RADIUS-55) continue;
      // Grass grows right up to a wall but never inside: the dunes below set aside the exclusion field, and the field's
      // footprint edge is soft, so the building's own rectangle is tested exactly (149 blades stood in the pumphouse).
      if (WORLD_V2 && structureClearance(x, z) < .08) continue;
      const dune = WORLD_V2 && coastDistance(x,z)>beachWidth(x,z)*.82 && coastDistance(x,z)<beachWidth(x,z)+18;
      const e = dune ? Math.min(.2,exclusion(x,z)) : exclusion(x, z);
      if (e > .91) continue;
      const cover = patch(x, z);
      const biome=biomeAt(x,z);
      // Short grass follows the ecology's grass field: light gaps, path margins and drier ground, none in the bare patches.
      const probability = (.30 + cover * .40) * (1 - Math.pow(e, 1.3) * .93) * (1-biome.alpine*.93) * (dune ? 1 : 1.2 * smooth01(ecology.grass(x, z), .22, .6));
      // The leafy carpet competes for the same spots (one roll for both): in colonies a few metres across, where the
      // ecology's carpet field says the floor is damp and shaded enough.
      const carpet = dune ? 0 : 1.6 * ecology.carpet(x, z) * smooth01(noise(x * .19 + 3, z * .19 - 9) * .7 + noise(x * .9 - 5, z * .9) * .3, .26, .52) * (1 - Math.pow(e, 1.3) * .95) * (1 - biome.alpine);
      // Tall grass grows in swards several metres across, nearly closed inside: where the grass field is strong, and
      // thinner under the crowns. Swards, short grass and carpet share one roll, so they meet without stacking.
      const sward = dune ? 0 : 1.5 * smooth01(ecology.grass(x, z), .06, .4) * smooth01(noise(x * .13 - 21, z * .13 + 6) * .75 + noise(x * .7 + 9, z * .7) * .25, .32, .55) * (1 - Math.pow(e, 1.3) * .95) * (1 - biome.alpine);
      const roll = hash(ix, iz, 5) * Math.max(1, probability + carpet + sward);
      if (roll >= probability + carpet && roll < probability + carpet + sward && !(Math.abs(x + 18) < 1.55 && Math.abs(z + 46) < 1.05)) {
        const plant = makePlant(x, z, ix, iz, 60, Math.floor(hash(ix, iz, 61) * 4), .8 + hash(ix, iz, 62) * .5, biome);
        if (Math.hypot(plant.sx, plant.sz) < .75) cell.meadow.push(plant);
        continue;
      }
      if (roll >= probability) {
        if (roll < probability + carpet && !(Math.abs(x + 18) < 1.55 && Math.abs(z + 46) < 1.05)) {
          // Rosettes in the lighter places, ivy in the deeper shade.
          const rosette = hash(ix, iz, 97) < .7 * smooth01(ecology.light(x, z), .35, .8);
          const plant = makePlant(x, z, ix, iz, 40, Math.floor(hash(ix, iz, 41) * 4), .85 + hash(ix, iz, 42) * .45, biome);
          if (Math.hypot(plant.sx, plant.sz) < .75) (rosette ? cell.rosette : cell.ivy).push(plant);
        }
        continue;
      }
      if (Math.abs(x + 18) < 1.55 && Math.abs(z + 46) < 1.05 && hash(ix, iz, 93) > .12) continue;
      const size = Math.min(3, (1.8 + hash(ix, iz, 8) * 1.8) * (.72 + cover * .48) * (1 - e * .42));
      const plant=makePlant(x,z,ix,iz,20,Math.floor(hash(ix,iz,14)*4),size*(dune?1.2:1),biome);
      if(dune){
        if(patch(x*.7+17,z*.7)<.42)continue;
        plant.dry=.85;plant.soilR=.34;plant.soilG=.27;plant.soilB=.17;
      }
      if(Math.hypot(plant.sx,plant.sz)<.75)cell.fine.push(plant);
    }
  }
  function tussockRow(cx: number, cz: number, cell: GroundCover) {
    for (let i = 0; i < 35; i++) {
      const x = (cx + hash(cx * 37 + i, cz, 101)) * CELL;
      const z = (cz + hash(cx, cz * 41 + i, 103)) * CELL;
      if (Math.hypot(x, z) > WORLD_RADIUS-55 || Math.hypot(x + 18, z + 46) < 2) continue;
      // Dune grass only: everywhere else the tussocks are grown with the other plants (growFlora).
      const dune = WORLD_V2 && coastDistance(x,z)>beachWidth(x,z)*.74 && coastDistance(x,z)<beachWidth(x,z)+14;
      if (!dune || structureClearance(x, z) < .3) continue;
      const e = Math.min(.25,exclusion(x,z)), p = patch(x, z);
      if (hash(cx * 39 + i, cz, 104) > (.3 + p * .57) * (1 - e) * (1-biomeAt(x,z).alpine*.91)) continue;
      const plant=makePlant(x,z,cx*59+i,cz,105,i%3,(dune?1.35:.9)+hash(cx*67+i,cz,107)*1.15);
      if(dune){plant.dry=.95;plant.soilR=.34;plant.soilG=.27;plant.soilB=.17;}
      if(Math.hypot(plant.sx,plant.sz)<.65)cell.tussock.push(plant);
    }
  }
  // The ecology leaves a gap for the whole root plate. Ivy and young tufts
  // occupy a few sheltered pockets against its actual outline. Each tree belongs
  // to a single 6.4 m patch, so the same pocket is never planted twice at a seam.
  function rootCover(cx: number, cz: number, cell: GroundCover) {
    const trees = layoutCell(Math.floor(cx / 5), Math.floor(cz / 5)).trees;
    for (const tree of trees) {
      if (Math.floor(tree.x / CELL) !== cx || Math.floor(tree.z / CELL) !== cz) continue;
      const seed = tree.seed, cover = hash(seed, 0, 318);
      if (cover < .2) continue;
      const side = tree.yaw + hash(seed, 0, 319) * 2.4;
      for (let i=0; i<Math.floor(3 + 6 * cover); i++) {
        const angle = side + (hash(seed, i, 320) - .5) * 1.8 + (i > 4 ? 2.75 : 0);
        const radius = rootEdge(tree, angle) + .05 + hash(seed, i, 321) * .32;
        const x = tree.x + Math.cos(angle) * radius, z = tree.z + Math.sin(angle) * radius;
        if (exclusion(x,z) > .58 || (WORLD_V2 && structureClearance(x,z) < .35)) continue;
        const tuft = i === 0 || (i === 5 && cover > .84);
        const size = (tuft ? .44 : .79) + hash(seed, i, 322) * .48;
        const plant = makePlant(x, z, seed, i, 325, Math.floor(hash(seed, i, 324) * (tuft ? 3 : 4)), size);
        if (Math.hypot(plant.sx, plant.sz) < .68) (tuft ? cell.tussock : cell.ivy).push(plant);
      }
    }
  }
  /** Builds rows of the cell until it is complete (returned) or `budget` is used up (undefined; call again to carry on). */
  function growGroundCover(cx: number, cz: number, key: string, budget?: Slice): GroundCover | undefined {
    let partial = partialCover.get(key);
    if (!partial) { partial = { cell: { fine: [], tussock: [], ivy: [], rosette: [], meadow: [] }, row: 0 }; partialCover.set(key, partial); }
    while (partial.row <= 20) {
      if (partial.row < 20) groundCoverRow(cx, cz, partial.row, partial.cell);
      else { tussockRow(cx, cz, partial.cell); rootCover(cx, cz, partial.cell); }
      partial.row++;
      if (partial.row <= 20 && budget?.over()) return undefined;
    }
    partialCover.delete(key); groundCover.set(key, partial.cell);
    return partial.cell;
  }
  const buildGroundCover = (cx: number, cz: number, key: string) => growGroundCover(cx, cz, key)!;
  /** The ferns, tussocks, shrubs, herbs and celandine of a cell, as game/sim/world/ecology.ts grows them, by plant. */
  type Kind = { flora: Flora; near: Batch[]; far: Batch[]; range: number; band: readonly [number, number] };
  const kinds: Kind[] = [];
  const floraCells = new Map<string, Map<Flora, Plant[]>>();
  function toPlant(g: GrownPlant): Plant | undefined {
    if (Math.hypot(g.x + 18, g.z + 46) < 2.1) return;
    const sx = (heightAt(g.x + .18, g.z) - heightAt(g.x - .18, g.z)) / .36, sz = (heightAt(g.x, g.z + .18) - heightAt(g.x, g.z - .18)) / .36;
    if (Math.hypot(sx, sz) > .6) return;
    const leaf = Math.min(1, g.leaf);
    return { x: g.x, y: heightAt(g.x, g.z) - .012, z: g.z, sx, sz, kind: g.variant, size: g.size, sine: Math.sin(g.yaw), cosine: Math.cos(g.yaw),
      stretch: .85 + .3 * (g.variant * 37 % 64) / 64, tint: g.tint, dry: g.dry,
      soilR: .085 * (1 - leaf) + .091 * leaf, soilG: .071 * (1 - leaf) + .061 * leaf, soilB: .026 * (1 - leaf) + .023 * leaf };
  }
  function growFlora(cx: number, cz: number, key: string) {
    const byFlora = new Map<Flora, Plant[]>();
    for (const g of ecology.grow(cx, cz)) {
      const plant = toPlant(g);
      // The ecology reads the exclusion from a coarse raster, which blurs a small hut's footprint away: test the building exactly.
      if (!plant || (WORLD_V2 && structureClearance(plant.x, plant.z) < .3)) continue;
      let list = byFlora.get(g.flora);
      if (!list) byFlora.set(g.flora, list = []);
      list.push(plant);
    }
    floraCells.set(key, byFlora);
    return byFlora;
  }
  const color=new THREE.Color();
  function place(plant:Plant,batches:Batch[],fineBlade=false){
    const b=batches[plant.kind%batches.length];
    const sx=plant.size,sy=plant.size*(fineBlade?Math.min(1.1,plant.stretch):plant.stretch);
    const r=b.reach;
    const handle=r?vegetation.allocate(b,plant.x,plant.z,(r.radius+r.wind)*sx+r.brush*sy+.02,plant.y+r.centerY*sy,
      r.halfY*sy+r.radius*sx*(Math.abs(plant.sx)+Math.abs(plant.sz))+.02):vegetation.allocate(b,plant.x,plant.z,2,plant.y);
    if(!handle)return;
    const i=handle.index,offset=i*16,a=handle.mesh.instanceMatrix.array;
    // Cached orientation and direct typed-array writes avoid quaternion/matrix
    // work for thousands of unchanged plants whenever the visible ring refreshes.
    a[offset]=plant.cosine*sx;a[offset+2]=-plant.sine*sx;
    a[offset+5]=sy;a[offset+8]=plant.sine*sx;a[offset+10]=plant.cosine*sx;
    a[offset+12]=plant.x;a[offset+13]=plant.y;a[offset+14]=plant.z;a[offset+15]=1;
    // Drier patches bleach towards straw. A few rust-coloured fronds and
    // alternating pale and dark tufts break up colonies of the same scan.
    const wear=plant.dry+.55*Math.max(0,plant.sine*2-1.42), warmth=(plant.stretch-1)*.52;
    color.setRGB(plant.tint*(1.06+warmth+wear*.39),plant.tint*(1.05-wear*.12),plant.tint*(.93-warmth*.35-wear*.21));handle.mesh.setColorAt(i,color);
    if(b.variants)(handle.mesh.geometry.getAttribute('plantVariant') as THREE.InstancedBufferAttribute).setX(i,plant.kind%b.variants);
    const slopes=handle.mesh.geometry.getAttribute('plantSlope') as THREE.InstancedBufferAttribute;
    const soil=handle.mesh.geometry.getAttribute('plantSoil') as THREE.InstancedBufferAttribute;
    slopes.setXY(i,plant.sx,plant.sz);
    // Linear albedo averages of the actual soil/leaf atlases after terrain tint.
    // Root contact is darkened in the shader; biome interpolation stays smooth.
    const variation=.86+plant.tint*.14;
    soil.setXYZ(i,plant.soilR*variation,plant.soilG*variation,plant.soilB*variation);
  }
  function* refresh(player: THREE.Vector3, sliced: boolean, slice: Slice): Generator<void, void, void> {
    vegetation.begin();
    warmCells.length = 0;
    const cx0 = Math.floor(player.x / CELL), cz0 = Math.floor(player.z / CELL);
    const range=Math.ceil((FERN_RANGE+STREAM_BUFFER)/CELL);
    for (let dx = -range; dx <= range; dx++) {
      for (let dz = -range; dz <= range; dz++) {
        const cx = cx0 + dx, cz = cz0 + dz;
        const x = Math.abs((cx + .5) * CELL - player.x), z = Math.abs((cz + .5) * CELL - player.z);
        // Only generate a layer if some point in the cell can enter its LOD.
        const distance2 = Math.max(0,x-CELL*.5)**2 + Math.max(0,z-CELL*.5)**2;
        const key = `${cx},${cz}`;
        if (distance2 < (GRASS_RANGE+STREAM_BUFFER)**2) {
          let cell = groundCover.get(key);
          if (!cell && sliced) while (!(cell = growGroundCover(cx, cz, key, slice))) yield;
          cell ??= buildGroundCover(cx, cz, key);
          for (const [list, levels] of [[cell.ivy, ivy], [cell.rosette, rosettes]] as const) for (const plant of list) {
            const d2 = (plant.x - player.x) ** 2 + (plant.z - player.z) ** 2;
            if (d2 >= (CARPET_RANGE + STREAM_BUFFER) ** 2) continue;
            const stagger = hash(Math.floor(plant.x * 20), Math.floor(plant.z * 20), 92) * 3 - 1;
            place(plant, levels[d2 < (8 + stagger) ** 2 ? 0 : d2 < (16 + stagger) ** 2 ? 1 : 2], true);
          }
          for (const plant of cell.meadow) {
            const d2 = (plant.x - player.x) ** 2 + (plant.z - player.z) ** 2;
            if (d2 >= (MEADOW_RANGE + STREAM_BUFFER) ** 2) continue;
            const stagger = hash(Math.floor(plant.x * 20), Math.floor(plant.z * 20), 93) * 3 - 1;
            place(plant, meadow[d2 < (9 + stagger) ** 2 ? 0 : d2 < (18 + stagger) ** 2 ? 1 : 2], true);
          }
          for(const plant of cell.fine){
            const distance2=(plant.x-player.x)**2+(plant.z-player.z)**2;
            if(distance2>=(GRASS_RANGE+STREAM_BUFFER)**2)continue;
            // Stagger changes per tuft rather than switching a visible circular ring.
            const stagger=hash(Math.floor(plant.x*20),Math.floor(plant.z*20),91)*4-1;
            place(plant,distance2<(7+stagger)**2?fine:distance2<(15+stagger)**2?midFine:farFine,true);
          }
          for (const plant of cell.tussock) {
            const distance2 = (plant.x - player.x) ** 2 + (plant.z - player.z) ** 2;
            if (distance2 >= (TUSSOCK_RANGE+STREAM_BUFFER)**2) continue;
            // Across the band both copies are placed and the shader dissolves the full one into the light one.
            if (distance2 < (TUSSOCK_LOD[1] + STREAM_BUFFER) ** 2) place(plant, tussocks);
            if (distance2 > Math.max(0, TUSSOCK_LOD[0] - STREAM_BUFFER) ** 2) place(plant, farTussocks);
          }
        } else if (distance2 < (GRASS_RANGE+STREAM_BUFFER+STREAM_STEP+2)**2 && !groundCover.has(key)) {
          warmCells.push({cx,cz,key,distance2});
        }
        if (distance2 >= (FERN_RANGE+STREAM_BUFFER)**2) continue;
        const flora = floraCells.get(key) ?? growFlora(cx, cz, key);
        for (const k of kinds) {
          if (distance2 >= (k.range + STREAM_BUFFER) ** 2) continue;
          for (const plant of flora.get(k.flora) ?? []) {
            const d2 = (plant.x - player.x) ** 2 + (plant.z - player.z) ** 2;
            // Across the band both copies are placed and the shader dissolves the full one into the light one.
            if (d2 < (k.band[1] + STREAM_BUFFER) ** 2) place(plant, k.near);
            if (d2 > Math.max(0, k.band[0] - STREAM_BUFFER) ** 2 && d2 < (k.range + STREAM_BUFFER) ** 2) place(plant, k.far);
          }
        }
        if (sliced && slice.over()) yield;
      }
    }
    vegetation.end();
    warmCells.sort((a,b)=>b.distance2-a.distance2);
    ecology.forget(player.x, player.z, 12);
    for (const cache of [groundCover, floraCells]) for (const key of cache.keys()) {
      const [cx, cz] = key.split(',').map(Number);
      if (Math.abs(cx - cx0) > 11 || Math.abs(cz - cz0) > 11) cache.delete(key);
    }
    for (const key of partialCover.keys()) {
      const [cx, cz] = key.split(',').map(Number);
      if (Math.abs(cx - cx0) > 11 || Math.abs(cz - cz0) > 11) partialCover.delete(key);
    }
    const built = vegetation, total=(list:Batch[])=>list.reduce((n,b)=>n+built.count(b),0);
    group.userData.counts = { fine: total([...fine,...midFine,...farFine]), closeGrass:total(fine), detailedFerns: total(ferns), ivy: total(ivy.flat()), rosettes: total(rosettes.flat()), meadow: total(meadow.flat()),
      ...Object.fromEntries(kinds.map(k => [k.flora, total([...k.near, ...k.far])])) };
    lastPosition.copy(player);
    // The ring just finished goes on screen; the one that was showing is the next to rebuild.
    if (target !== shown) { buffers[target].visible = true; buffers[shown].visible = false; shown = target; target = 1 - target; vegetation = batchers[target]; }
  }
  return {
    ready,
    // Include the whole outer cell and the ecology raster's 6 m search for nearby trees and fallen timber.
    layoutRadius: FERN_RANGE + STREAM_BUFFER + Math.SQRT2 * (CELL + 6),
    get planted() { return failed || Number.isFinite(lastPosition.x); },
    get batches() { return batchers[shown]; },
    /** The far plants' sources (far-plants.ts), once loaded: each kind's own models and materials and the range it is drawn to.
     *  The celandine is left out: 40 cm plants are under a pixel past their 26 m. */
    get impostorSource() {
      if (!loaded || disposed) return undefined;
      const plants: { flora: string; range: number; models: { geometry: THREE.BufferGeometry; material: THREE.Material }[] }[] = kinds.filter(k => k.flora !== 'celandine').map(k => ({ flora: k.flora, range: k.range, models: k.near.map(b => ({ geometry: b.geometry, material: b.material as THREE.Material })) }));
      // The short grass at its own farthest levels: the fine tufts' and the swards' widest patches (the leaf carpets lie flat and
      // are under a pixel past their 26 m).
      plants.push({ flora: 'fine', range: GRASS_RANGE, models: farFine.flatMap(b => b.parts ?? [b]).map(b => ({ geometry: b.geometry, material: b.material as THREE.Material })) });
      plants.push({ flora: 'meadow', range: MEADOW_RANGE, models: meadow[2].flatMap(b => b.parts ?? [b]).map(b => ({ geometry: b.geometry, material: b.material as THREE.Material })) });
      return plants;
    },
    /** `deferRefresh`: the forest is rebuilding this frame, so no new ring is started (one already under way carries on). */
    update(time: number, player: THREE.Vector3, deferRefresh = false) {
      timeUniform.value = time; eyeUniform.value.copy(player);
      if (!loaded || disposed) return;
      const starting = staged && !Number.isFinite(lastPosition.x), slice = starting ? startupSlice : playSlice;
      if (job) {
        // The ring on screen covers the view while the player is within STREAM_BUFFER of where it was built; past that (a very
        // low frame rate) the rest of the new one is built now rather than show bare ground at the edge.
        if (!starting && player.distanceToSquared(lastPosition) > STREAM_BUFFER ** 2) { runToEnd(job); job = undefined; }
        else if (runSlice(job, slice)) job = undefined;
        return;
      }
      // Prepare beyond the visible fade so a plant can reach full coverage
      // without waiting for the next ring refresh.
      const moved = lastPosition.distanceToSquared(player);
      // Waiting a few frames for the forest is fine while there is room to spare before the ring on screen runs out.
      if (deferRefresh && moved < (STREAM_STEP + .4) ** 2) return;
      if (moved > STREAM_STEP ** 2) {
        const sliced = perfOn('slicedRefresh');
        target = sliced ? 1 - shown : shown; vegetation = batchers[target];
        job = refresh(player.clone(), sliced, slice);
        // A long jump needs a whole ring immediately. The first ring can be built in slices behind the loading veil.
        if (!sliced || (!starting && moved > 40 * 40)) { runToEnd(job); job = undefined; }
        else if (runSlice(job, slice)) job = undefined;
      } else {
        // Spread the next ring's grass generation over ordinary frames, a few rows at a time.
        const cell = warmCells.at(-1);
        if (cell) { warmSlice.begin(); if (groundCover.has(cell.key) || growGroundCover(cell.cx, cell.cz, cell.key, warmSlice)) warmCells.pop(); }
      }
    },
    dispose() {
      disposed = true;
      // Return the streamed copies first. Disposing the source releases all
      // wrappers that still refer to its shared vertices and indices.
      job = undefined; for (const batcher of batchers) batcher.dispose();
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      for (const texture of textureSet) texture.dispose();
      groundCover.clear(); floraCells.clear(); warmCells.length=0; scene.remove(group);
    },
  };
}
