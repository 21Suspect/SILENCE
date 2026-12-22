import { WORLD_V2 } from '../../sim/world/world-flags';
import * as THREE from 'three';
import { createUndergrowth } from './undergrowth';
import { farShadowGLSL, type FarShadow } from './far-shadow';
import { lodDitherGLSL } from './lod-dither';
import { createRockGeometry, createRockMaterial } from './surfaces';
import { varyDirectionalTexture } from './texture-variation';
import { varyBark } from './bark-shading';
import { barkMap } from './bark-maps';
import { WORLD_RADIUS, biomeAt, groundMasks, riverX, riverPresence, roadZ, structureClearance } from '../../sim/world/world';
import { naturalLayout, groundedOrigin, type LayoutCell as ForestCell, type LayoutTree } from '../../sim/world/placement';
import type { SolidCollider } from '../../sim/world/collision';
import { createMeshSurface } from './surface-support';
import { stumpGeometry } from './forest-assets';
import { breakGeometry, paleWoodMaterial, pitGeometry, rootPlateGeometry, soilMaterial, stoneMaterial, stubGeometry, taperedTrunk, tornStumpGeometry, windfallOf } from './windfall';
import { ROOT_PLATE } from '../../sim/world/windfall-kind';
import { createVegetationBatcher, type VegetationBatchDefinition, type VegetationBatchHandle } from './vegetation-batches';
import { perfOn } from '../../core/perf-flags';
import { INSTANCE_CULL_HEADER, instanceCullGLSL, instanceCullSwitch } from './instance-cull';
import { foliageLite, leafCoverTest, leafLight, skyOcclusion } from './foliage-shading';
import { TRUNK_RINGS, TRUNK_SEGMENTS, buildConifer, buildConiferVariants } from './conifer';
import { buildBroadleaf, buildBroadleafVariants } from './broadleaf';
import { ROOT_OUTER } from './tree-parts';
import { treeYaw } from './tree-pose';
import { buildYoungTrees, youngModelOf, youngScale, youngMaterial, youngDepthMaterial, YOUNG_FADE, YOUNG_RANGE, YOUNG_SHADOW } from './young-trees';
import { buildSnags, snagModelOf } from './snags';
import { createWalkBend } from './walk-bend';
import { YIELD_RADIUS, type Stem } from '../../sim/world/stem-sway';
import { DEBRIS_RANGE, DEBRIS_FADE, DEBRIS_KINDS, coneGeometry, twigGeometry, sprigGeometry, cushionGeometry, cushionMaterial, sprigMaterial, layDebris, type Debris, type DebrisKind } from './floor-debris';
import { CONIFER_SPRAYS } from './conifer';
import { loadNature, type NatureVariant } from './nature-assets';
import { blendIntoGround, type GroundMap } from './ground-blend';
import { createSeatSource } from './ground-seat';
import { rootMaterial } from './root-mesh';
import { IMPOSTORS_STAND, TREE_HAND_NEAR, forestScale, wantedReach } from './tree-range';
import { createSlice, runSlice, runToEnd } from '../../core/time-slice';

type Collider = { x: number; z: number; radius: number };
type Tree = LayoutTree;
type Scatter = { x: number; z: number; y: number; size: number; yaw: number; variant: number };
// Every tree is grown from a seed, several per species (pines and spruces by conifer.ts, birches and oaks by broadleaf.ts); a
// tree takes one by its own seed.
const VARIANTS = 4;
// Trees are placed out to TREE_RANGE+FOREST_BUFFER round the point the forest was last rebuilt at and faded by distance from the eye in
// the shader, so the placement stays valid until the player is FOREST_BUFFER from that point. A rebuild starts every FOREST_STEP and
// is spread over a few frames; the 1.5 m between the two is the room it has to finish in.
// TREE_FADE to TREE_RANGE is the hand-over until the far forest's impostors stand; from then on it is TREE_HAND_NEAR (tree-range.ts),
// and past it only a trunk's shadow is still placed, out to TREE_RANGE, so the sun's map keeps what it had.
// Dev: ?tree-range=N draws the streamed trees out to N m, so they can be set beside their impostors (?impostor-ab) at the distances
// where the impostors really stand in for them.
const DEV_TREE_RANGE=(import.meta as {env?:{DEV?:boolean}}).env?.DEV&&typeof location!=='undefined'?Number(new URLSearchParams(location.search).get('tree-range'))||0:0;
// Dev: ?tree-hand=N moves the whole hand-over to N m: the streamed trees end there and their impostors (far-forest.ts) begin, to
// measure and judge a nearer hand-over.
const DEV_TREE_HAND=(import.meta as {env?:{DEV?:boolean}}).env?.DEV&&typeof location!=='undefined'?Number(new URLSearchParams(location.search).get('tree-hand'))||0:0;
const FOREST_STEP=6, FOREST_BUFFER=FOREST_STEP+1.5, TREE_RANGE=DEV_TREE_RANGE||DEV_TREE_HAND||98, TREE_FADE=TREE_RANGE-15, TREE_COLLISION_RANGE=94, TRUNK_DETAIL_END=43, CROWN_DETAIL_START=22, CROWN_DETAIL_END=30;
// The crown band is a uniform (dev: __SILENCE__.perf.crownBand()), so other bands can be measured and compared live; both crowns
// are placed over CROWN_PLACE_*, so widen that to try a band outside it. 22/30 m against the earlier 30/40 (2026-11-12, 1920x1080,
// interleaved A/B): -0.1 ms at the canopy, -0.4 at spawn, -0.44 at dusk; judged in play to look the same.
const CROWN_PLACE_START=CROWN_DETAIL_START, CROWN_PLACE_END=CROWN_DETAIL_END;
// How far the scanned ground pieces are drawn. Each dissolves out over the last 8 m, so a rebuild never pops one in or out.
const ROCK_RANGE=58, BRANCH_RANGE=42, STUMP_RANGE=65, TRUNK_RANGE=77, PEBBLE_RANGE=24;
// Trees within this distance cast crown shadows (the sun's shadow map spans 72 m round the player, shadows.ts).
// Never nearer than SHADOW_LEAST, where the island-wide shadow map has taken over from it (terrain.ts, 26 to 34 m).
const SHADOW_RANGE=60, SHADOW_LEAST=40;

// All vegetation is deterministic; only objects concealed by the fog are recycled.
function random(seed: number) {
  let s = seed >>> 0;
  return () => { s += 0x6d2b79f5; let t = Math.imul(s ^ (s >>> 15), 1 | s); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function endgrainTextures() {
  const size = 512, rnd = random(555); const height = new Float32Array(size * size);
  const colorCanvas = document.createElement('canvas'); colorCanvas.width = colorCanvas.height = size;
  const colorContext = colorCanvas.getContext('2d')!; const colorImage = colorContext.createImageData(size, size);
  const roughCanvas = document.createElement('canvas'); roughCanvas.width = roughCanvas.height = size;
  const roughContext = roughCanvas.getContext('2d')!; const roughImage = roughContext.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (x - 244) / 250, dy = (y - 260) / 250, angle = Math.atan2(dy, dx);
    const radius = Math.hypot(dx, dy) * (1 + .035 * Math.sin(angle * 3) + .018 * Math.sin(angle * 7));
    const phase = radius * 84 + Math.sin(radius * 17 + angle * 2) * .65;
    const growthRing = Math.pow(.5 + .5 * Math.sin(phase), 9);
    const speckle = (rnd() - .5) * 16, rays = Math.pow(Math.abs(Math.sin(angle * 77 + radius * .8)), 18) * 5;
    const stain = Math.sin(dx * 13 + Math.sin(dy * 11)) * 6 + Math.sin(dy * 31 + dx * 17) * 3;
    const value = speckle - growthRing * 23 + rays + stain;
    const i = (y * size + x) * 4;
    colorImage.data[i] = 137 + value; colorImage.data[i + 1] = 122 + value; colorImage.data[i + 2] = 96 + value; colorImage.data[i + 3] = 255;
    height[y * size + x] = .5 - growthRing * .13 + speckle * .002;
    roughImage.data[i] = roughImage.data[i + 1] = roughImage.data[i + 2] = 194 + Math.floor(rnd() * 35); roughImage.data[i + 3] = 255;
  }
  colorContext.putImageData(colorImage, 0, 0); roughContext.putImageData(roughImage, 0, 0);
  // Radial checks and drying splits are much less regular than growth rings.
  for (let n = 0; n < 11; n++) {
    const a = rnd() * Math.PI * 2, inner = .2 + rnd() * .5, outer = .78 + rnd() * .2;
    colorContext.strokeStyle = 'rgba(40,34,24,.8)'; colorContext.lineWidth = .9 + rnd() * 2.3;
    colorContext.beginPath(); colorContext.moveTo(244 + Math.cos(a) * inner * 250, 260 + Math.sin(a) * inner * 250);
    colorContext.quadraticCurveTo(244 + Math.cos(a + .018) * .75 * 250, 260 + Math.sin(a + .018) * .75 * 250, 244 + Math.cos(a) * outer * 250, 260 + Math.sin(a) * outer * 250); colorContext.stroke();
  }
  const normalCanvas = document.createElement('canvas'); normalCanvas.width = normalCanvas.height = size;
  const normalContext = normalCanvas.getContext('2d')!; const normalImage = normalContext.createImageData(size, size);
  const v = new THREE.Vector3();
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const left = height[y * size + Math.max(0, x - 1)], right = height[y * size + Math.min(size - 1, x + 1)];
    const down = height[Math.max(0, y - 1) * size + x], up = height[Math.min(size - 1, y + 1) * size + x];
    v.set((left - right) * 2, (down - up) * 2, 1).normalize(); const i = (y * size + x) * 4;
    normalImage.data[i] = (v.x * .5 + .5) * 255; normalImage.data[i + 1] = (v.y * .5 + .5) * 255; normalImage.data[i + 2] = (v.z * .5 + .5) * 255; normalImage.data[i + 3] = 255;
  }
  normalContext.putImageData(normalImage, 0, 0);
  const map = new THREE.CanvasTexture(colorCanvas), normalMap = new THREE.CanvasTexture(normalCanvas), roughnessMap = new THREE.CanvasTexture(roughCanvas);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = normalMap.anisotropy = roughnessMap.anisotropy = 8;
  return { map, normalMap, roughnessMap };
}

function leafGeometry() {
  // A cupped, weathered birch leaf, smaller than a boot print and partly buried.
  const points = [
    [0, .006, -.065], [-.013, .009, -.041], [-.022, .012, -.029],
    [-.018, .014, -.019], [-.027, .019, -.01], [-.019, .024, .009],
    [-.011, .029, .022], [.002, .034, .043], [.012, .024, .024],
    [.018, .018, .014], [.016, .016, .004], [.022, .01, -.012],
    [.015, .007, -.029], [.009, .005, -.047],
  ];
  const positions: number[] = [0, .008, -.009]; const colors: number[] = [.65, .54, .30]; const indices: number[] = [];
  for (let i = 0; i < points.length; i++) {
    positions.push(...points[i]); const shade = .82 + Math.sin(i * 1.7) * .15;
    colors.push(.59 * shade, .48 * shade, .29 * shade);
    indices.push(0, i + 1, (i + 1) % points.length + 1);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));const uv:number[]=[];for(let i=0;i<positions.length;i+=3)uv.push(.055+(positions[i]+.027)/.049*.14,1-(.05+(positions[i+2]+.065)/.108*.095));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2)); g.setIndex(indices); g.computeVertexNormals(); return g;
}

