import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { WORLD_RADIUS } from '../../sim/world/world';
import { createEcology, HERBS, WISPS, shapeOf, SHAPES, stretchOf, tintOf, type Flora, type GrownPlant } from '../../sim/world/ecology';
import type { LayoutCell, LayoutTree } from '../../sim/world/placement';
import { createVegetationBatcher, type VegetationBatchDefinition } from './vegetation-batches';
import { createSlice, runSlice, runToEnd, type Slice } from '../../core/time-slice';
import { perfOn } from '../../core/perf-flags';
import { INSTANCE_CULL_HEADER, instanceCullGLSL, instanceCullSwitch } from './instance-cull';
import { foliageLite, leafCover } from './foliage-shading';
import { lodDitherGLSL } from './lod-dither';
import { forestScale, wantedReach } from './tree-range';
import { TREAD_SLOTS, treadUniforms, type TreadUniforms } from './walk-bend';
import { cardsGeometry, cardsOf, grassTuft, sedgeTuft, levelOfDetail, variantLayout, type Card, type PlantShape, type VariantLayout, herb, wisp } from './floor-cards';
import { paintFoliage } from './floor-textures';

/**
 * The floor's plants as ecology.ts grows them, drawn from our own cards (public/plantassets/floor) and the scanned fern: one
 * material, a draw per group of kindred plants and level of detail, whatever the shape (floor-cards.ts). Each level dissolves
 * into the next on the screen-space dither every hand-over uses (lod-dither.ts), and the farthest into the plant's own impostor
 * (far-plants.ts). The wind moves them, a walker brushes them aside, their feet take the ground's colour, the near ones cast
 * sun shadows.
 */

/** Groups that share a card layout, and so a draw. */
const GROUPS = ['low', 'bracken', 'sedge', 'bramble', 'grass', 'herb', 'wisp'] as const;
type Group = typeof GROUPS[number] | 'fern';
/** Where each plant's shapes are in its group's layout. */
const PLACE: Record<Flora, readonly [Group, number]> = {
  bilberry: ['low', 0], heather: ['low', SHAPES.bilberry], lichen: ['low', SHAPES.bilberry + SHAPES.heather],
  bracken: ['bracken', 0], sedge: ['sedge', 0], marram: ['sedge', 0], bramble: ['bramble', 0],
  grass: ['grass', 0], tuft: ['grass', SHAPES.grass], fern: ['fern', 0], herb: ['herb', 0], wisp: ['wisp', 0],
};
/** Each group's level boundaries in metres from the eye: the modelled plant to the first, the thinned one to the second, the few
 * broad cards to the third, where the impostors take over. */
const REACH: Record<Group, readonly [number, number, number]> = {
  // The low layer's plants are 5 to 25 cm: past 20 m they are a few pixels of the ground's own colour. The fern is whole
  // to 6.5 m and its own picture from 22 m (1455 and 292 triangles a fern against 2): what that saves lets the ferns stand
  // touching, and the sedge's shorter ranges pay for its belts.
  low: [12, 26, 40], bracken: [14, 30, 48], sedge: [10, 20, 32], bramble: [14, 30, 46], grass: [9, 18, 30], fern: [6.5, 22, 22], herb: [7, 13, 20], wisp: [7, 14, 21],
};
/** Instances a group can show at once, level by level. */
const CAPACITY: Record<Group, readonly [number, number, number]> = {
  low: [4200, 13000, 19000], bracken: [900, 2800, 4200], sedge: [1400, 3800, 5000], bramble: [200, 600, 900], grass: [2600, 5000, 6600], fern: [520, 1800, 0],
  herb: [2600, 7000, 9000], wisp: [7000, 15000, 17000],
};
/** How far the plants sink into the moss and litter, m. */
const SINK: Record<Flora, number> = { bilberry: .025, heather: .022, lichen: .012, bracken: .02, sedge: .025, marram: .04, bramble: .02, grass: .018, tuft: .012, fern: .012, herb: .004, wisp: .004 };
/** Wind (bend per metre of height squared), the height over which the foot takes the ground's colour, and light through the leaf. */
const LOOK: Record<Group, { wind: number; foot: number; through: number }> = {
  low: { wind: .2, foot: .08, through: .8 }, bracken: { wind: .08, foot: .14, through: 1.1 }, sedge: { wind: .3, foot: .1, through: .9 },
  bramble: { wind: .06, foot: .1, through: .9 }, grass: { wind: .55, foot: .09, through: 1 }, fern: { wind: .14, foot: .09, through: 1 },
  herb: { wind: .12, foot: .015, through: .8 }, wisp: { wind: .4, foot: .04, through: 1 },
};
/** What a turned leaf goes to, times its own brightness: bilberry red, grasses and sedge straw. */
const TURN: Record<Group, readonly [number, number, number]> = {
  low: [1.75, .62, .38], bracken: [1.6, 1, .5], sedge: [1.75, 1.3, .62], bramble: [1.55, .8, .42], grass: [1.8, 1.36, .66], fern: [1.6, 1.05, .5], herb: [1.75, .62, .38], wisp: [1.8, 1.36, .66],
};
/** The colour of the sun's light through a leaf, one for every plant of the floor (a live uniform: tune it with the sun). */
export const plantThroughLight = { value: new THREE.Color(.95, 1, .55) };
/** How much of a smooth surface's shine a leaf or a blade keeps. */
const SHEEN = .3;
/** A leaf is where its alpha passes this. */
const CUTOFF = .43;
const CELL = 6.4, STREAM_STEP = 3.5, STREAM_BUFFER = 4.5;
const RANGE = Math.max(...Object.values(REACH).map(r => r[2]));

/** A plant ready to place: where, its turned and scaled axes, the ground's slope and colour, shape, autumn and tint. */
const STRIDE = 23;
type Cell = Partial<Record<Group, number[]>>;

/**
 * A lighter copy of a mesh for far away: every point is snapped to a grid and points sharing a cell become one, so
 * triangles smaller than a cell vanish. The cell is grown until at most `keep` of the triangles are left. It works on
 * meshes of loose cards (the fern's fronds), where collapsing edges one at a time cannot get far.
 */
function gridSimplify(source: THREE.BufferGeometry, keep: number) {
  const geometry = source.index ? source : mergeVertices(source), position = geometry.attributes.position, index = geometry.index!;
  geometry.computeBoundingBox();
  const size = geometry.boundingBox!.getSize(new THREE.Vector3()), names = Object.keys(geometry.attributes), target = index.count / 3 * keep;
  let best: { firsts: number[]; triangles: number[] } | undefined;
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
    best = { firsts, triangles };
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

/** A model for the far plants' impostors (far-plants.ts). */
type Model = { geometry: THREE.BufferGeometry; material: THREE.Material };

export function createUndergrowth(
  scene: THREE.Scene,
  heightAt: (x: number, z: number) => number,
  exclusion: (x: number, z: number, beach?: boolean) => number,
  /** The forest layout's 32 m cells (trees, rocks, logs, stumps): the plants grow round them. */
  layoutCell: (cx: number, cz: number) => LayoutCell,
  _rootEdge: (tree: LayoutTree, angle: number) => number,
  staged = false,
  /** Where hikers stepped a moment ago (walk-bend.ts). */
  tread: TreadUniforms = treadUniforms(),
) {
  const group = new THREE.Group();
  group.name = 'Photographic forest understory';
  scene.add(group);
  const textures = new Set<THREE.Texture>();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  // Two copies of the ring of plants. One is on screen while the other is rebuilt a few milliseconds per frame (game/core/time-slice.ts), and
  // they swap when it is whole; rebuilt in one go, the ring cost 8 to 60 ms every 4 m of walking.
  const buffers = [new THREE.Group(), new THREE.Group()];
  buffers[1].visible = false; group.add(buffers[0], buffers[1]);
  const options = { shareStatic: perfOn('vegetationShare'), merge: () => false };
  const batchers = [createVegetationBatcher(buffers[0], undefined, options), createVegetationBatcher(buffers[1], undefined, options)];
  let shown = 0, target = 0, vegetation = batchers[0], job: Generator<void, void, void> | undefined;
  const playSlice = createSlice(3), startupSlice = createSlice(15), warmSlice = createSlice(1.5);
  let definitionSerial = 0;
  const timeUniform = { value: 0 };
  const eyeUniform = { value: new THREE.Vector3(0, 2, 12) };
  /** Towards the sun, or by night the moon (sky.ts puts it opposite). */
  const sunUniform = { value: new THREE.Vector3(0, 1, 0) };
  const warmCells: { cx: number; cz: number; key: string; distance2: number }[] = [];
  const lastPosition = new THREE.Vector3(Infinity, 0, Infinity);
  /** The scale of the bands the next ring is placed at (forestScale.plants is what the shaders fade at). */
  let placedReach = 1;
  let disposed = false, loaded = false, failed = false;
  const ecology = createEcology({ heightAt, exclusion, layoutCell, radius: WORLD_RADIUS }, CELL);

  /** A level's batches: [near, mid, far] per group; the fern's per variant. */
  const levels: Record<string, VegetationBatchDefinition[]> = {};
  const ferns: VegetationBatchDefinition[] = [], farFerns: VegetationBatchDefinition[] = [];
  const impostors: { flora: Flora; range: number; models: Model[]; as?: Flora }[] = [];

  const track = <T extends THREE.Texture>(texture: T) => { texture.anisotropy = 8; textures.add(texture); return texture; };

  /**
   * The one look of every plant on the floor. `band`: metres from the eye [in from, in to, out from, out to] over which the
   * level dissolves in and out (in to 0: from the eye). `merged`: its vertices come from the group's layout texture.
   */
  function plantMaterial(source: THREE.MeshStandardMaterial, kind: Group, band: readonly [number, number, number, number], layout?: VariantLayout, layoutMap?: THREE.DataTexture) {
    const material = source.clone();
    materials.push(material);
    const uniforms: Record<string, THREE.IUniform> = {
      uPlantBand: { value: new THREE.Vector4(...band) }, uPlantMotion: { value: new THREE.Vector2(LOOK[kind].wind, LOOK[kind].foot) },
      uPlantThrough: { value: LOOK[kind].through }, uPlantThroughColour: plantThroughLight, uPlantTurnColour: { value: new THREE.Vector3(...TURN[kind]) },
      uPlantSheen: { value: SHEEN },
      uPlantVertices: { value: layoutMap ?? null }, uPlantVertexCount: { value: layout?.count ?? 0 },
      // The top and the reach of the group's plants at size 1, for the instances' own frustum test (instance-cull.ts).
      uPlantExtent: { value: layout ? new THREE.Vector2(layout.box.max.y + .15, Math.hypot(Math.max(-layout.box.min.x, layout.box.max.x), Math.max(-layout.box.min.z, layout.box.max.z)) + .1) : new THREE.Vector2(1.25, 1.3) },
    };
    // For A/B measurements in a development build (a level forced on at any distance, say).
    material.userData.plant = uniforms;
    const vertex = (shader: THREE.WebGLProgramParametersWithUniforms) => {
      Object.assign(shader.uniforms, uniforms, tread, { uLeafCover: leafCover, uUnderstoryTime: timeUniform, uUnderstoryEye: eyeUniform, uPlantReach: forestScale.plants, uInstanceCull: instanceCullSwitch, uPlantSun: sunUniform });
      // A clump's own sprigs do not shadow it (its occlusion is in its vertex colour): the sun's shadow is looked up 22 cm
      // towards the sun. With them, a heather tuft at 12 m measured .63 of the same tuft's brightness without (.109 against
      // .173), while its thinner far copies escaped most of it, and distant tufts read as dark blobs. Trees' shadows stay.
      shader.vertexShader = `uniform vec3 uPlantSun;\n${shader.vertexShader}`.replace('#include <shadowmap_vertex>', THREE.ShaderChunk.shadowmap_vertex.replace(
        'directionalLightShadows[ i ].shadowNormalBias, 0 );', 'directionalLightShadows[ i ].shadowNormalBias, 0 ) + vec4( uPlantSun * .22, 0 );'));
      const fetch = layout ? `{int t=(int(plantData.x+.5)*uPlantVertexCount+gl_VertexID)*3,w=textureSize(uPlantVertices,0).x;
          vec4 a=texelFetch(uPlantVertices,ivec2(t%w,t/w),0),b=texelFetch(uPlantVertices,ivec2((t+1)%w,(t+1)/w),0),c=texelFetch(uPlantVertices,ivec2((t+2)%w,(t+2)/w),0);
          plantPosition=a.xyz;plantNormal=b.xyz;plantUv=vec2(a.w,b.w);vPlantAO=c.r;}`
        : 'plantPosition=position;plantNormal=normal;plantUv=uv;vPlantAO=1.;';
      shader.vertexShader = `uniform highp sampler2D uPlantVertices;uniform int uPlantVertexCount;uniform vec4 uPlantBand;uniform float uPlantReach;uniform vec2 uPlantMotion,uPlantExtent;
        uniform float uUnderstoryTime;uniform vec3 uUnderstoryEye;
        uniform vec4 uTread[${TREAD_SLOTS}];uniform vec4 uTreadZone;uniform int uTreadCount;
        ${INSTANCE_CULL_HEADER}
        attribute vec2 plantSlope;attribute vec3 plantSoil;attribute vec2 plantData;
        varying vec3 vPlantSoil;varying float vPlantHeight,vPlantAO,vPlantFadeIn,vPlantFadeOut;varying float vPlantAway;flat varying float vPlantSeed,vPlantAutumn;
        vec3 plantPosition,plantNormal;vec2 plantUv;
        ${shader.vertexShader}`
        .replace(/void main\s*\(\s*\)\s*\{/, `void main(){
        vPlantFadeIn=1.;vPlantFadeOut=1.;
        #ifdef USE_INSTANCING
          vec2 plantAway=instanceMatrix[3].xz-uUnderstoryEye.xz;float plantD2=dot(plantAway,plantAway);
          // The bands' own scale of distance (tree-range.ts forestScale).
          float plantBandD2=plantD2*uPlantReach;
          if(uPlantBand.y>0.)vPlantFadeIn=smoothstep(uPlantBand.x*uPlantBand.x,uPlantBand.y*uPlantBand.y,plantBandD2);
          vPlantFadeOut=1.-smoothstep(uPlantBand.z*uPlantBand.z,uPlantBand.w*uPlantBand.w,plantBandD2);
          if(vPlantFadeIn<=0.||vPlantFadeOut<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
        #endif
        ${instanceCullGLSL(-.1, 'uPlantExtent.x', 'uPlantExtent.y')}`)
        .replace('#include <uv_vertex>', `${fetch}
        #define uv plantUv
        #include <uv_vertex>
        #undef uv`)
        .replace('#include <beginnormal_vertex>', '#define normal plantNormal\n#include <beginnormal_vertex>\n#undef normal')
        .replace('#include <begin_vertex>', `
        vec3 transformed=plantPosition;
        vPlantSoil=plantSoil;vPlantAutumn=plantData.y;vPlantHeight=.1;vPlantSeed=.5;vPlantAway=0.;
        #ifdef USE_INSTANCING
          vec3 plantRoot=instanceMatrix[3].xyz;mat3 plantBasis=mat3(instanceMatrix);
          float plantScaleY=max(.01,length(instanceMatrix[1].xyz));
          // Each root follows the local ground plane, the river banks included.
          transformed.y+=dot((plantBasis*transformed).xz,plantSlope)/plantScaleY;
          float h=max(0.,plantPosition.y);
          float wind=sin(uUnderstoryTime*.77+plantRoot.x*.27+plantRoot.z*.19);
          float flutter=sin(uUnderstoryTime*2.3+plantRoot.x*.71+h*19.+plantPosition.x*11.);
          transformed.x+=(wind*.7+flutter*.18)*h*h*uPlantMotion.x;
          transformed.z+=cos(uUnderstoryTime*.59+plantRoot.z*.34)*h*h*uPlantMotion.x*.35;
          // A walker brushes them aside and treads them down: at once under this eye, and where any hiker stepped in the last
          // few seconds they stay down a moment and rise (each point: place, strength, height of the feet).
          float trod=0.;vec2 trodAway=vec2(0.);
          if(uTreadCount>0&&plantRoot.x>uTreadZone.x&&plantRoot.z>uTreadZone.y&&plantRoot.x<uTreadZone.z&&plantRoot.z<uTreadZone.w){
            for(int i=0;i<${TREAD_SLOTS};i++){
              if(i>=uTreadCount)break;
              vec2 off=plantRoot.xz-uTread[i].xy;float d=length(off);
              float w=uTread[i].z*(1.-smoothstep(.2,.75,d))*step(abs(plantRoot.y-uTread[i].w),1.2);
              if(w>0.){trodAway+=off/max(d,.08)*w;trod=1.-(1.-trod)*(1.-w);}
            }
          }
          float plantD=sqrt(plantD2),brush=1.-smoothstep(.2,.85,plantD),press=brush+(1.-brush)*trod;
          if(press>0.){
            vec2 away=plantAway/max(plantD,.08)*brush+trodAway/max(length(trodAway),1.)*(1.-brush);
            vec3 push=vec3(away.x,0.,away.y)*h*plantScaleY*.72;
            vec3 inverseScale=vec3(dot(plantBasis[0],plantBasis[0]),dot(plantBasis[1],plantBasis[1]),dot(plantBasis[2],plantBasis[2]));
            transformed+=transpose(plantBasis)*push/max(inverseScale,vec3(.001));
            transformed.y-=h*.3*press;
          }
          vPlantHeight=(transformed.y-dot((plantBasis*plantPosition).xz,plantSlope)/plantScaleY)*plantScaleY;
          vPlantSeed=fract(sin(dot(plantRoot.xz,vec2(12.9898,78.233)))*43758.5453);
          vPlantAway=smoothstep(11.,26.,plantD);
        #endif`);
    };
    const cut = `float alphaWidth=max(fwidth(diffuseColor.a),.0001);
      diffuseColor.a=smoothstep(alphaTest-alphaWidth,alphaTest+alphaWidth,diffuseColor.a);
      if(diffuseColor.a<max(.003,uLeafCover)||lodFadeDiscard(vPlantFadeIn,vPlantFadeOut))discard;`;
    const head = `uniform float uLeafCover;varying vec3 vPlantSoil;varying float vPlantHeight,vPlantAO,vPlantFadeIn,vPlantFadeOut,vPlantAway;flat varying float vPlantSeed,vPlantAutumn;\n${lodDitherGLSL}\n`;
    material.onBeforeCompile = shader => {
      vertex(shader);
      shader.fragmentShader = `uniform vec3 uPlantTurnColour,uPlantThroughColour;uniform float uPlantThrough,uPlantSheen;uniform vec2 uPlantMotion;${head}${shader.fragmentShader}`
        // A leaf's normals are bent to the sky: the same from both faces.
        .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
        .replace('#include <alphatest_fragment>', cut)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
          #ifdef USE_MAP
          // Autumn, leaf by leaf (a cell of the atlas is about a leaf): some gone red or straw.
          if(vPlantAutumn>0.){
            vec2 leafCell=floor(vMapUv*56.);
            if(fract(sin(dot(leafCell+vPlantSeed*31.,vec2(12.9898,78.233)))*43758.5453)<vPlantAutumn)
              diffuseColor.rgb=uPlantTurnColour*min(dot(diffuseColor.rgb,vec3(.2126,.7152,.0722)),.15);
          }
          #endif
          // The foot stands in the moss and litter and takes their hue, at its own brightness: nothing is darkened in colour
          // (docs/lighting.md), its shade is the occlusion below.
          float plantFoot=smoothstep(-.005,uPlantMotion.y,vPlantHeight);
          float footLight=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722))/max(dot(vPlantSoil,vec3(.2126,.7152,.0722)),1e-3);
          diffuseColor.rgb=mix(vPlantSoil*max(1.,footLight),diffuseColor.rgb,.15+.85*plantFoot);`)
        // Seen along the ground against a low sun or moon, a leaf's shine at a grazing angle (F90 of 1) turns a drift white: a
        // standing leaf hides most of it, as the loose ground does (terrain.ts).
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
          material.specularColor*=uPlantSheen;material.specularF90*=uPlantSheen;`)
        .replace('#include <lights_physical_pars_fragment>', `
          #include <lights_physical_pars_fragment>
          // Light through the leaf, seen from the side away from the sun (shadowed already in directLight.color): a thin leaf's
          // share uPlantThrough (LOOK) of plantThroughLight's colour. Far off the plants are a few cards that shade nothing of
          // each other, every one would glow and the drift went pale yellow: there it fades.
          void RE_Direct_Plant(const in IncidentLight directLight,const in vec3 geometryPosition,const in vec3 geometryNormal,const in vec3 geometryViewDir,const in vec3 geometryClearcoatNormal,const in PhysicalMaterial material,inout ReflectedLight reflectedLight){
            RE_Direct_Physical(directLight,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
            float backlight=max(0.,dot(-geometryNormal,directLight.direction)),against=max(0.,dot(-directLight.direction,geometryViewDir));
            reflectedLight.directDiffuse+=material.diffuseColor*directLight.color*(backlight*.25+against*against*.2)*uPlantThrough*uPlantThroughColour*(1.-.75*vPlantAway);
          }
          #undef RE_Direct
          #define RE_Direct RE_Direct_Plant`)
        // A plant's own occlusion (the vertex colour floor.py bakes: dark inside and toward the root, and darker still where it
        // stands in the moss) dims the sky's light and never the sun's. Thin leaves take the sky's light from both faces.
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          float plantOcclusion=vPlantAO*mix(.55,1.,plantFoot);
          reflectedLight.indirectDiffuse*=plantOcclusion*(1.+.3*uPlantThrough);
          reflectedLight.indirectSpecular*=plantOcclusion;`);
      foliageLite(shader);
    };
    material.customProgramCacheKey = () => `silence-floor-${layout ? 'cards' : 'mesh'}`;
    let depth: THREE.MeshDepthMaterial | undefined;
    if (layout || kind === 'fern') {
      depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      materials.push(depth);
      depth.onBeforeCompile = shader => {
        vertex(shader);
        shader.fragmentShader = `${head}${shader.fragmentShader}`.replace('#include <alphatest_fragment>', cut.replace('max(.003,uLeafCover)', '.003'));
      };
      depth.customProgramCacheKey = () => `silence-floor-depth-${layout ? 'cards' : 'mesh'}`;
    }
    return { material, depth };
  }

  /** The bands of a level: [in from, in to, out from, out to]; the far one out over the impostors' own fade. */
  function bandOf(kind: Group, level: number): [number, number, number, number] {
    const [a, b, c] = REACH[kind];
    if (kind === 'fern') return level === 0 ? [0, 0, a - 2, a + 2] : [a - 2, a + 2, c - 7, c];
    return level === 0 ? [0, 0, a - 2, a + 2] : level === 1 ? [a - 2, a + 2, b - 3, b + 3] : [b - 3, b + 3, c - 7, c];
  }

  function batchOf(geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial, capacity: number, name: string, depth?: THREE.MeshDepthMaterial, layer?: number): VegetationBatchDefinition {
    for (const [attribute, size] of [['plantSlope', 2], ['plantSoil', 3], ['plantData', 2]] as const)
      geometry.setAttribute(attribute, new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(THREE.DynamicDrawUsage));
    geometries.push(geometry);
    return { id: `undergrowth-${definitionSerial++}`, geometry, material, capacity, name, radius: 2, spatial: false, castShadow: !!depth, customDepthMaterial: depth, layer };
  }

  /** A group's three levels, each one draw of all its shapes (`shapesAt` gives them at a level). */
  function buildGroup(kind: typeof GROUPS[number], shapesAt: (level: 0 | 1 | 2) => Card[][], base: THREE.MeshStandardMaterial) {
    levels[kind] = [0, 1, 2].map(level => {
      const layout = variantLayout(shapesAt(level as 0 | 1 | 2));
      const map = new THREE.DataTexture(layout.data, layout.width, layout.height, THREE.RGBAFormat, THREE.FloatType);
      map.needsUpdate = true; textures.add(map);
      const { material, depth } = plantMaterial(base, kind, bandOf(kind, level), layout, map);
      const geometry = new THREE.BufferGeometry();
      geometry.setIndex(layout.index);
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(layout.count * 3), 3));
      geometry.boundingBox = layout.box.clone(); geometry.boundingSphere = layout.box.getBoundingSphere(new THREE.Sphere());
      // The low layer casts no sun shadow, the grass none past its near level (11 m).
      const casts = level === 0 && kind !== 'herb' && kind !== 'wisp' && (kind !== 'grass' || perfOn('grassShadows'));
      // The small plants are left out of the water's mirror (layer 2); a metre of bracken is not.
      return batchOf(geometry, material, CAPACITY[kind][level], `Floor plants ${kind} ${level}`, casts ? depth : undefined, kind === 'bracken' || kind === 'bramble' ? undefined : 2);
    });
  }

  const loader = new GLTFLoader(), textureLoader = new THREE.TextureLoader();
  async function loadAlpha(folder: string) {
    const alpha = await textureLoader.loadAsync(`/plantassets/${folder}/alpha.png`);
    // A cut-out: its mips keep the share of leaf that passes the test (render/gpu/alpha-coverage.ts), so drifts far off
    // neither thin out nor fatten.
    alpha.flipY = false; alpha.userData.cutout = CUTOFF;
    return track(alpha);
  }
  const meshesOf = (root: THREE.Object3D) => {
    const out: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
    root.traverse(o => { if (o instanceof THREE.Mesh) out.push(o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>); });
    return out.sort((a, b) => a.name.localeCompare(b.name));
  };
  /** The atlas normals at half size: a leaf is still finer than a texel, at a quarter of the memory. */
  async function half(map: THREE.Texture) {
    const image = map.image as ImageBitmap | HTMLImageElement;
    if (typeof createImageBitmap !== 'function' || !image?.width || image.width <= 1024) return map;
    const small = new THREE.Texture(await createImageBitmap(image, { resizeWidth: 1024, resizeHeight: 1024, resizeQuality: 'high' }));
    // Named for what it is: the block compressor judges a normal map by its angles.
    small.name = 'floor normal'; small.flipY = false; small.wrapS = small.wrapT = THREE.RepeatWrapping; small.needsUpdate = true;
    map.dispose();
    return small;
  }

  const ready = Promise.all([loader.loadAsync('/plantassets/floor/floor.glb'), loadAlpha('floor'), loader.loadAsync('/plantassets/fern_02/fern_02.gltf'), loadAlpha('fern_02')]).then(async ([floor, floorAlpha, fern, fernAlpha]) => {
    const floorMeshes = meshesOf(floor.scene), fernMeshes = meshesOf(fern.scene);
    const source = floorMeshes[0].material;
    const colour = track(source.map!), normal = track(await half(source.normalMap!));
    if (disposed) {
      for (const texture of textures) texture.dispose();
      for (const mesh of [...floorMeshes, ...fernMeshes]) { mesh.geometry.dispose(); mesh.material.dispose(); }
      return;
    }
    const base = new THREE.MeshStandardMaterial({ map: colour, alphaMap: floorAlpha, normalMap: normal, side: THREE.DoubleSide, roughness: .86, metalness: 0, alphaTest: CUTOFF, alphaToCoverage: true });
    base.name = 'Floor plants'; base.normalScale.set(.6, .6); base.userData.oneNormal = true;
    materials.push(base);
    const byName = (prefix: string) => floorMeshes.filter(m => m.name.startsWith(prefix + '_')).map(m => cardsOf(m.geometry));
    const bilberry = byName('bilberry'), heather = byName('heather'), lichen = byName('lichen'), bracken = byName('bracken'), rust = byName('rust'), bramble = byName('bramble');
    const low = [...bilberry, ...heather, ...lichen];
    const lods = (shapes: Card[][], shape: (i: number) => PlantShape) => (level: 0 | 1 | 2) => shapes.map((cards, i) => levelOfDetail(cards, shape(i), level));
    buildGroup('low', lods(low, i => i < SHAPES.bilberry + SHAPES.heather ? 'sprigs' : 'pad'), base);
    buildGroup('bracken', lods([...bracken, ...rust], () => 'frond'), base);
    buildGroup('bramble', lods(bramble, () => 'bramble'), base);

    // The low layer: small plants of the same leaves (floor-cards.ts), and the grass, sorrel and flowers painted here.
    buildGroup('herb', level => HERBS.map(kind => herb(kind, level)), base);
    const foliage = await paintFoliage();
    if (disposed) { foliage.map.dispose(); foliage.alpha.dispose(); return; }
    foliage.alpha.userData.cutout = CUTOFF;
    const painted = new THREE.MeshStandardMaterial({ map: track(foliage.map), alphaMap: track(foliage.alpha), side: THREE.DoubleSide, roughness: .82, metalness: 0, alphaTest: CUTOFF, alphaToCoverage: true });
    painted.name = 'Floor foliage'; painted.userData.oneNormal = true;
    materials.push(painted);
    buildGroup('wisp', level => WISPS.map(kind => wisp(kind, level)), painted);
    const grass = (level: 0 | 1 | 2) => [...Array.from({ length: SHAPES.grass }, (_, i) => grassTuft(i + 1, level, true)), ...Array.from({ length: SHAPES.tuft }, (_, i) => grassTuft(i + 11, level, false))];
    buildGroup('grass', grass, painted);
    // The sedge too: long arching blades painted, where strips of triangles read as plastic.
    const sedge = (level: 0 | 1 | 2) => Array.from({ length: SHAPES.sedge }, (_, i) => sedgeTuft(i + 1, level));
    buildGroup('sedge', sedge, painted);

    // The scanned fern for wet ground: whole near, a grid-simplified copy further out.
    const fernSource = fernMeshes[0].material;
    for (const map of [fernSource.map, fernSource.normalMap, fernSource.roughnessMap]) if (map) track(map);
    const fernBase = new THREE.MeshStandardMaterial({ map: fernSource.map, alphaMap: fernAlpha, normalMap: fernSource.normalMap, side: THREE.DoubleSide, roughness: .86, metalness: 0, alphaTest: CUTOFF, alphaToCoverage: true });
    fernBase.name = 'Floor fern'; fernBase.normalScale.set(.55, .55);
    // Toned to the floor's greens (the scan is a bright, yellow studio green).
    fernBase.color.setRGB(.86, .84, .72);
    materials.push(fernBase);
    const fernNear = plantMaterial(fernBase, 'fern', bandOf('fern', 0)), fernFar = plantMaterial(fernBase, 'fern', bandOf('fern', 1));
    for (const mesh of fernMeshes) {
      const geometry = mesh.geometry.clone();
      geometry.computeBoundingSphere();
      ferns.push(batchOf(geometry, fernNear.material, CAPACITY.fern[0], 'Understory fern', fernNear.depth));
      // Beyond 14 m a lighter copy: the outline of the fronds is what shows.
      farFerns.push(batchOf(gridSimplify(mesh.geometry, .19), fernFar.material, CAPACITY.fern[1], 'Understory fern distant'));
    }

    // The far plants' models: each plant's own shapes as modelled, lit as the streamed ones.
    // Without the vertex colour: it is occlusion, and the far plants take theirs from the sky's light (far-plants.ts).
    const flat = (source: THREE.MeshStandardMaterial) => { const material = source.clone(); material.vertexColors = false; materials.push(material); return material; };
    const impostorMaterial = flat(base), grassMaterial = flat(painted);
    const models = (shapes: Card[][], material = impostorMaterial) => shapes.map(cards => { const geometry = cardsGeometry(cards); geometries.push(geometry); return { geometry, material: material as THREE.Material }; });
    impostors.push(
      { flora: 'bilberry', range: REACH.low[2], models: models(bilberry) }, { flora: 'heather', range: REACH.low[2], models: models(heather) },
      { flora: 'bracken', range: REACH.bracken[2], models: models([...bracken, ...rust]) }, { flora: 'sedge', range: REACH.sedge[2], models: models(sedge(0), grassMaterial) },
      { flora: 'marram', range: REACH.sedge[2], models: [], as: 'sedge' }, { flora: 'bramble', range: REACH.bramble[2], models: models(bramble) },
      { flora: 'grass', range: REACH.grass[2], models: models(grass(0).slice(0, SHAPES.grass), grassMaterial) },
      { flora: 'fern', range: REACH.fern[2], models: fernMeshes.map(mesh => { const geometry = mesh.geometry.clone(); geometries.push(geometry); return { geometry, material: fernBase as THREE.Material }; }) },
    );
    for (const mesh of [...floorMeshes, ...fernMeshes]) mesh.geometry.dispose();
    loaded = true;
    group.userData.ready = true;
    lastPosition.set(Infinity, 0, Infinity);
  }).catch(error => {
    // Loading failures remain visible to diagnostics; they never create game HUD content.
    console.error('SILENCE: botanical assets could not be loaded.', error);
    group.userData.error = String(error);
    failed = true;
  });

  const tilt = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), lean = new THREE.Vector3(), matrix = new THREE.Matrix4(), turn = new THREE.Matrix4();
  /** A grown plant laid on the ground, ready to be placed, appended to its cell. */
  function add(cell: Cell, p: GrownPlant) {
    const h = heightAt(p.x, p.z), sx = (heightAt(p.x + .18, p.z) - heightAt(p.x - .18, p.z)) / .36, sz = (heightAt(p.x, p.z + .18) - heightAt(p.x, p.z - .18)) / .36;
    if (Math.hypot(sx, sz) > .75) return;
    const [kind, first] = PLACE[p.flora];
    matrix.makeRotationY(p.yaw);
    if (p.leanX || p.leanZ) {
      tilt.setFromUnitVectors(up, lean.set(Math.sin(p.leanX), 1, Math.sin(p.leanZ)).normalize());
      matrix.premultiply(turn.makeRotationFromQuaternion(tilt));
    }
    const e = matrix.elements, wide = p.size, tall = p.size * stretchOf(p);
    const tint = tintOf(p);
    let list = cell[kind];
    if (!list) cell[kind] = list = [];
    list.push(p.x, h - SINK[p.flora] * p.size, p.z, e[0] * wide, e[1] * wide, e[2] * wide, e[4] * tall, e[5] * tall, e[6] * tall, e[8] * wide, e[9] * wide, e[10] * wide,
      sx, sz, p.soilR, p.soilG, p.soilB, first + shapeOf(p), p.flora === 'bracken' ? 0 : p.turn, tint[0], tint[1], tint[2], p.flora === 'lichen' ? 1 : 0);
  }
  const cells = new Map<string, Cell>();
  const partial = new Map<string, { cell: Cell; grown: GrownPlant[]; at: number }>();
  /** Builds the cell until it is complete (returned) or `budget` is used up (undefined; call again to carry on). */
  function growCell(cx: number, cz: number, key: string, budget?: Slice): Cell | undefined {
    let part = partial.get(key);
    if (!part) { partial.set(key, part = { cell: {}, grown: ecology.grow(cx, cz), at: 0 }); if (budget?.over()) return undefined; }
    while (part.at < part.grown.length) {
      add(part.cell, part.grown[part.at++]);
      if (!(part.at & 31) && budget?.over()) return undefined;
    }
    partial.delete(key); cells.set(key, part.cell);
    return part.cell;
  }

  const color = new THREE.Color();
  function place(data: number[], o: number, batch: VegetationBatchDefinition) {
    const handle = vegetation.allocate(batch, data[o], data[o + 2], 2, data[o + 1]);
    if (!handle) return;
    const i = handle.index, at = i * 16, a = handle.mesh.instanceMatrix.array as Float32Array;
    a[at] = data[o + 3]; a[at + 1] = data[o + 4]; a[at + 2] = data[o + 5]; a[at + 3] = 0;
    a[at + 4] = data[o + 6]; a[at + 5] = data[o + 7]; a[at + 6] = data[o + 8]; a[at + 7] = 0;
    a[at + 8] = data[o + 9]; a[at + 9] = data[o + 10]; a[at + 10] = data[o + 11]; a[at + 11] = 0;
    a[at + 12] = data[o]; a[at + 13] = data[o + 1]; a[at + 14] = data[o + 2]; a[at + 15] = 1;
    handle.mesh.setColorAt(i, color.setRGB(data[o + 19], data[o + 20], data[o + 21]));
    (handle.mesh.geometry.getAttribute('plantSlope') as THREE.InstancedBufferAttribute).setXY(i, data[o + 12], data[o + 13]);
    (handle.mesh.geometry.getAttribute('plantSoil') as THREE.InstancedBufferAttribute).setXYZ(i, data[o + 14], data[o + 15], data[o + 16]);
    (handle.mesh.geometry.getAttribute('plantData') as THREE.InstancedBufferAttribute).setXY(i, data[o + 17], data[o + 18]);
  }

  function* refresh(player: THREE.Vector3, sliced: boolean, slice: Slice): Generator<void, void, void> {
    vegetation.begin();
    warmCells.length = 0;
    const within = (metres: number) => (metres * scale + STREAM_BUFFER) ** 2, beyond = (metres: number) => Math.max(0, metres * scale - STREAM_BUFFER) ** 2;
    const cx0 = Math.floor(player.x / CELL), cz0 = Math.floor(player.z / CELL);
    const scale = placedReach, reach = RANGE * scale;
    const range = Math.ceil((reach + STREAM_BUFFER) / CELL);
    for (let dx = -range; dx <= range; dx++) for (let dz = -range; dz <= range; dz++) {
      const cx = cx0 + dx, cz = cz0 + dz, key = `${cx},${cz}`;
      const x = Math.abs((cx + .5) * CELL - player.x), z = Math.abs((cz + .5) * CELL - player.z);
      // Only generate a cell if some point in it can enter a level.
      const distance2 = Math.max(0, x - CELL * .5) ** 2 + Math.max(0, z - CELL * .5) ** 2;
      if (distance2 >= (reach + STREAM_BUFFER) ** 2) {
        if (distance2 < (reach + STREAM_BUFFER + STREAM_STEP + 2) ** 2 && !cells.has(key)) warmCells.push({ cx, cz, key, distance2 });
        continue;
      }
      let cell = cells.get(key);
      if (!cell && sliced) while (!(cell = growCell(cx, cz, key, slice))) yield;
      cell ??= growCell(cx, cz, key)!;
      for (const kind of GROUPS) {
        const data = cell[kind];
        if (!data) continue;
        const [a, b, c] = REACH[kind], [near, mid, far] = levels[kind];
        if (distance2 >= within(c)) continue;
        const nearEnd = within(a + 2), midFrom = beyond(a - 2), midEnd = within(b + 3), farFrom = beyond(b - 3), farEnd = within(c);
        for (let o = 0; o < data.length; o += STRIDE) {
          const d2 = (data[o] - player.x) ** 2 + (data[o + 2] - player.z) ** 2;
          if (d2 >= farEnd) continue;
          // Across each band both copies are placed and the shader dissolves one into the other.
          if (d2 < nearEnd) place(data, o, near);
          if (d2 > midFrom && d2 < midEnd) place(data, o, mid);
          // Lichen is a few centimetres high: past the middle level it is the ground's colour.
          if (d2 > farFrom && !data[o + 22]) place(data, o, far);
        }
      }
      const data = cell.fern;
      if (data) {
        const [a, , c] = REACH.fern;
        for (let o = 0; o < data.length; o += STRIDE) {
          const d2 = (data[o] - player.x) ** 2 + (data[o + 2] - player.z) ** 2, variant = data[o + 17] % ferns.length;
          if (d2 >= within(c)) continue;
          if (d2 < within(a + 2)) place(data, o, ferns[variant]);
          if (d2 > beyond(a - 2)) place(data, o, farFerns[variant]);
        }
      }
      if (sliced && slice.over()) yield;
    }
    vegetation.end();
    warmCells.sort((a, b) => b.distance2 - a.distance2);
    ecology.forget(player.x, player.z, 12);
    for (const cache of [cells, partial]) for (const key of cache.keys()) {
      const [cx, cz] = key.split(',').map(Number);
      if (Math.abs(cx - cx0) > 11 || Math.abs(cz - cz0) > 11) cache.delete(key);
    }
    const built = vegetation, total = (list: VegetationBatchDefinition[]) => list.reduce((n, b) => n + built.count(b), 0);
    group.userData.counts = { ...Object.fromEntries(GROUPS.map(k => [k, total(levels[k])])), fern: total([...ferns, ...farFerns]) };
    lastPosition.copy(player);
    forestScale.plants.value = 1 / Math.min(scale, placedReach) ** 2;
    // The ring just finished goes on screen; the one that was showing is the next to rebuild.
    if (target !== shown) { buffers[target].visible = true; buffers[shown].visible = false; shown = target; target = 1 - target; vegetation = batchers[target]; }
  }
  return {
    ready,
    // Include the whole outer cell and the ecology raster's 6 m search for nearby trees and fallen timber.
    get layoutRadius() { return RANGE * Math.max(1, wantedReach(scene)) + STREAM_BUFFER + Math.SQRT2 * (CELL + 6); },
    get planted() { return failed || Number.isFinite(lastPosition.x); },
    get batches() { return batchers[shown]; },
    /** The far plants' sources (far-plants.ts), once loaded: each plant's shapes and materials and the range it is drawn to. */
    get impostorSource() { return loaded && !disposed ? impostors : undefined; },
    /** `deferRefresh`: the forest is rebuilding this frame, so no new ring is started (one already under way carries on). */
    update(time: number, player: THREE.Vector3, deferRefresh = false) {
      timeUniform.value = time; eyeUniform.value.copy(player);
      const sun = scene.userData.sunDirection as THREE.Vector3 | undefined;
      if (sun) sunUniform.value.copy(sun).multiplyScalar(sun.y < 0 ? -1 : 1);
      if (!loaded || disposed) return;
      const starting = staged && !Number.isFinite(lastPosition.x), slice = starting ? startupSlice : playSlice;
      if (job) {
        // The ring on screen covers the view while the player is within STREAM_BUFFER of where it was built; past that (a very
        // low frame rate) the rest of the new one is built now rather than show bare ground at the edge.
        if (!starting && player.distanceToSquared(lastPosition) > STREAM_BUFFER ** 2) { runToEnd(job); job = undefined; }
        else if (runSlice(job, slice)) job = undefined;
        return;
      }
      // Nearer bands take effect at once, farther ones with the ring that reaches them.
      const wanted = wantedReach(scene), rescaled = wanted !== placedReach;
      if (rescaled) { placedReach = wanted; forestScale.plants.value = Math.max(forestScale.plants.value, 1 / wanted ** 2); }
      const moved = lastPosition.distanceToSquared(player);
      // Waiting a few frames for the forest is fine while there is room to spare before the ring on screen runs out.
      if (deferRefresh && !rescaled && moved < (STREAM_STEP + .4) ** 2) return;
      if (rescaled || moved > STREAM_STEP ** 2) {
        const sliced = perfOn('slicedRefresh');
        target = sliced ? 1 - shown : shown; vegetation = batchers[target];
        job = refresh(player.clone(), sliced, slice);
        // A long jump needs a whole ring immediately. The first ring can be built in slices behind the loading veil.
        if (!sliced || (!starting && moved > 40 * 40)) { runToEnd(job); job = undefined; }
        else if (runSlice(job, slice)) job = undefined;
      } else {
        // Spread the next ring's growing over ordinary frames.
        const cell = warmCells.at(-1);
        if (cell) { warmSlice.begin(); if (cells.has(cell.key) || growCell(cell.cx, cell.cz, cell.key, warmSlice)) warmCells.pop(); }
      }
    },
    dispose() {
      disposed = true;
      // Return the streamed copies first. Disposing the source releases all
      // wrappers that still refer to its shared vertices and indices.
      job = undefined; for (const batcher of batchers) batcher.dispose();
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      for (const texture of textures) texture.dispose();
      cells.clear(); partial.clear(); warmCells.length = 0; scene.remove(group);
    },
  };
}