function logGeometry() {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  const segments = 24, rings = 7; const radiusAt = (t: number, a: number) => (1 - .26 * t) * (1 + .035 * Math.sin(a * 5 + 1) + .022 * Math.sin(a * 9));
  const centerAt = (t: number) => new THREE.Vector3(Math.sin(t * 4.2) * .035, t - .5, Math.sin(t * 3.1) * .025);
  for (let r = 0; r <= rings; r++) {
    const t = r / rings, center = centerAt(t);
    for (let i = 0; i <= segments; i++) {
      const a = i / segments * Math.PI * 2, radius = radiusAt(t, a);
      positions.push(center.x + Math.cos(a) * radius, center.y, center.z + Math.sin(a) * radius); uvs.push(i / segments * 2.4, t * 5);
      if (r < rings && i < segments) { const n = r * (segments + 1) + i, m = n + segments + 1; indices.push(n, m, n + 1, n + 1, m, m + 1); }
    }
  }
  const sideCount = indices.length;
  // Both end caps share the shell's exact perimeter. There is no open cylinder,
  // separate floating disk, or missing underside; rim bark surrounds the grain.
  for (const t of [0, 1]) {
    const center = centerAt(t), outerStart = positions.length / 3;
    for (const fraction of [1, .89]) for (let i = 0; i <= segments; i++) {
      const a = i / segments * Math.PI * 2, radius = radiusAt(t, a) * fraction;
      positions.push(center.x + Math.cos(a) * radius, center.y, center.z + Math.sin(a) * radius); uvs.push(.5 + Math.cos(a) * .5 * fraction, .5 + Math.sin(a) * .5 * fraction);
    }
    for (let i = 0; i < segments; i++) {
      const a = outerStart + i, b = a + segments + 1;
      if (t === 0) indices.push(a, a + 1, b, a + 1, b + 1, b); else indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const barkCount = indices.length;
  for (const t of [0, 1]) {
    const center = centerAt(t), c = positions.length / 3;
    positions.push(center.x, center.y, center.z); uvs.push(.5, .5);
    for (let i = 0; i <= segments; i++) {
      const a = i / segments * Math.PI * 2, radius = radiusAt(t, a) * .89;
      positions.push(center.x + Math.cos(a) * radius, center.y, center.z + Math.sin(a) * radius); uvs.push(.5 + Math.cos(a) * .5, .5 + Math.sin(a) * .5);
      if (i < segments) { if (t === 0) indices.push(c, c + i + 1, c + i + 2); else indices.push(c, c + i + 2, c + i + 1); }
    }
  }
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); geometry.setIndex(indices); geometry.computeVertexNormals();
  geometry.clearGroups(); geometry.addGroup(0, barkCount, 0); geometry.addGroup(barkCount, indices.length - barkCount, 1);
  geometry.userData.closedShellTriangles = sideCount / 3; return geometry;
}

const ROOT_SHADER_HEADER = `
  attribute float rootIndex;
  attribute vec4 rootHeightsA;
  attribute vec4 rootHeightsB;
  attribute vec4 rootHeightsC;
  attribute vec4 rootHeightsD;
`;
// rootIndex is a direction of sixteen plus half how far out the vertex is (tree-parts.ts rootReach); each direction carries the
// ground's height at the foot's ring and out at ROOT_OUTER, the two packed into one float (12 bits each, +-4 model units).
const ROOT_SHADER_DEFORM = `
  #include <begin_vertex>
  float rootK = floor(rootIndex + .25), rootOut = (rootIndex - rootK) * 2.0, rootPacked = 0.0;
  if (rootK < 3.5) rootPacked = rootHeightsA[int(rootK + .5)];
  else if (rootK < 7.5) rootPacked = rootHeightsB[int(rootK - 4.0 + .5)];
  else if (rootK < 11.5) rootPacked = rootHeightsC[int(rootK - 8.0 + .5)];
  else rootPacked = rootHeightsD[int(rootK - 12.0 + .5)];
  float rootInner = floor(rootPacked / 4096.0);
  float rootShift = mix(rootInner, rootPacked - rootInner * 4096.0, rootOut) / 512.0 - 4.0;
  transformed.y += rootShift * (1.0 - smoothstep(0.0, 2.0, max(position.y, 0.0)));
`;
const packedHeight=(v:number)=>Math.round((Math.min(3.99,Math.max(-3.99,v))+4)*512);

export function createForest(scene: THREE.Scene, heightAt: (x: number, z: number) => number, exclusion: (x: number, z: number, beach?: boolean) => number, spawn: THREE.Vector3, farShadow?: FarShadow,
    terrain?: () => {pendingNear:number;detailRadius:number}) {
  const group = new THREE.Group(); group.name = 'Forest — grounded trunks, pine crowns, deadfall and litter'; scene.add(group);
  const layout=naturalLayout({heightAt,exclusion,biomeAt,riverX,riverPresence,roadZ,radius:WORLD_RADIUS});
  const staged=!!terrain&&perfOn('stagedForest');
  // Young growth and the thinnest trunks bend out of a hiker's way, and the plants underfoot stay trodden a moment (walk-bend.ts).
  const walkBend = createWalkBend(stemsNear);
  const undergrowth = createUndergrowth(scene, heightAt, exclusion, (cx, cz) => layout.cell(cx, cz), rootEdge, staged, walkBend.treadUniforms);
  const loader = new THREE.TextureLoader(); const textures: THREE.Texture[] = [];
  const texture = (url: string, srgb = false, repeat = true) => {
    const t = loader.load(url); if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; textures.push(t); return t;
  };
  const logColor = barkMap(scene,loader,'diff'), logNormal = barkMap(scene,loader,'normal');
  textures.push(logColor,logNormal);
  const logBark = new THREE.MeshStandardMaterial({ color: 0xa4aa9c, map: logColor, normalMap: logNormal, roughnessMap: texture('/textures/bark-rough.jpg'), roughness: .98, normalScale: new THREE.Vector2(1.25, 1.25) });
  // The conifers wear the bark and needle sprays of Poly Haven's scanned pine and fir (CC0; tools/assets/trees, packed in
  // public/world/trees): the bark's own occlusion baked into its colour, its normals and roughness, the twig atlases at 2K.
  const coniferBark=(folder:string,name:string)=>{
    const m=new THREE.MeshStandardMaterial({map:texture(`/world/trees/${folder}/bark-color.jpg`,true),normalMap:texture(`/world/trees/${folder}/bark-normal.jpg`),roughnessMap:texture(`/world/trees/${folder}/bark-roughness.jpg`),
      roughness:1,normalScale:new THREE.Vector2(1.15,1.15),vertexColors:true});
    // The maps carry physical albedos themselves (tools/assets/trees/bark.py): .09 linear for dry bark, against the .035
    // to .045 of the scans they replaced, which needed the colour at 2.24 to read at all.
    m.name=name;return m;
  };
  const coniferNeedles=(folder:string,name:string)=>{
    const m=new THREE.MeshStandardMaterial({map:texture(`/world/trees/${folder}/twig-color.jpg`,true,false),alphaMap:texture(`/world/trees/${folder}/twig-alpha.png`,false,false),
      normalMap:texture(`/world/trees/${folder}/twig-normal.jpg`,false,false),roughnessMap:texture(`/world/trees/${folder}/twig-roughness.jpg`,false,false),
      normalScale:new THREE.Vector2(.5,.5),alphaTest:.3,alphaToCoverage:true,side:THREE.DoubleSide,roughness:1,vertexColors:true});
    // Its mips keep the share of needles that passes the test (render/gpu/alpha-coverage.ts), so far crowns do not thin out.
    m.alphaMap!.userData.cutout=m.alphaTest;m.name=name;return m;
  };
  const pineBark=coniferBark('pine','Scanned Scots pine bark'),spruceBark=coniferBark('spruce','Scanned fir bark');
  const pineNeedles=coniferNeedles('pine','Scanned pine sprays'),spruceNeedles=coniferNeedles('spruce','Scanned fir sprays');
  const birchBark=new THREE.MeshStandardMaterial({map:texture('/plantassets/forest-variety/birch-diff.jpg',true),normalMap:texture('/plantassets/forest-variety/birch-normal.jpg'),roughnessMap:texture('/plantassets/forest-variety/birch-rough.jpg'),roughness:.96,normalScale:new THREE.Vector2(.85,-.85),vertexColors:true});
  birchBark.name='Scanned silver birch — peeling bark and fissures';
  const oakBark=new THREE.MeshStandardMaterial({map:texture('/plantassets/forest-variety/oak-diff.jpg',true),normalMap:texture('/plantassets/forest-variety/oak-normal.jpg'),roughnessMap:texture('/plantassets/forest-variety/oak-rough.jpg'),roughness:1,normalScale:new THREE.Vector2(1,1),vertexColors:true});
  oakBark.name='Scanned oak bark';
  const windTime = { value: 0 };
  const UNSCALED={value:1};
  const crownBand={value:new THREE.Vector2(CROWN_DETAIL_START,CROWN_DETAIL_END)};
  const forestEye={value:spawn.clone()};
  const sharePrograms=perfOn('forestPrograms');
  /** `cull`: the instance's bounds for per-instance frustum culling (instance-cull.ts), [bottom, top, radius] in model units. */
  /** `band`: a fade shared by several materials, which can move later (the trees' hand-over); by default `from` to `to`.
   *  `reach`: the scale of all its distances (tree-range.ts forestScale); 1 for what has no picture to hand over to. */
  function fadeInstances(material:THREE.Material,from:number,to:number,kind?:'trunk'|'branch'|'crown',cull?:readonly [number,number,number],band?:THREE.Vector2,reach:{value:number}=UNSCALED){
    const compile=material.onBeforeCompile,cacheKey=material.customProgramCacheKey();
    const fade=band??new THREE.Vector2(from**2,to**2);
    const bounds=cull?new THREE.Vector3(...cull):undefined;
    const reject=cull?(sharePrograms?instanceCullGLSL('uForestBounds.x','uForestBounds.y','uForestBounds.z'):instanceCullGLSL(...cull)):'';
    const variant=sharePrograms?`shared-${!!cull}`:`${from}-${to}-${cull?.join(',')??''}`;
    // One fade works in the main view, reflections and shadow maps.
    material.alphaHash=true;
    material.customProgramCacheKey=()=>`${cacheKey}-stream-${variant}-${kind??''}${farShadow?'-far':''}`;
    material.onBeforeCompile=(shader,renderer)=>{
      compile.call(material,shader,renderer);
      shader.uniforms.uForestEye=forestEye;shader.uniforms.uForestReach=reach;shader.uniforms.uInstanceCull=instanceCullSwitch;shader.uniforms.uCrownBand=crownBand;
      if(sharePrograms){
        shader.uniforms.uForestFade={value:fade};
        if(bounds)shader.uniforms.uForestBounds={value:bounds};
        shader.vertexShader=`uniform vec2 uForestFade;${bounds?'uniform vec3 uForestBounds;':''}\n${shader.vertexShader}`;
      }
      if(farShadow)Object.assign(shader.uniforms,farShadow.uniforms);
      shader.vertexShader=`${INSTANCE_CULL_HEADER}uniform vec3 uForestEye;uniform float uForestReach;uniform vec2 uCrownBand;varying float vForestCoverage,vForestIn;varying vec3 vForestFarWorld;${kind==='trunk'?'attribute float streamDetail;':kind==='crown'?'attribute float crownLod;':''}\n${shader.vertexShader}`.replace(/void main\s*\(\s*\)\s*\{/,`void main(){
        vForestCoverage=1.;vForestIn=1.;
        #ifdef USE_INSTANCING
          vec2 eyeOffset=instanceMatrix[3].xz-uForestEye.xz;
          ${kind==='branch'?'eyeOffset-=instanceMatrix[1].xz*.52;':''}
          float distanceSquared=dot(eyeOffset,eyeOffset)*uForestReach;
          vForestCoverage=1.-smoothstep(${sharePrograms?'uForestFade.x,uForestFade.y':`${from**2}.,${to**2}.`},distanceSquared);
          ${kind==='trunk'?`vForestCoverage*=1.-streamDetail*smoothstep(1225.,${TRUNK_DETAIL_END**2}.,distanceSquared);`:''}
          ${kind==='crown'?`
          // The full crown thins out across the band as the light one fills in under it: a dissolve from one to the
          // other over ${CROWN_DETAIL_END-CROWN_DETAIL_START} m of walking, never a switch.
          float lodBlend=smoothstep(uCrownBand.x*uCrownBand.x,uCrownBand.y*uCrownBand.y,distanceSquared);
          if(crownLod<.5)vForestCoverage*=1.-lodBlend;else vForestIn=lodBlend;`:''}
          if(vForestCoverage<=0.||vForestIn<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
        #endif
        ${reject}
      `);
      shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
        {vec4 farPoint=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          farPoint=instanceMatrix*farPoint;
        #endif
        vForestFarWorld=(modelMatrix*farPoint).xyz;}`);
      // Every hand-over is a complementary dither on one screen-space pattern (lodDitherGLSL): what fades out keeps the pixels whose
      // value is under its weight, what fades in (the light crown here, the impostors past 83 m, impostors.ts) exactly the others.
      // The object-space alpha hash this used could not be shared with an impostor: two unrelated patterns left a quarter of every
      // tree's pixels empty mid-band and doubled another quarter.
      shader.fragmentShader=`varying float vForestCoverage,vForestIn;varying vec3 vForestFarWorld;\n${lodDitherGLSL}\n${farShadow?farShadowGLSL:'float farShadow(vec3 p,float b){return 1.;}'}\n${shader.fragmentShader}`.replace('#include <alphahash_fragment>',`
        if(lodFadeDiscard(vForestIn,vForestCoverage))discard;
      `)
        // Past the sun's own 72 m map (shadows.ts) the trees take the island-wide one (far-shadow.ts): their neighbours' shade.
        // Read only where it counts (past 26 m): mixed away to nothing nearer, its eight texture reads were still paid on every pixel.
        .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
        {float w=smoothstep(26.,34.,distance(vForestFarWorld.xz,cameraPosition.xz));if(w>0.){float far=mix(1.,farShadow(vForestFarWorld,2.5),w);reflectedLight.directDiffuse*=far;reflectedLight.directSpecular*=far;}}`);
    };
  }
  // `share`: how much of the light through a leaf this foliage passes (needles less than a broad leaf).
  const foliageWind=(share:number)=>(shader:THREE.WebGLProgramParametersWithUniforms) => {
    shader.uniforms.uForestTime = windTime;
    shader.vertexShader = 'uniform float uForestTime;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 forestOrigin = instanceMatrix[3].xyz;
        float tip = clamp(transformed.y / 31.,0.,1.);
        float wind = uForestTime * .4 + forestOrigin.x * .09 + forestOrigin.z * .08;
        transformed.x += sin(wind) * tip * tip * .033;
        transformed.z += cos(wind*.83) * tip * tip * .018;
      #endif
    `);
    // Leaves and needles let light through, and the crown's inner sprays see less sky (foliage-shading.ts).
    leafLight(shader, share);
    skyOcclusion(shader);
    foliageLite(shader);
    leafCoverTest(shader);
  };
  const NEEDLE_SHARE=.8;pineNeedles.onBeforeCompile=foliageWind(NEEDLE_SHARE);spruceNeedles.onBeforeCompile=foliageWind(NEEDLE_SHARE);
  const rootDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  const rootDistance = new THREE.MeshDistanceMaterial();
  for (const material of [birchBark, oakBark, pineBark, spruceBark, rootDepth, rootDistance]) {
    material.onBeforeCompile = shader => {
      shader.vertexShader = ROOT_SHADER_HEADER + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', ROOT_SHADER_DEFORM);
    };
  }
  // Each species' bark (bark-shading.ts): its scan's height map and how deep it stands in metres between black and white
  // (bark-relief.ts), and what grows on it.
  // The trunks' moss is the floor's own (ground-layers.ts, already on the card).
  const mossGround=scene.userData.groundLayers as {color:THREE.Texture;surface:THREE.Texture}|undefined;
  const birchWear=[{height:texture('/plantassets/forest-variety/birch-height.jpg'),depth:.012},{moss:.4,foot:1,ground:mossGround}] as const;
  const oakWear=[{height:texture('/plantassets/forest-variety/oak-height.jpg'),depth:.046},{moss:.8,ground:mossGround}] as const;
  const pineWear=[{height:texture('/world/trees/pine/bark-height.jpg'),depth:.03},{moss:.4,ground:mossGround}] as const;
  varyBark(birchBark,...birchWear);varyBark(oakBark,...oakWear);varyBark(pineBark,...pineWear);
  const spruceHeight=texture('/world/trees/spruce/bark-height.jpg');
  const spruceWear=[{height:spruceHeight,depth:.016},{moss:.5,scales:1,ground:mossGround}] as const;
  varyBark(spruceBark,...spruceWear);
  // Snags: the spruce's bark where it still hangs, bare weathered wood elsewhere (snags.ts flatWood).
  // The same scans as the living spruce: a second load of them cost 12 MB on the card.
  const snagBark=new THREE.MeshStandardMaterial({map:spruceBark.map,normalMap:spruceBark.normalMap,roughnessMap:spruceBark.roughnessMap,roughness:1,normalScale:spruceBark.normalScale.clone(),vertexColors:true});
  snagBark.name='Snag wood';
  snagBark.onBeforeCompile=shader=>{shader.vertexShader=ROOT_SHADER_HEADER+shader.vertexShader.replace('#include <begin_vertex>',ROOT_SHADER_DEFORM);};
  varyBark(snagBark,{height:spruceHeight,depth:.014},{moss:.7,scales:.7,bare:true,ground:mossGround});
  varyDirectionalTexture(logBark);
  // The storm bends put pine tips up to 9.2 m from the base. These last shader
  // rejects must surround every variant, including hanging leaves and wind.
  // The trees' own materials share one hand-over band, moved nearer once the impostors stand (update). The depth materials of
  // their shadows and the snags, which have no impostor, keep the far one.
  const treeBand=new THREE.Vector2(TREE_FADE**2,TREE_RANGE**2);
  let handOver=TREE_RANGE;
  // The scale the next rebuild places at, and the one the rebuild under way does (forestScale is what the shaders fade at).
  let placedReach=1,jobReach=1;
  for(const m of [pineBark,spruceBark,birchBark])fadeInstances(m,TREE_FADE,TREE_RANGE,'trunk',[-2,35,10],treeBand,forestScale.trees);
  fadeInstances(oakBark,TREE_FADE,TREE_RANGE,'trunk',[-3,36,19],treeBand,forestScale.trees);
  for(const m of [rootDepth,rootDistance])fadeInstances(m,TREE_FADE,TREE_RANGE,'trunk',[-3,36,19]);
  fadeInstances(snagBark,TREE_FADE,TREE_RANGE,'trunk',[-2,35,10]);
  for(const m of [pineNeedles,spruceNeedles])fadeInstances(m,TREE_FADE,TREE_RANGE,'crown',[0,35,10],treeBand,forestScale.trees);
  const stoneMaterials=[createRockMaterial(false),createRockMaterial(false),createRockMaterial(false)];
  // Granite only appears if the photographic boulders fail. On a normal load
  // the terrain already uses the colour, but the other two maps (1.47 MB)
  // reached the GPU without ever being drawn.
  const leanPayload=perfOn('forestPayload');
  function stoneTextures(i:1|2) {
    const m=stoneMaterials[i],prefix=i===1?'granite':'slate';
    m.map=texture(`/plantassets/forest-variety/${prefix}-diff.jpg`,true);m.normalMap=texture(`/plantassets/forest-variety/${prefix}-normal.jpg`);m.roughnessMap=texture(`/plantassets/forest-variety/${prefix}-rough.jpg`);
    m.color.set(0xffffff);if(WORLD_V2&&i===2)m.color.setRGB(3.2,3.2,3);m.name=i===1?'Scanned pale granite':'Scanned dark layered slate';
  }
  if(!leanPayload)stoneTextures(1);
  stoneTextures(2);
  const stonesMaterial=stoneMaterials[0];
  // The litter's leaves are cut from the Poly Haven tree_small_02 leaf atlas (public/plantassets/forest-variety).
  const leafMaterial = new THREE.MeshStandardMaterial({map:texture('/plantassets/forest-variety/broadleaf-diff.jpg',true,false),normalMap:texture('/plantassets/forest-variety/broadleaf-normal.jpg',false,false),normalScale:new THREE.Vector2(.25,.25), vertexColors: true, side: THREE.DoubleSide, roughness: .88 });
  leafMaterial.color.setRGB(2.4,1.23,.81);
  fadeInstances(leafMaterial,26,34);
  // Oak and birch wear leaf sprays composed from scanned leaves (tools/assets/trees/sprays.py: ambientCG LeafSet016 and
  // LeafSet004, CC0). The oak scans are a pale spring green: the material colour brings them to a deep summer leaf.
  const broadleafLeaves=(folder:string,name:string,color:number,cull:readonly [number,number,number])=>{
    const m=new THREE.MeshStandardMaterial({map:texture(`/world/trees/${folder}/spray-color.jpg`,true,false),alphaMap:texture(`/world/trees/${folder}/spray-alpha.png`,false,false),
      normalMap:texture(`/world/trees/${folder}/spray-normal.jpg`,false,false),normalScale:new THREE.Vector2(.7,.7),alphaTest:.3,alphaToCoverage:true,side:THREE.DoubleSide,
      roughness:.74,vertexColors:true,color});
    m.alphaMap!.userData.cutout=m.alphaTest;m.name=name;m.onBeforeCompile=foliageWind(1);fadeInstances(m,TREE_FADE,TREE_RANGE,'crown',cull,treeBand,forestScale.trees);
    return m;
  };
  const oakLeaves=broadleafLeaves('oak','Composed oak sprays',0xffffff,[0,36,19]),birchLeaves=broadleafLeaves('birch','Composed birch sprays',0xffffff,[0,35,10]);
  // A dull olive green: a quarter less saturated than the scans and turned toward yellow (the maps average oak .20 .34 .04,
  // birch .05 .11 .005 linear: the oak comes to .074 .095 .017, the birch to .042 .055 .009).
  oakLeaves.color.setRGB(.37,.28,.47);birchLeaves.color.setRGB(.88,.51,1.8);
  const grain = endgrainTextures(); textures.push(grain.map, grain.normalMap, grain.roughnessMap);
  const woodMaterial = new THREE.MeshStandardMaterial({ ...grain, color: 0xd9d3bf, normalScale: new THREE.Vector2(.6, .6), roughness: .94, side: THREE.DoubleSide });
  const geometries: THREE.BufferGeometry[] = [];
  // Keep crowns in smaller sectors for camera culling. Trunks use wider
  // sectors to limit draw calls in the sun and flashlight passes.
  // Two copies of the trees round the player, as with the undergrowth: one is drawn while the other is rebuilt a slice at a time
  // (game/core/time-slice.ts), and they swap once it is whole, so nothing on screen is ever missing or half placed. Rebuilt in one go,
  // the forest cost 5 to 10 ms every 6 m of walking (and up to 100 ms while it still recomputed terrain heights).
  const buffers=[new THREE.Group(),new THREE.Group()];buffers[1].visible=false;group.add(buffers[0],buffers[1]);
  // Merged (dev switch 'vegetationMerge', vegetation-batches.ts): each model's crowns and light crowns are two draws (the trees within
  // 40 m and the rest), filled before every render with the sectors its camera sees, its stand-in casters one draw in the shadow pass
  // alone and its trunks one, instead of a draw per sector: 200 of the main view's 516 draws at a forest station were these, four or
  // five trees a draw; merged they are 75.
  const mergeSwitch={merge:()=>perfOn('vegetationMerge'),shareStatic:perfOn('vegetationShare')};
  const batchers=[createVegetationBatcher(buffers[0],96,mergeSwitch),createVegetationBatcher(buffers[1],96,mergeSwitch)];
  let shown=0,vegetation=batchers[0],job:Generator<void,void,void>|undefined,jobVisuals=false;
  const playSlice=createSlice(2),startupSlice=createSlice(10);
  let definitionSerial = 0;
  function instances(geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], capacity: number, cast = false, name = '', layer?: number, radius = 1, spatial = true): VegetationBatchDefinition {
    geometries.push(geometry);
    return {id: `forest-${definitionSerial++}`,geometry,material,capacity,castShadow:cast,name,layer,radius,spatial};
  }
  // What lies on the floor was drawn whole, whatever the camera saw: by the start over 100 thousand triangles of scanned branches,
  // stumps and windfall lay outside the view, and 40 thousand outside the sun's box in its map. The heavy pieces are now listed
  // only when something can see them, the lights' list apart (vegetation-batches.ts cullMembers). A box test a render per piece is
  // CPU spent, so only pieces of 300 triangles and more: cones, moss and litter (14 to 130 each, 1,500 pieces) stay whole.
  const cullGround=perfOn('groundCull');
  const ground=(definition:VegetationBatchDefinition)=>{
    const g=definition.geometry;
    definition.cullMembers=cullGround&&(g.index?.count??g.attributes.position.count)>=900;
    return definition;
  };
  const rootAttributeNames = ['rootHeightsA', 'rootHeightsB', 'rootHeightsC', 'rootHeightsD'];
  const trunkCapacity=320;
  // Models: VARIANTS of each species in kind order (pine, spruce, birch, oak), then the giants (`old`; the layout makes no
  // giant birch); a tree's species is its kind/2. The distant forest passes a giant as kind + 8 (far-forest-bake.ts).
  const models=[...buildConiferVariants('pine',VARIANTS),...buildConiferVariants('spruce',VARIANTS),...buildBroadleafVariants('birch',VARIANTS),...buildBroadleafVariants('oak',VARIANTS),
    buildConifer('pine',9,true),buildConifer('spruce',9,true),buildBroadleaf('oak',9,true)];
  const MODELS=models.length,SPECIES=['Scots pine','Norway spruce','Silver birch','English oak'],GIANTS=4*VARIANTS;
  const GIANT_KINDS=[0,1,3],giantOf=[0,1,-1,2];
  const speciesOf=(tree:{kind:number})=>(tree.kind&7)>>1;
  const modelOf=(tree:Tree)=>{const s=speciesOf(tree),giant=(tree.old||tree.kind>=8)?giantOf[s]:-1;return giant>=0?GIANTS+giant:s*VARIANTS+tree.seed%VARIANTS;};
  const kindOfModel=(m:number)=>(m<GIANTS?Math.floor(m/VARIANTS):GIANT_KINDS[m-GIANTS])*2;
  // A grown tree's crown scales with its trunk, so its sprays would stretch on a squat, wide tree: a conifer's width is held
  // within a quarter of its height, a broadleaf's (its model is already broad) within .9 to 1.2 of it, wider trees wider.
  // Every use of a tree's width below (collider, bark contact, ground under the roots) takes this.
  const girth=(tree:Tree)=>speciesOf(tree)<2?Math.min(1.25*tree.height,Math.max(.75*tree.height,tree.width))
    :tree.height*(.9+.3*Math.min(1,Math.max(0,speciesOf(tree)===2?(tree.width-.42)/.38:(tree.width-1.12)/.75)));
  const collisionRadius=(tree:Tree)=>models[modelOf(tree)].boleRadius*girth(tree)+.08;
  // The ground work's two hooks (ground-seat.ts, ground-blend.ts): what stands where, for the soil that swells round it, and the
  // ground's cover over the foot of bark, stone and dead wood.
  const groundMap=scene.userData.groundBlend as GroundMap|undefined;
  // The roots' wood: each species' own bark, worn as its stem wears it (a birch's is as black as its foot).
  const rootWood=([['pine',pineBark,pineWear],['spruce',spruceBark,spruceWear],['birch',birchBark,birchWear],['oak',oakBark,oakWear]] as const).map(([name,bark,[relief,look]])=>{const m=rootMaterial(bark,name);varyBark(m,relief,{...look,root:true});blendIntoGround(m,groundMap,{roots:6,spread:.42});return m;});
  const rootLooks=([[.84,.8,.74],[.84,.8,.74],[.8,.77,.72],[.86,.82,.76]] as const).map((tint,species)=>({species,material:rootWood[species],tint}));
  const seatSource=createSeatSource(models,modelOf,girth,tree=>rootLooks[speciesOf(tree)]);scene.userData.seatSource=seatSource;
  // The barks' radius at the foot of their models (model units), for the seat each stem stands in.
  for(const [m,bole] of [[pineBark,.65],[spruceBark,.62],[birchBark,.41],[oakBark,1.19]] as const)blendIntoGround(m,groundMap,{bole});
  for(const m of [logBark,woodMaterial,...stoneMaterials])blendIntoGround(m,groundMap);
  // Every level and pass of a standing tree that can give way bends alike (after all else is laid on them, so each shader is
  // whole). Every species takes the code though no oak is thin enough: one program stays one program.
  for(const m of [pineBark,spruceBark,birchBark,oakBark,pineNeedles,spruceNeedles,birchLeaves,oakLeaves,rootDepth,rootDistance])walkBend.bend(m);
  // The second ring is 8 cm above the soil. Its irregular outline is where the
  // low plants that cling to the sheltered side of each tree can take root.
  function rootEdge(tree:Tree, angle:number) {
    const ring=TRUNK_SEGMENTS+1, p=models[modelOf(tree)].trunk.getAttribute('position');
    const i=ring+(Math.round((angle+treeYaw(tree))*TRUNK_SEGMENTS/(2*Math.PI))%TRUNK_SEGMENTS+TRUNK_SEGMENTS)%TRUNK_SEGMENTS;
    return Math.hypot(p.getX(i),p.getZ(i))*girth(tree);
  }
  const trunkBatches=(lowDetail:boolean)=>Array.from({length:MODELS},(_,m)=>{
    const model=models[m],kind=kindOfModel(m),geometry=lowDetail?model.farTrunk:model.trunk;
    for(const name of rootAttributeNames)geometry.setAttribute(name,new THREE.InstancedBufferAttribute(new Float32Array(trunkCapacity*4),4).setUsage(THREE.DynamicDrawUsage));
    const definition=instances(geometry,kind<2?pineBark:kind<4?spruceBark:kind<6?birchBark:oakBark,trunkCapacity,true,`${SPECIES[kind/2]} ${m<GIANTS?m%VARIANTS+1:'giant'}${lowDetail?' distant':''}`);
    definition.customDepthMaterial=rootDepth; definition.customDistanceMaterial=rootDistance; definition.sectorSize=192;
    definition.cullMembers=perfOn('trunkCull');
    return definition;
  });
  const trunks=trunkBatches(false),farTrunks=trunkBatches(true);
  // How far each model's wood reaches from its axis, for culling: an oak's limbs spread 12 m and more.
  const trunkReach=trunks.map(d=>{const {min,max}=d.geometry.boundingBox!;return Math.hypot(Math.max(-min.x,max.x),Math.max(-min.z,max.z));});
  const barkContacts = new WeakMap<Tree, NonNullable<SolidCollider['barkContact']>>();
  // Cast from the axis of the ring at the foot's height. A bent tree can have
  // climbed entirely away from its ground axis by the time the Listener reaches it.
  const axes = models.map(({trunk}) => {
    const p = trunk.getAttribute('position');
    return TRUNK_RINGS.map((_,r)=>{
      let x=0,z=0;
      for(let i=0;i<TRUNK_SEGMENTS;i++){
        const k=r*(TRUNK_SEGMENTS+1)+i;x+=p.getX(k);z+=p.getZ(k);
      }
      return {x:x/TRUNK_SEGMENTS,z:z/TRUNK_SEGMENTS};
    });
  });
  // Bark radius .9 m above each standing tree's foot, from its model's rings (which start .08 below it): the thinnest give way
  // to a hiker (stem-sway.ts YIELD_RADIUS). Their colliders stay for everything else.
  const ringRadius=models.map(({trunk},m)=>{const p=trunk.getAttribute('position');return TRUNK_RINGS.map((_,r)=>{
    let sum=0;for(let i=0;i<TRUNK_SEGMENTS;i++){const k=r*(TRUNK_SEGMENTS+1)+i;sum+=Math.hypot(p.getX(k)-axes[m][r].x,p.getZ(k)-axes[m][r].z);}
    return sum/TRUNK_SEGMENTS;
  });});
  const hips=new WeakMap<Tree,number>();
  function hipRadius(tree:Tree){
    let hip=hips.get(tree);
    if(hip===undefined){
      const radius=ringRadius[modelOf(tree)],at=.9/tree.height+.08;
      let r=0;while(r<TRUNK_RINGS.length-2&&TRUNK_RINGS[r+1]<at)r++;
      const t=Math.min(1,Math.max(0,(at-TRUNK_RINGS[r])/(TRUNK_RINGS[r+1]-TRUNK_RINGS[r])));
      hips.set(tree,hip=(radius[r]+(radius[r+1]-radius[r])*t)*girth(tree));
    }
    return hip;
  }
  const barkRay = new THREE.Ray();
  const barkA = new THREE.Vector3(), barkB = new THREE.Vector3(), barkC = new THREE.Vector3(), barkHit = new THREE.Vector3();
  function barkContactFor(tree: Tree) {
    const cached = barkContacts.get(tree);
    if (cached) return cached;
    const m=modelOf(tree),geometry = trunks[m].geometry,axis=axes[m];
    const position = geometry.getAttribute('position'), index = geometry.index!;
    const turn = treeYaw(tree), cos = Math.cos(turn), sin = Math.sin(turn);
    const contact = (angle: number, y: number) => {
      const localY = (y - tree.y) / tree.height;
      const ring = TRUNK_RINGS.findIndex(height => height - .08 > localY) - 1;
      if (ring < 0) return;
      const dx = Math.cos(angle + turn), dz = Math.sin(angle + turn);
      const t=(localY+.08-TRUNK_RINGS[ring])/(TRUNK_RINGS[ring+1]-TRUNK_RINGS[ring]), a=axis[ring], b=axis[ring+1];
      barkRay.origin.set(dx * 4 + a.x + (b.x-a.x)*t, localY, dz * 4 + a.z + (b.z-a.z)*t);
      barkRay.direction.set(-dx, 0, -dz);
      // The bole is the first indexed part of the merged tree. Intersect only
      // the two rings at the foot's height, without testing any branches.
      const start = ring * TRUNK_SEGMENTS * 6, end = start + TRUNK_SEGMENTS * 6;
      let nearest = -Infinity, x = 0, z = 0;
      for (let i = start; i < end; i += 3) {
        barkA.fromBufferAttribute(position, index.getX(i));
        barkB.fromBufferAttribute(position, index.getX(i + 1));
        barkC.fromBufferAttribute(position, index.getX(i + 2));
        if (!barkRay.intersectTriangle(barkA, barkB, barkC, false, barkHit)) continue;
        const radial = barkHit.x * dx + barkHit.z * dz;
        if (radial > nearest) { nearest = radial; x = barkHit.x; z = barkHit.z; }
      }
      if (!Number.isFinite(nearest)) return;
      return {x: tree.x + (x * cos + z * sin) * girth(tree) + Math.cos(angle) * .025,
        y, z: tree.z + (z * cos - x * sin) * girth(tree) + Math.sin(angle) * .025};
    };
    barkContacts.set(tree, contact);
    return contact;
  }
  const crownMaterial=(kind:number)=>kind<2?pineNeedles:kind<4?spruceNeedles:kind<6?birchLeaves:oakLeaves;
  const cullCrowns=perfOn('crownCull');
  // A near crown, a light crown and a shadow caster can all be in different
  // frustums. Each gets the bounds of its own sprays, including the longer far cards.
  function crownExtent(geometry: THREE.BufferGeometry) {
    const {min,max}=geometry.boundingBox!,p=geometry.getAttribute('position');
    let reach2=0;
    for(let i=0;i<p.count;i++)reach2=Math.max(reach2,p.getX(i)**2+p.getZ(i)**2);
    return {horizontalRadius:Math.sqrt(reach2),centerY:(min.y+max.y)*.5,verticalRadius:(max.y-min.y)*.5};
  }
  const crowns=Array.from({length:MODELS},(_,m)=>{
    const geometry=models[m].crown,kind=kindOfModel(m);
    const definition=instances(geometry,crownMaterial(kind),512,false,kind<4?'Canopy conifer':'Canopy broadleaf');
    definition.sectorSize=56;definition.cullMembers=cullCrowns;
    return {definition,...crownExtent(geometry)};
  });
  // Distant crowns: past CROWN_DETAIL_END a crown carries about a third of its sprays, each larger, so it covers the same
  // sky with a fraction of the triangles; at that range single sprays are a few pixels anyway.
  const farCrowns=crowns.map((_,m)=>{
    const kind=kindOfModel(m);
    const definition=instances(models[m].farCrown,crownMaterial(kind),512,false,(kind<4?'Canopy conifer':'Canopy broadleaf')+' distant');
    definition.sectorSize=56;definition.cullMembers=cullCrowns;
    return {definition,...crownExtent(models[m].farCrown)};
  });
  // Crown shadows. Without them the floor under a closed canopy lay in full sun with only the limbs' stripes across it. The
  // detailed crowns are far too heavy to draw into the shadow map as well (it is redrawn several times a second as the sun
  // moves: 30 to 60 ms more a redraw at the canopy station), so every tree in shadow range casts from its light crown
  // instead. three.js draws a shadow caster wherever it draws the object, so the stand-in's material sends every vertex
  // outside the view (nothing is rasterised). The shadow pass takes its alpha map, cut-off and side (three.js copies them
  // from the object's material into the depth material), so it carries the crown's: the sprays cast sprays, not cards.
  const crownCasters=new Map<THREE.Material,THREE.MeshBasicMaterial>(),casterGeometries:THREE.BufferGeometry[]=[];
  // The vertex shader alone still ran for every stand-in vertex in the view's pass and the water's reflection (100 to 160 thousand
  // triangles at a forest station) to send them nowhere. Each stand-in has a geometry of its own over the light crown's buffers;
  // its material empties its draw range just before each draw of a view (material.onBeforeRender, which the shadow pass does not
  // call), and every render starts by restoring it (scene.onBeforeRender), so the shadow pass, which three runs first, draws it whole.
  const castNothing=(_r:THREE.WebGLRenderer,_s:THREE.Scene,_c:THREE.Camera,geometry:THREE.BufferGeometry)=>{if(perfOn('casterRange'))geometry.drawRange.count=0;};
  const renderStart=scene.onBeforeRender,renderEnd=scene.onAfterRender;
  // Merged batches are filled for each render's camera before three.js culls and sorts (prepare), the stand-ins for the shadow
  // cameras as the shadow maps are about to be drawn (watchShadows), and the stand-ins are kept out of every other pass.
  scene.onBeforeRender=function(...args){
    renderStart.apply(this,args);for(const g of casterGeometries)g.drawRange.count=Infinity;
    watchShadows(args[0]);batchers[shown].prepare(args[2]);undergrowth.batches.prepare(args[2]);
  };
  scene.onAfterRender=function(...args){renderEnd.apply(this,args);batchers[shown].restore();undergrowth.batches.restore();};
  type ShadowMapRender=(lights:THREE.Light[],scene:THREE.Scene,camera:THREE.Camera)=>void;
  let shadowMap:(THREE.WebGLShadowMap&{render:ShadowMapRender})|undefined,shadowRender:ShadowMapRender|undefined,watching:ShadowMapRender|undefined;
  function watchShadows(renderer:THREE.WebGLRenderer){
    // three.js makes a new shadow map renderer after a lost context: watching only the first, no tree cast a shadow from then on.
    if(shadowMap===renderer.shadowMap)return;
    const map=shadowMap=renderer.shadowMap as THREE.WebGLShadowMap&{render:ShadowMapRender},render=shadowRender=map.render;
    map.render=watching=function(lights,s,camera){
      if(s===scene&&map.enabled&&(map.autoUpdate||map.needsUpdate)&&lights.length){
        batchers[shown].prepareShadow(lights);undergrowth.batches.prepareShadow(lights);
      }
      render.call(map,lights,s,camera);
    };
  }
  function standIn(source:THREE.BufferGeometry,visible:THREE.MeshStandardMaterial,name:string,capacity=512,depth?:THREE.Material){
    let caster=crownCasters.get(visible);
    if(!caster){
      caster=new THREE.MeshBasicMaterial({alphaMap:visible.alphaMap,alphaTest:.3,side:THREE.DoubleSide});caster.shadowSide=THREE.DoubleSide;caster.name=`${visible.name} (shadow only)`;
      caster.onBeforeCompile=shader=>{shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\ngl_Position=vec4(2.,2.,2.,1.);');};
      caster.customProgramCacheKey=()=>'silence-shadow-only';
      caster.onBeforeRender=castNothing;
      crownCasters.set(visible,caster);
    }
    const only=new THREE.BufferGeometry();
    for(const [n,attribute] of Object.entries(source.attributes))only.setAttribute(n,attribute);
    only.setIndex(source.index);only.boundingBox=source.boundingBox;only.boundingSphere=source.boundingSphere;casterGeometries.push(only);
    const definition=instances(only,caster,capacity,true,name);
    definition.sectorSize=56;definition.shadowOnly=true;definition.cullMembers=cullCrowns;definition.customDepthMaterial=depth;
    return definition;
  }
  // The crowns' shadows go with the bend too, through a depth material of their own (three.js hands it the alpha map).
  const crownDepths=new Map<THREE.Material,THREE.MeshDepthMaterial>();
  function crownDepth(visible:THREE.MeshStandardMaterial){
    let depth=crownDepths.get(visible);
    if(!depth){
      depth=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking,alphaMap:visible.alphaMap,alphaTest:.3,side:THREE.DoubleSide});
      walkBend.bend(depth);crownDepths.set(visible,depth);
    }
    return depth;
  }
  const crownShadows=farCrowns.map((far,m)=>{const leaves=crownMaterial(kindOfModel(m)) as THREE.MeshStandardMaterial;return standIn(far.definition.geometry,leaves,`${far.definition.name} shadow`,512,crownDepth(leaves));});
  // Past the hand-over a tree is its impostor, which casts nothing into the near sun map; its trunk still does, from here
  // (merged batching only: copied into one draw a model, and only the members the sun's box holds).
  const trunkShadows=farTrunks.map(far=>{
    const only=standIn(far.geometry,far.material as THREE.MeshStandardMaterial,`${far.name} far shadow`,trunkCapacity,rootDepth);
    const caster=only.material as THREE.MeshBasicMaterial;caster.side=THREE.FrontSide;caster.shadowSide=null;
    only.sectorSize=192;only.cullMembers=perfOn('trunkCull');return only;
  });

  // ---- Young growth (young-trees.ts), snags (snags.ts) and the floor round the trunks (floor-debris.ts).
  const youngModels=buildYoungTrees(),youngTime=windTime;
  const youngSources=[pineNeedles,spruceNeedles,birchLeaves,oakLeaves] as const;
  const youngLooks=youngSources.map((source,i)=>{
    const material=youngMaterial(source,youngTime,`Young ${SPECIES[i]}`,i<2?.3:1);
    fadeInstances(material,YOUNG_FADE,YOUNG_RANGE,'crown',[-1,9,4],undefined,forestScale.trees);
    const depth=youngDepthMaterial(source);walkBend.bend(material);walkBend.bend(depth);
    return {material,depth};
  });
  const young=youngModels.map(model=>{
    const look=youngLooks[model.species],name=`Young ${model.form} ${model.height.toFixed(1)} m`;
    const near=instances(model.near,look.material,420,false,name);near.sectorSize=56;near.cullMembers=cullCrowns;
    const far=instances(model.far,look.material,1400,false,`${name} distant`,undefined,1,false);
    return {model,near,far,shadow:standIn(model.far,look.material,`${name} shadow`,420,look.depth)};
  });
  const snagModels=buildSnags();
  const snags=snagModels.map((model,v)=>[model.geometry,model.far].map((geometry,low)=>{
    for(const name of rootAttributeNames)geometry.setAttribute(name,new THREE.InstancedBufferAttribute(new Float32Array(96*4),4).setUsage(THREE.DynamicDrawUsage));
    const definition=instances(geometry,snagBark,96,true,`Snag ${v+1}${low?' distant':''}`);
    definition.customDepthMaterial=rootDepth;definition.customDistanceMaterial=rootDistance;definition.sectorSize=192;definition.cullMembers=perfOn('trunkCull');
    return definition;
  }));
  const groundLayers=scene.userData.groundLayers as {color:THREE.Texture;surface:THREE.Texture}|undefined;
  const coneMaterial=new THREE.MeshStandardMaterial({map:spruceBark.map,vertexColors:true,roughness:.85});coneMaterial.name='Fallen cones';
  const twigMaterial=new THREE.MeshStandardMaterial({map:logBark.map,color:0xa4aa9c,vertexColors:true,roughness:.95});twigMaterial.name='Fallen twigs';
  const debrisLeaf=new THREE.MeshStandardMaterial({map:leafMaterial.map,normalMap:leafMaterial.normalMap,normalScale:leafMaterial.normalScale.clone(),vertexColors:true,side:THREE.DoubleSide,roughness:.88});
  debrisLeaf.color.copy(leafMaterial.color);
  const debrisLooks:Record<DebrisKind,[THREE.BufferGeometry,THREE.MeshStandardMaterial,number]>={
    moss:[cushionGeometry(41),cushionMaterial(groundLayers),1200],
    pineCone:[coneGeometry(.3),coneMaterial,600],spruceCone:[coneGeometry(.17),coneMaterial,900],
    pineSprig:[sprigGeometry(CONIFER_SPRAYS.pine[0].slice(0,4) as [number,number,number,number]),sprigMaterial(pineNeedles),1200],
    spruceSprig:[sprigGeometry(CONIFER_SPRAYS.spruce[4].slice(0,4) as [number,number,number,number]),sprigMaterial(spruceNeedles),1800],
    twig:[twigGeometry(),twigMaterial,700],leaf:[leafGeometry(),debrisLeaf,3000],
  };
  // Once per material: the two cones share one.
  for(const material of new Set(Object.values(debrisLooks).map(look=>look[1])))fadeInstances(material,DEBRIS_FADE,DEBRIS_RANGE);
  const debris=DEBRIS_KINDS.map(kind=>{
    const [geometry,material,capacity]=debrisLooks[kind];
    return instances(geometry,material,capacity,false,`Floor ${kind}`,2,.6,false);
  });
  const debrisOf=new WeakMap<Tree,Debris>();
  const stones = Array.from({length:9},(_,i)=>{
    const g=createRockGeometry(182+i*83),type=Math.floor(i/3);
    if(type===1)g.scale(1.18,.82,.96);if(type===2)g.scale(1.35,.56,.88);
    return ground(instances(g,stoneMaterials[type],180,true,['Mossy boulder','Weathered granite','Layered slate'][type],undefined,2.5,false));
  });
  const litter = instances(leafGeometry(), leafMaterial, 6500, false, 'Forest litter', 2, .8, false);
  const logs = ground(instances(logGeometry(), [logBark, woodMaterial], 200, true, 'Fallen logs', undefined, 5, false));
  const sticks = ground(instances(new THREE.CylinderGeometry(.013, .026, 1, 7, 2, false), logBark, 800, true, 'Forest sticks', undefined, 1, false));
  // The splintered one is torn wood (windfall.ts): points, not planks.
  const paleWood=paleWoodMaterial(logBark.normalMap);
  const stumps=[0,1,2].map(i=>ground(instances(i===1?tornStumpGeometry():stumpGeometry(i),[logBark,i===1?paleWood:woodMaterial],140,true,['Cut stump','Splintered snag','Hollow decayed stump'][i],undefined,2, false)));
  // The scanned pieces (nature-assets.ts) replace the procedural rocks, sticks, cut stumps and fallen logs once they have
  // loaded (behind the loading veil: the GLBs count as pending assets); the forest then rebuilds once. Until then, or if
  // they fail to load, the procedural pieces stand in. The tall splintered snag and the layered slate have no scan and stay.
  // Close up a scan runs out of texels: a 1.5 m boulder has about 250 px per metre at 2K where the screen resolves 393 at 2 m
  // (work/gfx/research/texture-audit.md). The ground's own lichen-rock layer (ground-layers.ts, already on the GPU for the
  // terrain's rock faces) is laid over it, projected three ways in world space at a finer scale than the scan, so no seam
  // of the scan's atlas shows: its normals perturb the scan's, its height darkens the crevices. It fades in inside 14 m.
  const rockDetail=(m:THREE.MeshStandardMaterial)=>{
    const layers=scene.userData.groundLayers as {color:THREE.Texture;surface:THREE.Texture}|undefined;
    if(!layers||!perfOn('rockDetail'))return;
    m.onBeforeCompile=shader=>{
      shader.uniforms.uDetailColor={value:layers.color};shader.uniforms.uDetailSurface={value:layers.surface};
      shader.vertexShader=`varying vec3 vDetailWorld,vDetailNormal;\n${shader.vertexShader}`.replace('#include <begin_vertex>',`#include <begin_vertex>
        vec4 detailWorld=vec4(transformed,1.);vec3 detailNormal=objectNormal;
        #ifdef USE_INSTANCING
          detailWorld=instanceMatrix*detailWorld;detailNormal=mat3(instanceMatrix)*detailNormal;
        #endif
        vDetailWorld=(modelMatrix*detailWorld).xyz;vDetailNormal=mat3(modelMatrix)*detailNormal;`);
      shader.fragmentShader=`uniform sampler2DArray uDetailColor,uDetailSurface;varying vec3 vDetailWorld,vDetailNormal;\n${shader.fragmentShader}`.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        float detailFade=1.-smoothstep(6.,14.,length(vViewPosition));
        if(detailFade>0.){
          // How well the scan itself resolves here: its texels per screen pixel along the direction where they are fewest (the
          // smaller singular value of the uv-to-pixel Jacobian). A scan's atlas gives steep and under faces few texels,
          // stretched along the surface, so a boulder was crisp in one spot and smeared in the next. Where that falls under
          // about one texel a pixel, the scan's own colour is softened (its stretched streaks go) and the detail takes over.
          vec2 scanSize=vec2(textureSize(map,0)),ux=dFdx(vMapUv)*scanSize,uy=dFdy(vMapUv)*scanSize;
          float ja=dot(ux,ux),jb=dot(ux,uy),jc=dot(uy,uy),scanTexels=sqrt(max(0.,.5*(ja+jc-sqrt((ja-jc)*(ja-jc)+4.*jb*jb))));
          float starved=(1.-smoothstep(.4,1.2,scanTexels))*detailFade;
          // Triplanar with whiteout blending (Golus, "Normal Mapping for a Triplanar Shader", 2017); the layer is 2 m a tile,
          // laid at 0.8 m so its grain is finer than the scan's.
          vec3 nW=normalize(vDetailNormal),w=pow(abs(nW),vec3(4.));w/=dot(w,vec3(1.));
          vec3 p=vDetailWorld/.8,s=sign(nW);
          vec3 tx=texture(uDetailSurface,vec3(p.zy,6.)).xyz,ty=texture(uDetailSurface,vec3(p.xz,6.)).xyz,tz=texture(uDetailSurface,vec3(p.xy,6.)).xyz;
          vec2 dx=tx.xy*2.-1.,dy=ty.xy*2.-1.,dz=tz.xy*2.-1.;
          vec3 nx=vec3(dx+nW.zy,abs(nW.x)),ny=vec3(dy+nW.xz,abs(nW.y)),nz=vec3(dz+nW.xy,abs(nW.z));
          nx.z*=s.x;ny.z*=s.y;nz.z*=s.z;
          vec3 detailN=normalize(nx.zyx*w.x+ny.xzy*w.y+nz.xyz*w.z);
          normal=normalize(normal+(viewMatrix*vec4(detailN-nW,0.)).xyz*(.6*detailFade+.6*starved));
          vec4 cd=texture(uDetailColor,vec3(p.zy,6.))*w.x+texture(uDetailColor,vec3(p.xz,6.))*w.y+texture(uDetailColor,vec3(p.xy,6.))*w.z;
          // The layer's own mean (its last mip), so its colour only varies the scan's, never shifts it.
          vec3 mean=textureLod(uDetailColor,vec3(.5,.5,6.),12.).rgb;
          float grain=dot(cd.rgb,vec3(.2126,.7152,.0722))/max(dot(mean,vec3(.2126,.7152,.0722)),.01);
          vec3 scan=texture(map,vMapUv).rgb,soft=texture(map,vMapUv,2.).rgb;
          diffuseColor.rgb*=mix(vec3(1.),soft/max(scan,vec3(.002)),.6*starved);
          diffuseColor.rgb*=mix(1.,clamp(grain,.65,1.4),.1*detailFade+.25*starved)*mix(1.,.72+.56*cd.a,.45*detailFade+.2*starved);
          roughnessFactor=mix(roughnessFactor,clamp(roughnessFactor*(.85+.3*(tx.z*w.x+ty.z*w.y+tz.z*w.z)),0.,1.),detailFade);
        }`);
    };
    m.customProgramCacheKey=()=>'silence-rock-detail-v2';
  };
  type Scanned={definition:VegetationBatchDefinition;variant:NatureVariant;foot:number};
  let scanned:{rocks:Scanned[][];pebbles:Scanned[];branches:Scanned[];stumps:Scanned[];trunk:Scanned}|undefined;
  let rescan=false,scansPending=true;
  // Windfall's own pieces (windfall.ts), round the scanned trunk: dissolving out with it.
  const windBark=new THREE.MeshStandardMaterial({color:0xa4aa9c,map:logBark.map,normalMap:logBark.normalMap,roughnessMap:logBark.roughnessMap,roughness:.98,vertexColors:true});
  windBark.name='Windfall bark';windBark.color.multiplyScalar(2);
  const torn=soilMaterial(),pebbled=stoneMaterial();
  for(const m of [windBark,torn,pebbled])fadeInstances(m,TRUNK_RANGE-8,TRUNK_RANGE,undefined,undefined,undefined,forestScale.trees);
  const [stubs,breaks,plates,pits]=[stubGeometry(),breakGeometry(),rootPlateGeometry(),pitGeometry()];
  const stubPieces=ground(instances(stubs,windBark,600,true,'Windfall stubs',undefined,1.5,false));
  const breakPieces=ground(instances(breaks,windBark,120,true,'Windfall breaks',undefined,2,false));
  const platePieces=ground(instances(plates,[torn,pebbled,windBark],100,true,'Windfall root plates',undefined,2.5,false));
  const pitPieces=ground(instances(pits,[torn,pebbled],100,false,'Windfall pits',undefined,2.5,false));
  let fallen:VegetationBatchDefinition|undefined;
  loadNature().then(n=>{
    if(disposed)return;
    const fade=(material:THREE.MeshStandardMaterial,range:number,detail=false)=>{
      const m=material.clone();if(detail)rockDetail(m);fadeInstances(m,range-8,range,undefined,undefined,undefined,range===PEBBLE_RANGE?UNSCALED:forestScale.trees);natureMaterials.push(m);
      if(leanPayload&&m.metalness===0&&m.metalnessMap===m.roughnessMap)m.metalnessMap=null;
      for(const map of [m.map,m.normalMap,m.roughnessMap,m.metalnessMap])if(map&&!textures.includes(map))textures.push(map);
      return m;
    };
    const set=(variants:NatureVariant[],material:THREE.MeshStandardMaterial,capacity:number,cast:boolean,name:string,radius:number,layer?:number)=>variants.map((variant,i)=>{
      geometries.push(variant.geometry);
      // Where a rock is seated from: the bottom tenth of its height. A scan was lifted off real ground, so it already has a
      // flat underside, and seating it on anything higher buries the uphill side.
      const box=variant.geometry.boundingBox!,foot=box.min.y+(box.max.y-box.min.y)*.1;
      return {definition:ground(instances(variant.geometry,material,capacity,cast,`${name} ${i+1}`,layer,radius,false)),variant,foot};
    });
    const rocks=set(n.rocks.variants,fade(n.rocks.material,ROCK_RANGE,true),80,true,'Scanned boulder',2.5);
    scanned={
      rocks:[rocks,rocks],
      pebbles:set(n.pebbles.variants,fade(n.rocks.material,PEBBLE_RANGE,true),400,false,'Scanned pebble',.3,2),
      branches:set(n.branches.variants,fade(n.branches.material,BRANCH_RANGE),320,true,'Scanned fallen branch',1,2),
      stumps:n.stumps.map(s=>set(s.variants,fade(s.material,STUMP_RANGE),140,true,'Scanned stump',2)[0]),
      trunk:set(n.trunk.variants,fade(n.trunk.material,TRUNK_RANGE),200,true,'Scanned fallen trunk',5)[0],
    };
    // Low things keep their foot's cover to an eighth of their height (ground-blend.ts); the boulders share one material.
    const boulder=rocks.reduce((t,s)=>t+s.variant.size.y,0)/rocks.length;
    for(const s of [...rocks,...scanned.stumps,scanned.trunk])blendIntoGround(s.definition.material as THREE.Material,groundMap,{rise:.07,spread:.7,tall:rocks.includes(s)?boulder:s.variant.size.y});
    // The trunk was photographed wet: its colour map averages 0.035 (linear), half the other scans and the forest floor
    // (0.07 to 0.10), and it read as charcoal. Brought to the level of dry dead bark.
    (scanned.trunk.definition.material as THREE.MeshStandardMaterial).color.setScalar(2);
    const tapered=taperedTrunk(scanned.trunk.variant.geometry);
    geometries.push(tapered);
    fallen=ground(instances(tapered,scanned.trunk.definition.material,200,true,'Scanned fallen tree',undefined,5,false));
    for(const s of [n.rocks,n.branches,...n.stumps,n.trunk])s.material.dispose();
    rescan=true;
  }).catch(error=>{
    if(disposed)return;
    if(leanPayload)stoneTextures(1);
    console.warn('Scanned forest scatter did not load; the procedural pieces stay.',error);
  })
    .finally(()=>{scansPending=false;});
  const natureMaterials:THREE.Material[]=[];
  /** Picks a variant from a list by a scatter item's own random numbers, so the same item always gets the same piece. */
  const pick=<T,>(list:T[],item:Scatter)=>list[Math.floor((((item.variant%1)*7.31+item.yaw*.913)%1)*list.length)%list.length];
  const pebbleCells=new WeakMap<ForestCell,Float32Array>();
  /**
   * Loose stones for one cell: scree at the foot of each boulder, and a scatter weighted to where the ground is stony or worn
   * (path margins, the rock mask), never on the trodden middle of a path, roads, banks, beaches or footprints. Six numbers a
   * stone: x, y, z, size, yaw, variant. A generator so the ground tests run inside the rebuild's time slice.
   */
  function* growPebbles(cell:ForestCell,cx:number,cz:number,pause:()=>boolean):Generator<void,Float32Array,void>{
    let seed=(Math.imul(cx,73856093)^Math.imul(cz,19349663)^0x2c1b3c6d)>>>0;
    const r=()=>{seed=(seed+0x6d2b79f5)>>>0;let t=seed;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};
    const out:number[]=[],variants=scanned!.pebbles.length;
    const add=(x:number,z:number,size:number)=>{if(exclusion(x,z)>.985)return;out.push(x,heightAt(x,z),z,size,r()*Math.PI*2,Math.floor(r()*variants));};
    for(const rock of cell.rubble){
      const count=Math.round(2+Math.min(rock.size,1.3)*10);
      for(let k=0;k<count;k++){const a=r()*Math.PI*2,d=rock.size*(1.05+r()*r()*1.6);add(rock.x+Math.cos(a)*d,rock.z+Math.sin(a)*d,.025+r()*r()*Math.min(.17,.05+rock.size*.12));}
    }
    for(let i=0;i<900;i++){
      if((i&31)===0&&pause())yield;
      const x=(cx+r())*CELL,z=(cz+r())*CELL,[worn,rock]=groundMasks(x,z);
      // Stones gather at the edge of a worn path (kicked aside), not on its trodden middle.
      if(r()>.035+rock*.5+worn*(1-worn)*1.6)continue;
      add(x,z,.02+r()*r()*r()*.13);
    }
    const loose=new Float32Array(out);pebbleCells.set(cell,loose);return loose;
  }

  const CELL=32,cells=new Map<string,ForestCell>();
  // What of a cell can give way: its young growth, and its trunks no thicker than YIELD_RADIUS.
  const cellStems=new WeakMap<ForestCell,Stem[]>();
  function stemsOf(cell:ForestCell){
    let list=cellStems.get(cell);
    if(!list){
      list=[];
      for(const item of cell.young){
        const {model}=young[youngModelOf(item.kind,item.tall,item.seed)],size=youngScale(model,item.tall,item.dense),reach=model.reach*size.width;
        // A bush has no one stem (model.stem 0): its many fan out, and are met a hand or so from the middle.
        list.push({x:item.x,y:item.y-.04,z:item.z,height:item.tall,radius:model.stem?model.stem*size.width:Math.min(.1,reach*.1),reach,...(model.stem?{}:{bush:true})});
      }
      for(const tree of cell.trees){
        const radius=hipRadius(tree);
        if(radius<=YIELD_RADIUS)list.push({x:tree.x,y:tree.y,z:tree.z,height:31*tree.height,radius,reach:radius,standing:true});
      }
      cellStems.set(cell,list);
    }
    return list;
  }
  /** The stems within `radius` of a walker, from the cells already here (none is built for this). */
  function stemsNear(x:number,z:number,radius:number,into:Stem[]){
    for(let cx=Math.floor((x-radius)/CELL);cx<=Math.floor((x+radius)/CELL);cx++)for(let cz=Math.floor((z-radius)/CELL);cz<=Math.floor((z+radius)/CELL);cz++){
      const cell=cells.get(`${cx},${cz}`);
      if(cell)for(const stem of stemsOf(cell))if((stem.x-x)**2+(stem.z-z)**2<radius*radius)into.push(stem);
    }
  }
  const colliders:Collider[]=[],solidColliders:SolidCollider[]=[];let collisionVersion=0;
  function buildCell(cx:number,cz:number):ForestCell{const cell=layout.cell(cx,cz);cells.set(`${cx},${cz}`,cell);return cell;}
  const propSurfaces=new WeakMap<Scatter,{geometry:THREE.BufferGeometry;surface:ReturnType<typeof createMeshSurface>}>();
  function surfaceFor(item:Scatter,geometry:THREE.BufferGeometry){
    let cached=propSurfaces.get(item);
    // Keyed on the mesh too: when the scans arrive, the same item is re-placed with a different piece.
    if(!cached||cached.geometry!==geometry){
      dummy.updateMatrix();
      cached={geometry,surface:createMeshSurface(geometry,dummy.matrix)};
      seatSource.note(item,geometry,dummy.matrix);
      propSurfaces.set(item,cached);
    }
    return cached.surface;
  }
  /** A windfall's branch stumps, and its root plate or splintered end, along the log from butt `a` to top `b`. */
  const along=new THREE.Vector3(),across=new THREE.Vector3(),over=new THREE.Vector3(),out=new THREE.Vector3();
  function dressWindfall(fall:'broken'|'uprooted',a:THREE.Vector3,b:THREE.Vector3,radius:number,x:number,z:number):number{
    along.subVectors(b,a).normalize();across.crossVectors(along,up).normalize();over.crossVectors(across,along);
    const roll=(k:number)=>{const s=Math.sin(x*12.9898+z*78.233+k*37.719)*43758.5453;return s-Math.floor(s);};
    // taperedTrunk: 1.18 of the radius at the butt, .66 at the top.
    for(let k=0;k<4;k++){
      const t=.24+.18*k+.12*roll(k),turn=(roll(k+9)-.5)*4;
      out.copy(over).multiplyScalar(Math.cos(turn)).addScaledVector(across,Math.sin(turn));
      dummy.position.lerpVectors(a,b,t);dummy.quaternion.setFromUnitVectors(up,out);dummy.scale.setScalar(radius*(1.18-.52*t)*(.7+.7*roll(k+17)));
      place(stubPieces,1.5);
    }
    alignAxis(along,'x');
    if(fall==='broken'){dummy.position.copy(b);dummy.scale.setScalar(radius*.68);place(breakPieces,2);return 0;}
    // A spruce's plate stands two or three metres tall: the butt sits a third of the way up it.
    const size=radius*(ROOT_PLATE[0]+ROOT_PLATE[1]*roll(31));
    dummy.position.copy(a).addScaledVector(along,-radius*.2);dummy.scale.setScalar(size);place(platePieces,2.5);
    // The pit it tore out of, on the ground in front of the plate, tipped with the slope.
    const px=a.x-along.x*size*.75,pz=a.z-along.z*size*.75,e=size*.6;
    out.set(heightAt(px-e,pz)-heightAt(px+e,pz),2*e,heightAt(px,pz-e)-heightAt(px,pz+e)).normalize();
    dummy.position.set(px,heightAt(px,pz),pz);dummy.quaternion.setFromUnitVectors(up,out);dummy.scale.setScalar(size*.8);place(pitPieces,2.5);
    return size;
  }
  /** The lowest point of a piece lying along x (length 1, centred) in each fifth of its length. */
  const undersides=new WeakMap<THREE.BufferGeometry,number[]>();
  function undersideOf(geometry:THREE.BufferGeometry){
    let low=undersides.get(geometry);
    if(low)return low;
    low=[0,0,0,0,0];
    const p=geometry.getAttribute('position');
    for(let i=0;i<p.count;i++){const k=Math.min(4,Math.max(0,Math.floor((p.getX(i)+.5)*5)));low[k]=Math.min(low[k],p.getY(i));}
    undersides.set(geometry,low);
    return low;
  }
  const basisX=new THREE.Vector3(),basisY=new THREE.Vector3(),basisZ=new THREE.Vector3(),basis=new THREE.Matrix4();
  /** Turns `dummy` so the piece's long axis (x or z) runs along `along`, keeping its own up as close to world up as it can. */
  function alignAxis(along:THREE.Vector3,axis:'x'|'z'){
    if(axis==='z'){basisZ.copy(along);basisX.crossVectors(up,basisZ).normalize();basisY.crossVectors(basisZ,basisX);}
    else{basisX.copy(along);basisZ.crossVectors(basisX,up).normalize();basisY.crossVectors(basisZ,basisX);}
    dummy.quaternion.setFromRotationMatrix(basis.makeBasis(basisX,basisY,basisZ));
  }
  const matrix = new THREE.Matrix4(); const dummy = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0), direction = new THREE.Vector3();
  const litterTransforms=new WeakMap<Scatter,Float32Array>();
  function litterFor(item:Scatter){
    let transforms=litterTransforms.get(item);
    if(transforms)return transforms;
    transforms=new Float32Array(7*16);
    for(let i=0;i<7;i++){
      const a=item.yaw+i*2.4,x=item.x+Math.cos(a)*(.15+i*.12),z=item.z+Math.sin(a)*(.15+i*.12);
      // Seat the cupped leaf at its lowest edge, tipped with the local bank.
      direction.set(heightAt(x-.09,z)-heightAt(x+.09,z),.18,heightAt(x,z-.09)-heightAt(x,z+.09)).normalize();
      dummy.position.set(x,heightAt(x,z)-.006,z);dummy.quaternion.setFromUnitVectors(up,direction);dummy.rotateY(a);
      dummy.scale.set(item.size*.85,1,item.size*(.65+i*.075));
      if(WORLD_V2&&structureClearance(x,z)<item.size*.1)dummy.scale.set(0,0,0);
      dummy.updateMatrix();dummy.matrix.toArray(transforms,i*16);
    }
    litterTransforms.set(item,transforms);
    return transforms;
  }
  const lastPosition = new THREE.Vector3(9999, 0, 9999);
  const lastRenderPosition = new THREE.Vector3(Infinity, 0, Infinity);
  let rendering = true;
  const reach = new THREE.Sphere();
  /** A kind culled piece by piece (`ground` above) is listed by where its mesh really reaches, not by its batch's radius. */
  function listed(definition: VegetationBatchDefinition, value: THREE.Matrix4, radius: number): VegetationBatchHandle | undefined {
    if (!definition.cullMembers) return vegetation.place(definition, value, radius);
    const geometry = definition.geometry;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    reach.copy(geometry.boundingSphere!).applyMatrix4(value);
    const handle = vegetation.allocate(definition, reach.center.x, reach.center.z, reach.radius, reach.center.y, reach.radius);
    if (handle) handle.mesh.setMatrixAt(handle.index, value);
    return handle;
  }
  function place(definition: VegetationBatchDefinition, radius = definition.radius ?? 1): VegetationBatchHandle | undefined {
    if (!rendering) return undefined;
    dummy.updateMatrix();
    return listed(definition, dummy.matrix, radius);
  }
  function placeMatrix(definition: VegetationBatchDefinition, value: THREE.Matrix4, radius = definition.radius ?? 1): VegetationBatchHandle | undefined {
    if (!rendering) return undefined;
    return listed(definition, value, radius);
  }
  const rootSample = new THREE.Vector3();
  const rootOffsets = new WeakMap<object, Float32Array>();
  /** The ground under a standing piece of wood at `key` (its foot at x, y, z, turned `turn`, scaled `wide` by `tall`). */
  function groundRoots(key: object, x0: number, y0: number, z0: number, turn: number, wide: number, tall: number, instance: number, mesh:THREE.InstancedMesh) {
    let offsets = rootOffsets.get(key);
    if (!offsets) {
      offsets = new Float32Array(16);
      const position = mesh.geometry.getAttribute('position');
      const c = Math.cos(turn), s = Math.sin(turn);
      const under = (x: number, z: number) => {
        rootSample.set(x0 + c * x + s * z, 0, z0 - s * x + c * z);
        return packedHeight((heightAt(rootSample.x, rootSample.z) - y0) / tall);
      };
      for (let i = 0; i < offsets.length; i++) {
        const a = i / offsets.length * Math.PI * 2;
        offsets[i] = under(position.getX(i) * wide, position.getZ(i) * wide) * 4096 + under(Math.cos(a) * ROOT_OUTER * wide, Math.sin(a) * ROOT_OUTER * wide);
      }
      rootOffsets.set(key, offsets);
    }
    for (let i = 0; i < rootAttributeNames.length; i++) {
      const attribute = mesh.geometry.getAttribute(rootAttributeNames[i]);
      const start = i * 4;
      attribute.setXYZW(instance, offsets[start], offsets[start + 1], offsets[start + 2], offsets[start + 3]);
    }
  }
  /**
   * Places the trees and their litter round `player` into the hidden copy and/or rebuilds the colliders, then swaps it on screen.
   * A generator so that update() can run it a slice a frame: with `sliced` it yields whenever the slice is used up.
   */
  function* build(player: THREE.Vector3, updateColliders:boolean, rebuildVisuals:boolean, sliced:boolean, slice=playSlice): Generator<void,void,void> {
    rendering=rebuildVisuals;
    if (rendering) { vegetation=batchers[1-shown]; vegetation.begin(); }
    const nextColliders:Collider[]=[],nextSolid:SolidCollider[]=[];
    let work=0;
    const pause=()=>sliced&&(++work&15)===0&&slice.over();
    // A band's outer or inner edge squared, at the forest's present scale (tree-range.ts forestScale), with room for the walk to the next rebuild.
    const scale=placedReach,within=(metres:number)=>(metres*scale+FOREST_BUFFER)**2,beyond=(metres:number)=>Math.max(0,metres*scale-FOREST_BUFFER)**2;
    const nearby:ForestCell[]=[],nearbyAt:[number,number][]=[],cx0=Math.floor(player.x/CELL),cz0=Math.floor(player.z/CELL);
    // Measure to the nearest point of a tile. A centre-only test also fetched empty outer cells beyond the terrain worker's
    // 112 m ring. One such cache miss builds nine cells of placements and their height maps on the page's thread.
    const range=rendering?Math.max(TREE_RANGE,TRUNK_RANGE*scale)+FOREST_BUFFER:TREE_COLLISION_RANGE;
    for(let dx=-4;dx<=4;dx++)for(let dz=-4;dz<=4;dz++){
      const cx=cx0+dx,cz=cz0+dz;
      const gapX=Math.max(0,Math.abs((cx+.5)*CELL-player.x)-CELL*.5),gapZ=Math.max(0,Math.abs((cz+.5)*CELL-player.z)-CELL*.5);
      if(gapX*gapX+gapZ*gapZ>range*range)continue;
      nearby.push(cells.get(`${cx},${cz}`)??buildCell(cx,cz));nearbyAt.push([cx,cz]);
      if(sliced&&slice.over())yield;
    }
    for(const [key] of cells){const [x,z]=key.split(',').map(Number);if(Math.abs(x-cx0)>5||Math.abs(z-cz0)>5)cells.delete(key);}
    // Merged batches (vegetation-batches.ts) draw each model's trunks in one draw, in the order the trees are placed: placed nearest
    // cell first, so that each draw runs front to back and a near trunk's pixels are not shaded over a far one already drawn there.
    // The colliders keep the layout's order (the collision world's buckets keep the order they were filled in).
    const nearFirst=rendering&&perfOn('vegetationMerge');
    const placing=nearFirst?nearby.map((cell,i)=>({cell,d:Math.hypot((nearbyAt[i][0]+.5)*CELL-player.x,(nearbyAt[i][1]+.5)*CELL-player.z)})).sort((a,b)=>a.d-b.d).map(o=>o.cell):nearby;
    for(const pass of nearFirst&&updateColliders?['colliders','trees']:['both'])for(const cell of pass==='colliders'?nearby:placing)for (const tree of cell.trees) {
      const distance2 = (tree.x - player.x) ** 2 + (tree.z - player.z) ** 2;
      if(pause())yield;
      if(updateColliders&&pass!=='trees'&&distance2<=TREE_COLLISION_RANGE**2){
        const radius=collisionRadius(tree);nextColliders.push({x:tree.x,z:tree.z,radius});
        nextSolid.push({kind:'capsule',ax:tree.x,az:tree.z,bx:tree.x,bz:tree.z,radius,minY:tree.y-.15,maxY:tree.y+31*tree.height,tag:'tree',barkContact:barkContactFor(tree),crownBase:tree.y+models[modelOf(tree)].crownBase*tree.height,
          ...(hipRadius(tree)<=YIELD_RADIUS?{yields:true}:{})});
      }
      if (pass==='colliders'||!rendering||distance2>(TREE_RANGE+FOREST_BUFFER)**2) continue;
      dummy.position.set(tree.x, tree.y, tree.z); dummy.rotation.set(0, treeYaw(tree), 0); dummy.scale.set(girth(tree), tree.height, girth(tree));
      dummy.updateMatrix();
      const model=modelOf(tree);
      const shadowOnly=distance2>within(handOver)&&perfOn('vegetationMerge');
      const trunkDefinition=shadowOnly?trunkShadows[model]:distance2<within(TRUNK_DETAIL_END)?trunks[model]:farTrunks[model];
      const treeInstance=vegetation.allocate(trunkDefinition,tree.x,tree.z,trunkReach[model]*girth(tree)+.5,tree.y+15.5*tree.height,16.5*tree.height+2.5);
      if(treeInstance){
        treeInstance.mesh.setMatrixAt(treeInstance.index,dummy.matrix);
        groundRoots(tree,tree.x,tree.y,tree.z,treeYaw(tree),girth(tree),tree.height,treeInstance.index,treeInstance.mesh);
      }
      if(shadowOnly)continue;
      // Inside the band both crowns are placed and the shader dissolves one into the other.
      const lod=true;
      for(const crown of [!lod||distance2<within(CROWN_PLACE_END)?crowns[model]:undefined,lod&&distance2>beyond(CROWN_PLACE_START)?farCrowns[model]:undefined]){
        if(!crown)continue;
        const crownInstance=vegetation.allocate(crown.definition,tree.x,tree.z,crown.horizontalRadius*girth(tree)+.5,
          tree.y+crown.centerY*tree.height,crown.verticalRadius*tree.height+.5);
        if(crownInstance)crownInstance.mesh.setMatrixAt(crownInstance.index,dummy.matrix);
      }
      if(distance2<Math.max(SHADOW_LEAST,SHADOW_RANGE*scale)**2){
        const shadow=farCrowns[model],caster=vegetation.allocate(crownShadows[model],tree.x,tree.z,shadow.horizontalRadius*girth(tree)+.5,tree.y+shadow.centerY*tree.height,shadow.verticalRadius*tree.height+.5);
        if(caster)caster.mesh.setMatrixAt(caster.index,dummy.matrix);
      }
    }
    // Young growth, snags (which collide as trunks do) and, close round the trunks, what lies on the floor.
    if (rendering) for (const cell of nearby) for (const item of cell.young) {
      if(pause())yield;
      const distance2 = (item.x - player.x) ** 2 + (item.z - player.z) ** 2;
      if (distance2 > within(YOUNG_RANGE)) continue;
      const {model,near,far,shadow}=young[youngModelOf(item.kind,item.tall,item.seed)],size=youngScale(model,item.tall,item.dense);
      dummy.position.set(item.x,item.y-.04,item.z);dummy.rotation.set(0,item.yaw,0);dummy.scale.set(size.width,size.height,size.width);dummy.updateMatrix();
      // (.8 past the crown: a bent one leans out that far.)
      const reach=model.reach*size.width+.8,middle=item.y+item.tall*.5,half=item.tall*.55+.3;
      for(const [definition,use] of [[near,distance2<within(CROWN_PLACE_END)],[far,distance2>beyond(CROWN_PLACE_START)],[shadow,distance2<(YOUNG_SHADOW*Math.min(1,scale))**2]] as const){
        if(!use)continue;
        const at=vegetation.allocate(definition,item.x,item.z,reach,middle,half);
        if(at)at.mesh.setMatrixAt(at.index,dummy.matrix);
      }
    }
    for (const cell of nearby) for (const item of cell.snags) {
      if(pause())yield;
      const distance2 = (item.x - player.x) ** 2 + (item.z - player.z) ** 2;
      if(updateColliders&&distance2<=TREE_COLLISION_RANGE**2){
        const radius=item.variant*1.1+.05;nextColliders.push({x:item.x,z:item.z,radius});
        nextSolid.push({kind:'capsule',ax:item.x,az:item.z,bx:item.x,bz:item.z,radius,minY:item.y-.15,maxY:item.y+item.size,tag:'tree'});
      }
      if(!rendering||distance2>(TREE_RANGE+FOREST_BUFFER)**2)continue;
      const v=snagModelOf(item.size),model=snagModels[v],wide=item.variant/model.radius,tall=item.size/model.height;
      const definition=snags[v][distance2<(TRUNK_DETAIL_END+FOREST_BUFFER)**2?0:1];
      dummy.position.set(item.x,item.y,item.z);dummy.rotation.set(0,item.yaw,0);dummy.scale.set(wide,tall,wide);dummy.updateMatrix();
      const at=vegetation.allocate(definition,item.x,item.z,model.reach*wide+.3,item.y+item.size*.5,item.size*.55+.5);
      if(at){at.mesh.setMatrixAt(at.index,dummy.matrix);groundRoots(item,item.x,item.y,item.z,item.yaw,wide,tall,at.index,at.mesh);}
    }
    if (rendering) for (const cell of nearby) for (const tree of cell.trees) {
      if(pause())yield;
      if((tree.x-player.x)**2+(tree.z-player.z)**2>(DEBRIS_RANGE+FOREST_BUFFER)**2)continue;
      let pieces=debrisOf.get(tree);
      if(!pieces)debrisOf.set(tree,pieces=layDebris({...tree,kind:tree.kind&7},angle=>rootEdge(tree,angle),heightAt,(x,z)=>exclusion(x,z)>.985));
      DEBRIS_KINDS.forEach((kind,k)=>{const list=pieces![kind];if(list)for(let i=0;i<list.length;i+=16)placeMatrix(debris[k],matrix.fromArray(list,i));});
    }
    if (rendering) for(const cell of nearby)for (const item of cell.scatter) {
      if(pause())yield;
      const distance2 = (item.x - player.x) ** 2 + (item.z - player.z) ** 2; if (distance2 > (34+FOREST_BUFFER+1)**2) continue;
      const transforms=litterFor(item);
      for(let l=0;l<transforms.length;l+=16)placeMatrix(litter,matrix.fromArray(transforms,l));
    }
    for(const cell of nearby)for (const item of cell.rubble) {
      if(pause())yield;
      if ((item.x - player.x) ** 2 + (item.z - player.z) ** 2 > within(ROCK_RANGE)) continue;
      const type=Math.min(2,Math.floor(item.variant)),form=Math.floor(item.yaw*2)%3,scan=scanned&&type<2?pick(scanned.rocks[type],item):undefined;
      const definition=scan?.definition??stones[type*3+form],foot=scan?.foot??-.30;
      // A scan already rests the way it lay: only a slight lean, so its flat underside stays against the slope. Scanned
      // boulders are lower than the old egg-shaped ones; a quarter more height is still well within how rocks vary.
      dummy.rotation.set((item.variant%1)*(scan?.06:.12),item.yaw,scan?.03:.07);
      if(scan)dummy.scale.set(item.size*1.1,item.size*1.38,item.size*1.1);else dummy.scale.setScalar(item.size);
      const placed=item as Scatter&{grounded?:{definition:VegetationBatchDefinition;y:number;minY:number;maxY:number;radius:number}};
      if(placed.grounded?.definition!==definition){
        const p=definition.geometry.attributes.position,samples:{x:number;y:number;z:number}[]=[],v=new THREE.Vector3();let minY=Infinity,maxY=-Infinity,radius=0;
        for(let i=0;i<p.count;i++){v.fromBufferAttribute(p,i).multiply(dummy.scale).applyQuaternion(dummy.quaternion);minY=Math.min(minY,v.y);maxY=Math.max(maxY,v.y);radius=Math.max(radius,Math.hypot(v.x,v.z));if(p.getY(i)<foot)samples.push({x:v.x,y:v.y,z:v.z});}
        const y=groundedOrigin(samples,item.x,item.z,heightAt,Math.max(.025,item.size*(scan?.07:.06)));placed.grounded={definition,y,minY:y+minY,maxY:y+maxY,radius};
      }
      const ground=placed.grounded;dummy.position.set(item.x,ground.y,item.z);
      place(definition,Math.max(2.5,ground.radius));
      if(updateColliders)nextSolid.push({kind:'capsule',ax:item.x,az:item.z,bx:item.x,bz:item.z,radius:ground.radius,minY:ground.minY,maxY:ground.maxY,tag:'rock',surfaceHeight:surfaceFor(item,definition.geometry)});
    }
    if(rendering&&scanned)for(let c=0;c<nearby.length;c++){
      const cell=nearby[c],[cx,cz]=nearbyAt[c];
      if(Math.hypot((cx+.5)*CELL-player.x,(cz+.5)*CELL-player.z)>PEBBLE_RANGE+FOREST_BUFFER+CELL*.71)continue;
      const loose=pebbleCells.get(cell)??(yield* growPebbles(cell,cx,cz,pause));
      for(let i=0;i<loose.length;i+=6){
        if(pause())yield;
        const x=loose[i],z=loose[i+2],size=loose[i+3],yaw=loose[i+4];
        if((x-player.x)**2+(z-player.z)**2>(PEBBLE_RANGE+FOREST_BUFFER)**2)continue;
        const scan=scanned.pebbles[loose[i+5]];
        // Bedded about a third of its depth into the soil, tipped as it fell.
        dummy.position.set(x,loose[i+1]-scan.variant.geometry.boundingBox!.min.y*size*.62,z);dummy.rotation.set((yaw*3.1%1-.5)*.5,yaw,(yaw*7.7%1-.5)*.5);dummy.scale.setScalar(size);
        place(scan.definition,.3);
      }
    }
    for(const cell of nearby)for (const item of cell.sticks) {
      if(pause())yield;
      if ((item.x - player.x) ** 2 + (item.z - player.z) ** 2 > (scanned?within(BRANCH_RANGE):44**2)) continue;
      const dx = Math.sin(item.yaw) * item.size * .5, dz = Math.cos(item.yaw) * item.size * .5;
      if(scanned){
        const scan=pick(scanned.branches,item);
        const a = new THREE.Vector3(item.x - dx, heightAt(item.x - dx, item.z - dz) - .012, item.z - dz);
        const b = new THREE.Vector3(item.x + dx, heightAt(item.x + dx, item.z + dz) - .012, item.z + dz);
        direction.subVectors(b, a); const length=direction.length(); direction.normalize();
        dummy.position.copy(a).add(b).multiplyScalar(.5); alignAxis(direction,'z'); dummy.scale.setScalar(length); place(scan.definition,1);
        if(updateColliders)nextSolid.push({kind:'capsule',ax:a.x,az:a.z,bx:b.x,bz:b.z,radius:scan.variant.size.x*length*.3,minY:Math.min(a.y,b.y)-.03,maxY:Math.max(a.y,b.y)+scan.variant.size.y*length,tag:'twig'});
        continue;
      }
      const a = new THREE.Vector3(item.x - dx, heightAt(item.x - dx, item.z - dz) + .022, item.z - dz);
      const b = new THREE.Vector3(item.x + dx, heightAt(item.x + dx, item.z + dz) + .022, item.z + dz);
      direction.subVectors(b, a); const length=direction.length(); direction.normalize();
      dummy.position.copy(a).add(b).multiplyScalar(.5); dummy.quaternion.setFromUnitVectors(up, direction); dummy.scale.set(item.variant, length, item.variant); place(sticks,1);
      if(updateColliders)nextSolid.push({kind:'capsule',ax:a.x,az:a.z,bx:b.x,bz:b.z,radius:item.variant*.026,minY:Math.min(a.y,b.y)-.03,maxY:Math.max(a.y,b.y)+item.variant*.026,tag:'twig'});
    }
    for(const cell of nearby)for (const item of cell.deadfall) {
      if(pause())yield;
      if ((item.x - player.x) ** 2 + (item.z - player.z) ** 2 > (scanned?within(TRUNK_RANGE):77**2)) continue;
      const dx = Math.sin(item.yaw) * item.size * .5, dz = Math.cos(item.yaw) * item.size * .5;
      if(scanned){
        // The scan is one 3 m trunk: stretched to the log's length, with its girth kept within a third of in proportion so
        // the bark is never visibly smeared round or along it.
        const t=scanned.trunk,half=Math.max(t.variant.size.y,t.variant.size.z)*.5;
        const girth=THREE.MathUtils.clamp(item.variant/half,item.size*.75,item.size*1.35),radius=half*girth;
        // Most have fallen whole or snapped, thinning to the top, with the stumps of their branches; a few were sawn.
        const fall=windfallOf(item.x,item.z),definition=fall==='cut'||!fallen?t.definition:fallen;
        // Each end rests on its own underside (the scan tapers: set by the butt's radius, the thin end hung in the air), and
        // where the ground sags or swells between them the whole log settles.
        const under=undersideOf(definition.geometry);
        const a = new THREE.Vector3(item.x - dx, heightAt(item.x - dx, item.z - dz) - under[0] * girth - .05, item.z - dz);
        const b = new THREE.Vector3(item.x + dx, heightAt(item.x + dx, item.z + dz) - under[4] * girth - .05, item.z + dz);
        let hangs=0;
        for(let k=1;k<4;k++)hangs=Math.max(hangs,a.y+(b.y-a.y)*k/4+under[k]*girth-heightAt(a.x+(b.x-a.x)*k/4,a.z+(b.z-a.z)*k/4));
        a.y-=Math.min(hangs,radius*.7);b.y-=Math.min(hangs,radius*.7);
        direction.subVectors(b, a); const length = direction.length(); direction.normalize();
        dummy.position.copy(a).add(b).multiplyScalar(.5); alignAxis(direction,'x'); dummy.scale.set(length, girth, girth); place(definition,5);
        const plate=fall==='cut'?0:dressWindfall(fall,a,b,radius,item.x,item.z);
        // The upturned plate is a wall of earth, not something to walk through.
        if(updateColliders&&plate){const rx=(b.z-a.z),rz=-(b.x-a.x),k=plate*.6/Math.hypot(rx,rz);nextSolid.push({kind:'capsule',ax:a.x-rx*k,az:a.z-rz*k,bx:a.x+rx*k,bz:a.z+rz*k,radius:.28,minY:a.y-plate,maxY:a.y+plate*.9,tag:'root plate'});}
        if(updateColliders)nextSolid.push({kind:'capsule',ax:a.x,az:a.z,bx:b.x,bz:b.z,radius,minY:Math.min(a.y,b.y)-radius,maxY:Math.max(a.y,b.y)+radius,tag:'fallen log',surfaceHeight:surfaceFor(item,definition.geometry)});
        continue;
      }
      const a = new THREE.Vector3(item.x - dx, heightAt(item.x - dx, item.z - dz) + item.variant * .66, item.z - dz);
      const b = new THREE.Vector3(item.x + dx, heightAt(item.x + dx, item.z + dz) + item.variant * .49, item.z + dz);
      direction.subVectors(b, a); const length = direction.length(); direction.normalize();
      dummy.position.copy(a).add(b).multiplyScalar(.5); dummy.quaternion.setFromUnitVectors(up, direction); dummy.scale.set(item.variant, length, item.variant); place(logs,5);
      if(updateColliders)nextSolid.push({kind:'capsule',ax:a.x,az:a.z,bx:b.x,bz:b.z,radius:item.variant,minY:Math.min(a.y,b.y)-item.variant,maxY:Math.max(a.y,b.y)+item.variant,tag:'fallen log',surfaceHeight:surfaceFor(item,logs.geometry)});
    }
    for(const cell of nearby)for(const item of cell.stumps){
      if(pause())yield;
      if((item.x-player.x)**2+(item.z-player.z)**2>65**2)continue;
      const type=Math.floor(item.variant*3),height=type===1?1.2+item.variant: .45+item.variant*.65;
      let base=item.y;
      for(let j=0;j<8;j++){const a=j*Math.PI*.25;base=Math.min(base,heightAt(item.x+Math.cos(a)*item.size,item.z+Math.sin(a)*item.size));}
      const scan=scanned&&type!==1?scanned.stumps[type===0?0:1]:undefined;
      if(scan){
        // A scan's unit half-width runs to the tips of its root flare; its cut face is about half that, and `size` is the
        // radius of the cut face.
        const s=item.size*1.75,tall=.85+(item.yaw*3.7%1)*.35,top=scan.variant.size.y*s*tall;
        dummy.position.set(item.x,base-.05,item.z);dummy.rotation.set(0,item.yaw,0);dummy.scale.set(s,s*tall,s);
        place(scan.definition,2);
        if(updateColliders)nextSolid.push({kind:'capsule',ax:item.x,az:item.z,bx:item.x,bz:item.z,radius:s*.5,minY:base-.1,maxY:base+top,tag:'stump',surfaceHeight:surfaceFor(item,scan.definition.geometry)});
        continue;
      }
      dummy.position.set(item.x,base-.06,item.z);dummy.rotation.set(0,item.yaw,0);dummy.scale.set(item.size,height,item.size);
      place(stumps[type],2);
      if(updateColliders)nextSolid.push({kind:'capsule',ax:item.x,az:item.z,bx:item.x,bz:item.z,radius:item.size*.91,minY:base-.1,maxY:base+height*(type===1?1.25:1.04),tag:'stump',surfaceHeight:surfaceFor(item,stumps[type].geometry)});
    }
    if(updateColliders){
      // Swapped in whole, so the collision world never sees half a forest.
      colliders.length=0;solidColliders.length=0;
      for(const c of nextColliders)colliders.push(c);
      for(const c of nextSolid)solidColliders.push(c);
      lastPosition.copy(player);collisionVersion++;
    }
    if (rendering) {
      vegetation.end();
      buffers[1-shown].visible=true;buffers[shown].visible=false;shown=1-shown;
      lastRenderPosition.copy(player);
      group.userData.species=trunks.map((definition,i)=>({name:definition.name,count:vegetation.count(definition)+vegetation.count(farTrunks[i])+vegetation.count(trunkShadows[i])}));
    }
    group.userData.cells=cells.size;
  }
  // The terrain worker supplies both the height grid and the accepted layout of every near tile. Wait for those results
  // before requesting the same cells here. The synchronous terrain fallback fills the same cache if workers are blocked.
  let starting=staged;
  if(!starting)runToEnd(build(spawn.clone(),true,true,false));
  let disposed = false;
  return {
    colliders,solidColliders,get collisionVersion(){return collisionVersion;},
    get ready(){return !starting;},
    /** Once a frame: growth gives way to the hikers (sim/world/stem-sway.ts hikersAbout). Returns the stems newly met. */
    walk:walkBend.update,
    /** Whether something bent moved this frame: the torch's shadow is drawn again. */
    get bending(){return walkBend.moving;},
    /** What the distant forest (far-forest.ts) draws its trees from: every model's trunk and full crown with their materials
     *  (the light crown's sprays left a third of an impostor's crown open and its limbs showing), and a tree's width. */
    impostorSource:{
      models:models.map((model,m)=>{const kind=kindOfModel(m);return {trunk:model.farTrunk,crown:model.farCrown,bark:kind<2?pineBark:kind<4?spruceBark:kind<6?birchBark:oakBark,leaves:crownMaterial(kind),share:kind<4?NEEDLE_SHARE:1};}),
      modelOf:(kind:number,seed:number)=>modelOf({kind,seed} as Tree),
      girth:(kind:number,height:number,width:number)=>girth({kind,height,width} as Tree),
      /** The host's distant Listener uses the same trunk radius as a player in that stand. */
      radius:(kind:number,height:number,width:number,seed:number)=>collisionRadius({kind,height,width,seed} as Tree),
      textures,
      /** The undergrowth's plants for the far plants (far-plants.ts), once loaded. */
      get plants(){return undergrowth.impostorSource;},
      /** The forest floor's other things, once the scans are in: the very pieces and materials drawn near, and how an item picks
       *  its piece (far-scatter.ts places them as below). */
      get scatter(){
        if(!scanned)return undefined;
        const piece=(s:Scanned)=>({geometry:s.variant.geometry,material:s.definition.material as THREE.Material,foot:s.foot,size:s.variant.size});
        const proc=(d:VegetationBatchDefinition)=>({geometry:d.geometry,material:d.material as THREE.Material|THREE.Material[],foot:-.3,size:new THREE.Vector3(1,1,1)});
        return {rocks:scanned.rocks[0].map(piece),stones:stones.slice(6,9).map(proc),stumps:[piece(scanned.stumps[0]),proc(stumps[1]),piece(scanned.stumps[1])],
          trunk:piece(scanned.trunk),branches:scanned.branches.map(piece),pick:(count:number,variant:number,yaw:number)=>Math.floor((((variant%1)*7.31+yaw*.913)%1)*count)%count};
      },
    },
    /** Dev: the near-to-light crown band in metres (x start, y end), live. */
    crownBand:crownBand.value,
    warmupTextures(renderer: THREE.WebGLRenderer) {
      // These scanned rock variants can first enter the camera on a ring
      // refresh. Upload their maps while the loading veil is still visible.
      for (const material of stoneMaterials.slice(scanned && leanPayload ? 2 : 1)) {
        for (const map of [material.map, material.normalMap, material.roughnessMap]) {
          if (map && map.image?.width > 0) renderer.initTexture(map);
        }
      }
      // Every other map the forest owns (bark, birch and oak, needles, broadleaf, litter) reaches the GPU in the same frames: left to the
      // first draw, each one stalls the frame in which the first birch or oak comes into view for 50-100 ms.
      if (perfOn('streamWarmup')) for (const map of textures) if (map.image?.width > 0 && map.image?.complete !== false) renderer.initTexture(map);
    },
    update(time: number, player: THREE.Vector3) {
      if(disposed)return false;
      windTime.value = time;
      forestEye.value.copy(player);
      // The impostors stand (far-forest.ts): the streamed trees hand over to them nearer, and the next rebuild places accordingly.
      // (With ?perf-off=forestPrograms the band is written into each shader and stays.)
      if(handOver===TREE_RANGE&&sharePrograms&&!DEV_TREE_RANGE&&!DEV_TREE_HAND&&scene.userData[IMPOSTORS_STAND]){
        handOver=TREE_HAND_NEAR[1];treeBand.set(TREE_HAND_NEAR[0]**2,TREE_HAND_NEAR[1]**2);rescan=true;
      }
      // The settings moved the hand-overs: nearer takes effect at once, farther once the forest is placed that far.
      const wanted=handOver===TREE_RANGE?1:wantedReach(scene);
      if(wanted!==placedReach){placedReach=wanted;rescan=true;forestScale.trees.value=Math.max(forestScale.trees.value,1/wanted**2);}
      if(starting){
        const coverage=terrain!();
        if(coverage.pendingNear>0){
          // The smaller plant ring can run while the worker is still building the outer tiles.
          if(coverage.detailRadius>=undergrowth.layoutRadius)undergrowth.update(time,player);
          return false;
        }
      }
      const slice=starting?startupSlice:playSlice;
      if(!job){
        const changed=rescan||player.distanceToSquared(lastPosition)>20;
        const rebuilt=rescan||player.distanceToSquared(lastRenderPosition)>FOREST_STEP**2;rescan=false;
        if(changed||rebuilt){job=build(player.clone(),changed,rebuilt,perfOn('slicedForest'),slice);jobVisuals=rebuilt;jobReach=placedReach;}
      }
      let swapped=false;
      const worked=!!job;
      if(job){
        // The trees on screen only reach the edge of the fog while the player is within FOREST_BUFFER of where they were placed.
        // Past that (a jump, flying, or a very low frame rate) the rest of the rebuild is done now rather than show the gap.
        const late=!starting&&player.distanceToSquared(lastRenderPosition)>(FOREST_BUFFER-.25)**2;
        if(late)runToEnd(job);
        if(late||runSlice(job,slice)){swapped=jobVisuals;job=undefined;if(swapped)forestScale.trees.value=1/Math.min(jobReach,placedReach)**2;}
      }
      undergrowth.update(time, player, worked);
      if(starting&&!job&&!rescan&&!scansPending&&undergrowth.planted&&player.distanceToSquared(lastRenderPosition)<=FOREST_STEP**2)starting=false;
      return swapped;
    },
    dispose() {
      if (disposed) return; disposed = true; job = undefined; undergrowth.dispose(); scene.remove(group);
      scene.onBeforeRender=renderStart;scene.onAfterRender=renderEnd;if(shadowMap&&shadowMap.render===watching)shadowMap.render=shadowRender!; for (const b of batchers) b.dispose(); geometries.forEach(g => g.dispose()); textures.forEach(t => t.dispose());
      for (const map of [stonesMaterial.map, stonesMaterial.normalMap, stonesMaterial.roughnessMap]) map?.dispose();
      [birchBark, oakBark, logBark, pineBark, spruceBark, ...rootWood, pineNeedles, spruceNeedles, oakLeaves, birchLeaves, ...crownCasters.values(), ...crownDepths.values(), ...stoneMaterials, leafMaterial, woodMaterial, rootDepth, rootDistance, ...natureMaterials,
        snagBark, windBark, torn, pebbled, paleWood, ...youngLooks.flatMap(l => [l.material, l.depth]), ...Object.values(debrisLooks).map(l => l[1])].forEach(m => m.dispose());cells.clear();
    },
  };
}
