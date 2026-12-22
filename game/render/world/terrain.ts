import { startWorldWorker } from './start-world-worker';
import { horizonTiles } from './horizon-tiles';
import { freeze } from './static';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRiver } from './river';
import { createGroundLayers } from './ground-layers';
import { loadSurfacePairs } from './surface-pairs';
import { nearSamples, farSamples } from './ground-samples';
import { createMountainLair } from './lair';
import { mountainLayers, mountainGLSL } from './mountain-surface';
import { horizonGLSL, packHorizonSurface } from './terrain-horizon';
import { requestHorizonGrid } from './horizon-grid';
import type { IslandHeights } from './mist-field';
import { farShadowGLSL, type FarShadow } from './far-shadow';
import { bakeIslandMasks } from './mountain-bake-run';
import { textureVariationGLSL, groundVariationGLSL } from './texture-variation';
import { LATTICE_HEIGHT, LATTICE_WIDTH, latticeData, latticeKey, useNoiseLattice } from './noise-lattice';
import { FULL_GROUND, GROUND_FAR, groundProgram, groundSpecializations, specializeGround } from './ground-programs';
import { perfOn, devBuild } from '../../core/perf-flags';
import { groundFloorGLSL } from './ground-floor';
import { createGroundSeats, ROOT_FADE_NEAR, ROOT_FADE_FAR, SEAT_FADE_NEAR, SEAT_FADE_FAR, type SeatSource } from './ground-seat';
import { createTreeRoots } from './tree-roots';
import { createGroundMap } from './ground-blend';
import { createRockGeometry, createRockMaterial, createWeatheredWoodMaterial } from './surfaces';
import { roadSurface } from './road-surface';
import { separateRoad } from './road-bands';
import { roadMarkerSpot } from '../../sim/world/road-geometry';
import { coastalGLSL, SEA_LEVEL, LAKE_LEVEL } from '../../sim/world/coastal-geography';
import { beachShadowBias, coastalMaterialGLSL } from './coastal-material';

import { WORLD_EXTENT, WORLD_RADIUS, TERRAIN_CHUNK, TERRAIN_STEP, hash, noise, riverX, roadZ, riverPresence, biomeAt, cacheTerrainBlock, releaseTerrainBlock, heightAt, vegetationExclusion, worldGeographyGLSL, waterHeightAt } from '../../sim/world/world';
import type { SolidCollider } from '../../sim/world/collision';
import { createMeshSurface } from './surface-support';
import { naturalLayout, groundedOrigin, type LayoutScatter } from '../../sim/world/placement';
import { ROAD_CROSSING, BRIDGE_HALF_SPAN, BRIDGE_RAIL } from '../../sim/world/world-layout';
import { WORLD_V2, WORLD_SEED } from '../../sim/world/world-flags';
import { GROUND_ALL, GROUND_ROAD, groundTileFeatures } from '../../sim/world/ground-features';
import type { GpuWarmup } from '../gpu/gpu-warmup';
import { groundGeometry, buildTerrainTile, unpackTerrainTile, type TerrainTile, type PreparedTerrainTile } from './terrain-geometry';
export { hash, noise, pathX, riverX, roadZ, roadDistance, heightAt } from '../../sim/world/world';

export const exclusion=vegetationExclusion;
const DETAIL_RADIUS=112, TRANSITION_WIDTH=18, PREFETCH_RADIUS=144, RETAIN_RADIUS=160;
const horizonColor=0x99998f;
// The geology masks' grid: the distant terrain's own (horizonGeometry below), so the masks fit the land it draws.
const MACRO_N=385,MACRO_STEP=WORLD_EXTENT*2/(MACRO_N-1);
/** The macro texture (four panels on the distant terrain's 4 m grid: the range's masks, the distant ground's A, B and floor), declared
 *  once in whichever shader snippet comes first. */
const macroGLSL=`
  #ifndef SILENCE_MACRO
  #define SILENCE_MACRO
  #ifndef NOISE_IN_MACRO
    uniform sampler2D uMacro;
  #endif
  vec2 macroAt(vec2 xz,float panel){vec2 at=clamp(((xz+${WORLD_EXTENT}.)/${MACRO_STEP}.+.5)/${MACRO_N}.,.5/${MACRO_N}.,1.-.5/${MACRO_N}.);return vec2((at.x+panel)/4.,at.y*${(MACRO_N/(MACRO_N+LATTICE_HEIGHT)).toFixed(10)});}
  #endif`;
const horizonTextureGLSL=`${mountainGLSL}
  vec3 horizonTexture(sampler2D tex,vec3 p,vec3 n){
    vec3 w=pow(abs(normalize(n)),vec3(4.));w/=max(dot(w,vec3(1.)),.0001);
    // Rotated, offset scan patches preserve physical scale without kilometre-long tile grids.
    TexturePatch px=groundTexturePatch(p.zy/3.+vec2(21.,48.));
    TexturePatch py=groundTexturePatch(p.xz/3.+vec2(21.,48.));
    TexturePatch pz=groundTexturePatch(p.xy/3.+vec2(21.,48.));
    vec3 stone=samplePatch(tex,px).rgb*w.x+samplePatch(tex,py).rgb*w.y+samplePatch(tex,pz).rgb*w.z;
    float strata=surfaceNoise(p.xz*.025+vec2(p.y*.017,43.))*.65+surfaceNoise(p.xz*.11+vec2(p.y*.04,9.))*.35;
    return stone*mix(vec3(.73,.77,.79),vec3(1.12,1.06,.97),strata);
  }
  // The island's range: north of the mountain foot (mountainFoot in coastal-geography.ts) and on the headlands east and west, above
  // 3 to 12 m (the river's valley through the range included: left out, it kept the old grey stone and its contour stripes), the
  // ground is mountain (mountain-surface.ts) at every distance: the same rock, scree, turf
  // and the conifers below the tree line, on the near ground and on the distant surface alike, so nothing changes at the seam.
  float mountainZone(vec3 p){
    float foot=342.+sin(p.x*.009+.2)*29.+sin(p.x*.027+1.)*11.;
    return max(smoothstep(foot-10.,foot+40.,p.z),smoothstep(440.,500.,abs(p.x)))*smoothstep(3.,12.,p.y);
  }
  // The range's geology masks (mountain-masks.ts), baked at load on the distant terrain's 4 m grid: 385 x 385 from (-768, -768).
  // One texture of four panels on that grid (the masks, then the distant ground's three, farGroundGLSL): the near ground's shader
  // is at WebGL's sixteen samplers once the torch's and a lamp's shadow maps are in. Each read is clamped inside its own panel.
  ${macroGLSL}
  vec4 mountainGeo(vec3 p){return texture(uMacro,macroAt(p.xz,0.));}
`;

/**
 * The distant ground: the near ground's own layers (ground-layers.ts, through the same stochastic patches), mixed by the near
 * ground's own masks from the same per-vertex data (far-forest-bake.ts groundA/B: worn earth, litter, stone, the trees' root
 * ground, asphalt), only lower in detail: no relief, no height blend (at a distance the layers' heights average out and they share
 * by weight, as the near ground's own mip levels do) and the mesh's own normal. Before it the distant ground was one tinted stone
 * texture, grey and even, and the near ground faded into it over its last 40 m.
 */
const farGroundGLSL=(loop:boolean)=>`
  ${macroGLSL}
  // The hand-over and the horizon must read the same colours. Near-ground
  // height blending does not carry over to either of these distant reads.
  vec4 distantPatch(sampler2DArray source,TexturePatch p,float layer){
    return textureGrad(source,vec3(p.a,layer),patchRotate(p.dx,p.ra),patchRotate(p.dy,p.ra))*p.w.x
      +textureGrad(source,vec3(p.b,layer),patchRotate(p.dx,p.rb),patchRotate(p.dy,p.rb))*p.w.y
      +textureGrad(source,vec3(p.c,layer),patchRotate(p.dx,p.rc),patchRotate(p.dy,p.rc))*p.w.z;
  }
  vec3 farGround(vec3 P,vec3 n){
    vec2 p=P.xz;
    // A, B and the floor in the macro texture's other three panels (mountainGeo has the first).
    vec4 A=texture(uMacro,macroAt(p,1.)),B=texture(uMacro,macroAt(p,2.)),C=texture(uMacro,macroAt(p,3.));
    float worn=A.r,shade=A.g,stoneB=A.b,road=B.r;
    vec2 groundUv=p*vec2(1.,-1.)+vec2(surfaceNoise(p*.18),surfaceNoise(p*.18+27.))*.38;
    FloorNoise fn=floorNoise(p);
    float rootBlend=A.a*(.84+fn.i.z*.16);
    float stoneBlend=clamp(stoneB+(1.-n.y)*stoneB*.3,0.,1.);
    float steep=1.-smoothstep(.6,.84,n.y),level=smoothstep(.7,.93,n.y),ground=1.-road;
    float dirt=smoothstep(.12,.95,worn+(fn.g.y-.5)*.75+(fn.a.y-.5)*.5+(fn.d.w-.5)*.2)*ground*.62;
    // The same floor, mixed by the same function as underfoot (ground-floor.ts).
    FloorMix fm=floorMix(p,fn,C,rootBlend,stoneB,level,ground,dirt,n.z);
    float wRock=stoneBlend*steep*ground,wRocky=(stoneBlend*(1.-steep)*.9+fm.rocky*ground)*ground,wPath=dirt;
    float wRoots=fm.needle,wLitter=fm.litter,wMoss=max(fm.moss,fm.lichen*.95);
    float lichenShare=clamp(fm.lichen*.95/max(wMoss,.001),0.,1.),heath=C.a;
    float wFloor=max(.08,1.-max(max(max(wRock,wRocky),max(wPath,wRoots)),max(wLitter,wMoss)));
    ${loop?farSamples:`TexturePatch t=groundTexturePatch(groundUv/2.5);vec3 c=floorTint(distantPatch(uGroundColor,t,0.).rgb,shade,heath)*wFloor;float w=wFloor;
    if(wLitter>.02){t=groundTexturePatch(groundUv/3.+vec2(57.,9.));c+=distantPatch(uGroundColor,t,1.).rgb*wLitter;w+=wLitter;}
    if(wRoots>.02){t=groundTexturePatch(groundUv/1.67+vec2(13.,71.));c+=distantPatch(uGroundColor,t,2.).rgb*wRoots;w+=wRoots;}
    if(wMoss>.02){t=groundTexturePatch(groundUv/1.5+vec2(91.,37.));c+=mossTint(distantPatch(uGroundColor,t,3.).rgb,lichenShare)*wMoss;w+=wMoss;}
    if(wPath>.02){t=groundTexturePatch(groundUv/2.5+vec2(29.,5.));c+=pathEarth(distantPatch(uGroundColor,t,4.).rgb,.35)*wPath;w+=wPath;}
    if(wRocky>.02){t=groundTexturePatch(groundUv/2.+vec2(63.,44.));c+=distantPatch(uGroundColor,t,5.).rgb*vec3(.66,.66,.64)*wRocky;w+=wRocky;}
    if(wRock>.02){t=groundTexturePatch(P.xz/2.+vec2(21.,48.));c+=distantPatch(uGroundColor,t,6.).rgb*wRock;w+=wRock;}`}
    c/=w;
    float broad=surfaceNoise(p*.065+5.)*.65+surfaceNoise(p*.19)*.35;
    c*=mix(vec3(.84,.87,.8),vec3(1.07,1.05,.98),broad);
    c=plantCover(c,fn,C,smoothstep(.55,.82,n.y),1.-dirt,1.);
    // The road: its old asphalt (road-surface.ts), at its mean tone; the paint and patches are under a pixel out here.
    return mix(c,vec3(.072,.074,.079),road*.94);
  }
`;

function tileDistanceSquared(x:number,z:number,px:number,pz:number) {
  const minX=x*TERRAIN_CHUNK,minZ=z*TERRAIN_CHUNK;
  const dx=Math.max(0,minX-px,px-minX-TERRAIN_CHUNK);
  const dz=Math.max(0,minZ-pz,pz-minZ-TERRAIN_CHUNK);
  return dx*dx+dz*dz;
}

/** How much of a smooth surface's shine a loose one keeps (see the ground's shader). */
const LOOSE_SHEEN='.12';
export function createTerrain(scene: THREE.Scene, spawn: THREE.Vector3, renderer?: THREE.WebGLRenderer, farShadow?: FarShadow) {
  // The island-wide sun shadow (far-shadow.ts), or none (tests, tools): then farShadow() is 1.
  const farShadowSource=farShadow?farShadowGLSL:'float farShadow(vec3 p,float b){return 1.;}';
  const loader = new THREE.TextureLoader();
  const textures:THREE.Texture[]=[];
  const solidColliders:SolidCollider[]=[];
  const distantProps:{object:THREE.Object3D;x:number;z:number;radius:number}[]=[];
  const texture = (name: string|THREE.Texture, srgb = false) => {
    const t = typeof name==='string'?loader.load(name.startsWith('/')?name:`/textures/${name}.jpg`):name;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(200, 200); t.anisotropy = scene.userData.maxAnisotropy??8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    textures.push(t);
    return t;
  };
  const layout=naturalLayout({heightAt,exclusion,biomeAt,riverX,riverPresence,roadZ,radius:WORLD_RADIUS});
  const nearCenter=new THREE.Vector2(),nearCoverage={value:DETAIL_RADIUS};
  // Parallax occlusion on the near ground (1 on, 0 off): a uniform, so it can be switched and measured without a recompile.
  const parallax={value:1};
  // The path's look. 1: the leafy red-brown earth chosen with the user (2026-11-13) over three others, with a soft, frayed
  // edge; 0 the old hard-edged blend. A uniform while its tuning settles (__SILENCE__.perf.scene().userData).
  // The tint keeps it red-brown earth (about .15 .09 .032 linear): at the first 2.15 1.55 1.12 it was terracotta, the loudest
  // colour in the forest.
  const pathStyle={value:1};scene.userData.pathStyle=pathStyle;
  // The leafy mud's tuning, live while it is chosen: x least cover in the middle, y how far its green leaves take the floor's own green, z how much moss may creep in (1 none), w the soft edge's reach (times the width).
  const pathTune={value:new THREE.Vector4(.95,1,.97,1.35)},pathTint={value:new THREE.Color(1.45,1.18,1.05)};
  scene.userData.pathTune=pathTune;scene.userData.pathTint=pathTint;
  // The relief march's numbers, live (relief-math.ts has the maths and the reasons). a: the fewest and most steps, the bisections of
  // the last step, the pixels one step may shift the lookup. b: the sun's relief shadow (strength), the height blend's band for the
  // patch taps (0: the plain blend), a debug view (0 off). c: the depth scale, the scan height band on or off, the first version's
  // depths on or off. The last of each are dev switches: tools/ghosting/page.js sets them through material.userData.relief.
  const relief={a:{value:new THREE.Vector4(6,24,3,1.5)},b:{value:new THREE.Vector4(1,.16,0,0)},c:{value:new THREE.Vector4(2,1,0,0)}};
  // How finely the near ground is worked out (the Ground detail setting, quality-levels.ts): 2 whole; 1 a shorter march and no relief
  // shadows; 0 lean: no march, layers that would hardly show are let go, and one crop of a scan is read where one leads. On a small
  // integrated GPU the ground's shading was two thirds of the frame and these parts about half of that.
  const lean={value:0};let groundLevel=2;
  const setGroundDetail=(level:number)=>{
    if(level===groundLevel)return;groundLevel=level;
    parallax.value=level>0?1:0;lean.value=level>0?0:1;
    if(level<2)relief.a.value.set(4,10,2,2.5);else relief.a.value.set(6,24,3,1.5);
    relief.b.value.x=level<2?0:1;
  };
  const zenith=new THREE.Vector3(0,1,0),sunDirection={get value(){return (scene.userData.sunDirection as THREE.Vector3|undefined)??zenith;}};
  const beachBias={get value(){return beachShadowBias(sunDirection.value.y);}};
  const distantTint=new THREE.Color(horizonColor);
  // The forest floor: seven scanned layers in two texture arrays (colour + height, normal + roughness); see ground-layers.ts.
  const groundLayers=createGroundLayers(renderer);textures.push(groundLayers.color,groundLayers.surface);
  // The mountains' scans (mountain-surface.ts), shared across both meshes for the renderer's life.
  const mountain=mountainLayers(renderer);
  const hollow=WORLD_V2?createMountainLair(renderer):undefined;
  if(hollow)scene.add(hollow);
  // On the distant terrain's 4 m grid, three panels side by side in one texture (mountainGeo, farGroundGLSL): the range's geology
  // masks, then what the near ground reads per vertex for the distant ground (far-forest-bake.ts groundA, groundB).
  // The masks start neutral (no ridge, no drainage, no debris, level) until the bake comes in, behind the loading veil.
  // Below them, the noise's random numbers (noise-lattice.ts): the ground's shader is at the sixteen textures WebGL allows.
  const macroData=new Uint8Array(MACRO_N*4*(MACRO_N+LATTICE_HEIGHT)*4);{const lattice=latticeData(),row=LATTICE_WIDTH*4;for(let j=0;j<LATTICE_HEIGHT;j++)macroData.set(lattice.subarray(j*row,(j+1)*row),(MACRO_N+j)*MACRO_N*16);}
  for(let j=0;j<MACRO_N;j++)for(let i=0;i<MACRO_N;i++){const o=(j*MACRO_N*4+i)*4;macroData[o]=128;macroData[o+3]=128;}
  const mountainMacro=new THREE.DataTexture(macroData,MACRO_N*4,MACRO_N+LATTICE_HEIGHT),noiseRows={row:MACRO_N,width:MACRO_N*4,height:MACRO_N+LATTICE_HEIGHT};
  /** Writes one panel (0 masks, 1 ground A, 2 ground B, 3 the floor) from rows of MACRO_N texels. */
  const setPanel=(panel:number,data:Uint8Array)=>{const row=MACRO_N*4;for(let j=0;j<MACRO_N;j++)macroData.set(data.subarray(j*row,j*row+row),j*row*4+panel*row);mountainMacro.needsUpdate=true;};
  let disposedMacro=false;
  // The trees the bake stands on the range's forest cover (mountain-bake.ts), for the distant forest (far-forest.ts) to draw.
  let gotMountainTrees:(trees:{trees:Float32Array;horizons:Uint8Array})=>void=()=>{};
  const mountainTrees=new Promise<{trees:Float32Array;horizons:Uint8Array}>(resolve=>{gotMountainTrees=resolve;});
  // The distant terrain's 4 m grid of heights, for the island forest's distant layout (far-forest-bake.ts).
  let heightGrid:IslandHeights|undefined,gotHeightGrid!:(grid:IslandHeights|undefined)=>void;
  const heightGridReady=new Promise<IslandHeights|undefined>(resolve=>{gotHeightGrid=resolve;});
  mountainMacro.magFilter=mountainMacro.minFilter=THREE.LinearFilter;mountainMacro.needsUpdate=true;textures.push(mountainMacro);
  // Shared with the forest's scanned rocks, which take the lichen-rock layer as their close-up detail (forest.ts rockDetail).
  scene.userData.groundLayers=groundLayers;
  const material = new THREE.MeshStandardMaterial({ roughness: 1, color: 0xffffff });
  const pairs=loadSurfacePairs(loader,!!renderer&&perfOn('surfacePairs')&&typeof Worker!=='undefined'&&typeof OffscreenCanvas!=='undefined'&&typeof createImageBitmap==='function');
  const riverbedMap=texture('riverbed-diff',true),riverbedNormal=texture(pairs.riverbed);
  const roadMap=texture('road-diff',true),roadNormal=texture(pairs.road);
  const stoneMap=texture('/plantassets/forest-variety/granite-diff.jpg',true);
  const packed=devBuild&&perfOn('coastalDelivery')?'?terrain-packed':'';
  const coastalMap=texture('/textures/coastal-diff.webp',true),coastalNormal=texture('/textures/coastal-normal-rough.png'+packed);
  // Read when the shader is built: a dev switch for measuring the ground's texture reads with and without the savings.
  let GROUND_TAPS=perfOn('groundTaps');
  // Read the same way: off builds the first version of the relief march (an A/B for the cost and the look; set it, then material.needsUpdate).
  let RELIEF=perfOn('groundRelief');
  const compactPrograms=WORLD_V2&&perfOn('groundPrograms')&&perfOn('groundVariants');
  const groundLoop=WORLD_V2&&perfOn('groundLoop');
  const road=WORLD_V2?roadSurface(worldGeographyGLSL,perfOn('roadLookup')?renderer?.capabilities.maxFragmentUniforms:0):undefined;
  const compileGround = (mask:number):THREE.Material['onBeforeCompile'] => shader => {
    GROUND_TAPS=perfOn('groundTaps');
    RELIEF=perfOn('groundRelief');
    const loop=groundLoop&&RELIEF;
    // The rebuilt world's road is worked out in game/render/world/road-surface.ts; the original keeps its narrow dirt track.
    if(road?.table){shader.uniforms.uTerrainRoad={value:road.table};shader.uniforms.uRoadSteps={value:3};}
    if(farShadow)Object.assign(shader.uniforms,farShadow.uniforms);
    shader.uniforms.uMacro={value:mountainMacro};
    shader.uniforms.uNearCenter={value:nearCenter};shader.uniforms.uNearCoverage=nearCoverage;shader.uniforms.uDistantTint={value:distantTint};
    shader.uniforms.uRoadMap={value:roadMap};shader.uniforms.uRoadNormal={value:roadNormal};
    shader.uniforms.uStoneMap={value:stoneMap};
    shader.uniforms.uGroundColor={value:groundLayers.color};shader.uniforms.uGroundSurface={value:groundLayers.surface};
    shader.uniforms.uMountainColor={value:mountain.color};shader.uniforms.uMountainSurface={value:mountain.surface};
    shader.uniforms.uParallax=parallax;shader.uniforms.uPathStyle=pathStyle;shader.uniforms.uPathTune=pathTune;shader.uniforms.uPathTint=pathTint;shader.uniforms.uSunDirection=sunDirection;
    shader.uniforms.uGroundLean=lean;shader.uniforms.uRelief=relief.a;shader.uniforms.uReliefB=relief.b;shader.uniforms.uReliefC=relief.c;
    shader.uniforms.uBeachBias=beachBias;
    shader.uniforms.uCoastalMap={value:coastalMap};shader.uniforms.uCoastalNormal={value:coastalNormal};
    shader.uniforms.uBedMap={value:riverbedMap};shader.uniforms.uBedNormal={value:riverbedNormal};
    // Seats (ground-seat.ts) are this very program with uSeat 1, the soil over roots (tree-roots.ts) with 2: their own attributes are
    // read only then.
    shader.uniforms.uSeat={value:0};
    shader.vertexShader = `uniform vec2 uNearCenter;uniform float uNearCoverage,uSeat;attribute float horizonY;attribute float treeGround;attribute vec4 biome,floorCover;attribute vec3 seatData,seatGround;
      varying float vTreeGround;varying vec4 vBiome,vFloor;varying vec3 vSeat;varying vec3 vGroundPosition,vSeatGround;\n${shader.vertexShader}`.replace('#include <beginnormal_vertex>', `
      #include <beginnormal_vertex>
      // A seat sinks into the ground beyond ${SEAT_FADE_NEAR} m (the soil over a root sooner), its light going over to the ground's own.
      float seatK=1.;
      if(uSeat>.5){seatK=1.-(uSeat>1.5?smoothstep(${ROOT_FADE_NEAR}.,${ROOT_FADE_FAR}.,distance(position.xz,uNearCenter)):smoothstep(${SEAT_FADE_NEAR}.,${SEAT_FADE_FAR}.,distance(position.xz,uNearCenter)));objectNormal=normalize(mix(seatGround,objectNormal,seatK));}
    `).replace('#include <begin_vertex>', `
      #include <begin_vertex>
      if(uSeat>.5)transformed.y-=(seatData.x+.09)*(1.-seatK);
      float edge=length(position.xz-uNearCenter);
      transformed.y=mix(transformed.y,horizonY,smoothstep(max(uNearCoverage*.65,uNearCoverage-${TRANSITION_WIDTH}.),uNearCoverage+.001,edge));
    `).replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvGroundPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;vBiome=biome;vTreeGround=treeGround;vFloor=floorCover;vSeat=uSeat>.5?vec3(seatData.x,seatData.yz*seatK):vec3(0.);vSeatGround=uSeat>.5?seatGround:vec3(0.,1.,0.);');
    shader.fragmentShader = `varying vec3 vGroundPosition;varying vec4 vBiome,vFloor;varying vec3 vSeat;varying float vTreeGround;varying vec3 vSeatGround;uniform float uSeat;
      uniform sampler2D uBedMap,uBedNormal,uRoadMap,uRoadNormal,uStoneMap;
      uniform sampler2DArray uGroundColor,uGroundSurface;
      uniform vec2 uNearCenter;uniform float uNearCoverage;uniform vec3 uDistantTint;uniform float uParallax,uGroundLean;uniform float uPathStyle;uniform vec4 uPathTune;uniform vec3 uPathTint;uniform vec3 uSunDirection;
      uniform vec4 uRelief,uReliefB,uReliefC;
      ${farShadowSource}
      ${textureVariationGLSL}
      ${groundVariationGLSL}
      ${groundFloorGLSL}
      ${WORLD_V2?farGroundGLSL(groundLoop):''}
      // Where each ground layer's patches sit (offset in xy) and how large its scan is (1/size in z), as the layer reads
      // below, and how deep its relief is in metres (w): the depth its height map spans.
      vec4 groundLayerFrame(int layer){
        // The scans' height maps use a narrow band of their range (standard deviation .06 to .17), so these depths put the
        // typical relief at 1.5 to 2.5 cm, with the tallest needle mats, roots and stones at 10 to 20 cm.
        if(layer==1)return vec4(57.,9.,1./3.,.14);
        if(layer==2)return vec4(13.,71.,1./1.67,.03);
        if(layer==3)return vec4(91.,37.,1./1.5,.1);
        if(layer==4)return uPathStyle<.5?vec4(29.,5.,1./2.17,.2):vec4(29.,5.,1./2.5,.16);
        if(layer==5)return vec4(63.,44.,1./2.,.22);
        return vec4(0.,0.,1./2.5,.16);
      }
      // The band of each scan's height map that holds its relief: the .5th to 99.5th percentile of the alpha (top, bottom). The
      // maps use 36 to 83% of their range, so a march over the whole 0..1 spent a quarter of its steps in air above every
      // feature and spaced the rest two to three times wider than they need to be.
      vec2 groundLayerBand(int layer){
        if(layer==1)return vec2(.82,.13);
        if(layer==2)return vec2(.773,.176);
        if(layer==3)return vec2(.91,.35);
        if(layer==4)return vec2(.48,.125);
        if(layer==5)return vec2(.835,.455);
        return vec2(.8,.24);
      }
      // (The cap is for reference renders in the dev server, which march far finer than the game ever does.)
      #define RELIEF_STEPS ${devBuild?128:32}
      #define RELIEF_REFINE 4
      // How deep each scan's relief is, in metres over the whole 0..1 of its height map. Each scan's normal map was baked from its
      // own relief, so the depth that makes the heights agree with the normals is measurable (least squares of the normal's
      // slope on the height map's gradient, tools/ghosting/depth_fit.py): 3.6 cm for the path (the leafy mud, refit 2026-11-13), 3.3 floor, 11 litter, 6 roots,
      // 2.7 moss, 4.5 rocky. The first version used 10 to 22 cm for five of them (2 to 9 times those), so the parallax moved
      // features further than the shading says they stand tall. uReliefC.x scales them all: 2 by default, the measured depth
      // doubled so the relief still reads from a walker's grazing angles (uReliefC.y turns the height band off, .z puts the first
      // version's depths back: dev switches, to take the causes apart one at a time).
      float groundLayerDepth(int layer){
        if(layer==1)return .11;
        if(layer==2)return .012;
        if(layer==3)return .027;
        if(layer==4)return .036;
        if(layer==5)return .045;
        return .033;
      }
      float reliefHeight(vec2 uv,float layer,vec2 gx,vec2 gy){return textureGrad(uGroundColor,vec3(uv,layer),gx,gy).a;}
      ${road?.geography??worldGeographyGLSL}
      ${coastalMaterialGLSL}
      ${horizonTextureGLSL}
      ${road?road.functions:`float roadHalfWidth(float x){return 1.55+worldNoise(vec2(x*.047,118.))*.65+worldNoise(vec2(x*.17,72.))*.15;}
      float roadWeight(vec3 p){
        float width=roadHalfWidth(p.x);
        float erosion=(surfaceNoise(p.xz*.8)-.5)*.24+(surfaceNoise(p.xz*2.3)-.5)*.1;
        return (1.-smoothstep(width-.55,width+.48,abs(p.z-roadCenter(p.x))+erosion))*roadPresence(p.xz);
      }`}
      float bedWeight(vec3 p){
        float edge=1.-smoothstep(2.7,8.,${WORLD_V2?'mouthRound(streamOffset(p.xz),p.xz)':'streamOffset(p.xz)'});
        float damp=1.-smoothstep(.10,1.35,p.y-streamHeight(p.z));
        float gravel=edge*damp*streamPresence(p.z);
        ${WORLD_V2?'gravel=max(gravel,(1.-smoothstep(-1.,6.,lakeDistance(p.xz)))*(1.-smoothstep(.1,1.2,p.y-.6)));':''}
        return clamp(gravel,0.,1.);
      }
      ${shader.fragmentShader}`.replace('#include <map_fragment>', `
      vec2 p=vGroundPosition.xz;
      float detailDistance=length(p-uNearCenter);
      if(detailDistance>=uNearCoverage)discard;
      float distantBlend=smoothstep(max(uNearCoverage*.65,uNearCoverage-${TRANSITION_WIDTH}.),uNearCoverage,detailDistance);
      vec2 groundUv=p*vec2(1.,-1.);
      // Mild smooth distortion and stochastic patches have no world-space tile grid.
      groundUv+=vec2(surfaceNoise(p*.18),surfaceNoise(p*.18+27.))*.38;
      vec3 faceNormal=abs(normalize(cross(dFdx(vGroundPosition),dFdy(vGroundPosition))));
      // A seat's swell wears what lies on the ground under it, whatever its own slope: nothing changes at its rim.
      vec3 slopeNormal=uSeat>.5?abs(normalize(vSeatGround)):faceNormal;
      vec3 stoneWeights=pow(slopeNormal,vec3(4.));stoneWeights/=max(dot(stoneWeights,vec3(1.)),.0001);
      ${GROUND_TAPS?`// A rock face is drawn from three projections. One that carries under 3% of the blend is let go (the
      // others are scaled up to make up for it, and the hand-over is gradual), so flat ground pays for one, not three.
      stoneWeights=max(stoneWeights-.03,0.);stoneWeights/=max(dot(stoneWeights,vec3(1.)),.0001);`:''}
      vec3 atDx=dFdx(vGroundPosition),atDy=dFdy(vGroundPosition);vec2 uvDx=dFdx(groundUv),uvDy=dFdy(groundUv);
      // vTreeGround is stored per terrain vertex, so on its own its edge follows the mesh's triangles: a straight-sided ring
      // round every trunk. Moving the threshold by noise at the pixel lets the root mat fray out into the floor instead.
      FloorNoise fn=floorNoise(p);
      float rootBlend=smoothstep(.02,.9,vTreeGround+(fn.g.x-.5)*.32+(fn.d.z-.5)*.14)*(.84+fn.i.z*.16);
      // The floor by cause (vFloor: needles, leaves, moss, heather; ground-floor.ts) and the canopy's shade.
      float shade=vBiome.y;
      float stoneBlend=clamp(vBiome.w+(1.-slopeNormal.y)*vBiome.w*.3,0.,1.);
      ${road?road.mask:'float road=roadWeight(vGroundPosition),bank=bedWeight(vGroundPosition);'}
      TexturePatch roadPatch=patchWhere(road>.001,groundUv/2.+vec2(47.,13.),uvDx/2.,uvDy/2.);
      TexturePatch gravelPatch=patchWhere(bank>.001,groundUv/2.2+vec2(9.,31.),uvDx/2.2,uvDy/2.2);
      // The softer paths (styles 1 to 3) fray out over a wider band, their edge pushed in and out by noise at two scales, and
      // never cover their middle completely, so the floor and its moss show through the trodden earth.
      float pathSoft=step(.5,uPathStyle),pathLayer=4.;
      float wornAt=trailDistance(p)+((fn.h.y-.5)*.7+(fn.c.w-.5)*.3)*pathSoft;
      float worn=(1.-smoothstep(trailWidth(p.y)*mix(.42,.38,pathSoft),trailWidth(p.y)*mix(1.,uPathTune.w,pathSoft)+fn.e.x*.26,wornAt))*trailPresence(p);
      // The edge is ragged, needles and moss reaching into it by fingers: no band of even width runs beside the trail.
      worn=clamp(worn+((fn.i.x-.5)*1.2+(fn.j.x-.5)*.7)*4.*worn*(1.-worn)*pathSoft,0.,1.);
      float dirtCoverage=worn*mix(.82,uPathTune.x+(.97-uPathTune.x)*fn.a.z,pathSoft)*(1.-road)*(1.-bank),trod=0.;
      ${WORLD_V2?`
      // Trodden yards and pads get the same treatment as the trail: a wide ramp, broken by noise at two scales, and never full cover,
      // so the moss and needles stay in it and its edge cannot be followed with the eye.
      trod=smoothstep(.12,.95,vBiome.x+(fn.g.y-.5)*.75+(fn.a.y-.5)*.5+(fn.d.w-.5)*.2);
      dirtCoverage=max(dirtCoverage,trod*(1.-road)*(1.-bank)*.62);
      `:''}
      // ---- The forest floor in layers (game/render/world/ground-layers.ts): scanned CC0 sets in two texture arrays, each with
      // its height in the colour's alpha. Masks say where each layer belongs; heights decide the edge between them, so moss
      // fills hollows, stones stand out of the litter and a path frays into the needles instead of fading.
      float steep=1.-smoothstep(.6,.84,slopeNormal.y);
      float flatGround=smoothstep(.8,.96,slopeNormal.y);
      float ground=(1.-road)*(1.-bank);
      float level=smoothstep(.7,.93,slopeNormal.y);
      vec3 floorNormal=inverseTransformDirection(normalize(vNormal),viewMatrix);
      FloorMix fm=floorMix(p,fn,vFloor,rootBlend,vBiome.w,level,ground,dirtCoverage*mix(1.,uPathTune.z,pathSoft),floorNormal.z);
      float wRock=stoneBlend*steep*ground;
      // Gravel shows at a path's edge only as a trace: on this damp floor the margin is moss and needles, and a full band of
      // the pale scan read as a dry gravel verge.
      float wRocky=(stoneBlend*(1.-steep)*.9+worn*(1.-worn)*.45*(1.-pathSoft)+fm.rocky)*ground;
      float wPath=dirtCoverage;
      // Needles (layer 2), leaves (1) and moss (3) lie where the floor data says; the base scan shows in what is left.
      float wRoots=fm.needle,wLitter=fm.litter,wMoss=max(fm.moss,fm.lichen*.95);
      float lichenShare=clamp(fm.lichen*.95/max(wMoss,.001),0.,1.);
      // A seat's own cover, none at its rim: moss on its north side, litter and needles lying in the hollows between the roots.
      // (The seat's cover is interpolated over its coarse rings, a smooth disk by itself: broken up here into tufts and fingers.)
      // (Full where it runs onto the bark, tufts further out: the edge below breaks it up like any other moss.)
      wMoss=min(1.,wMoss+vSeat.y*1.1*max(smoothstep(.75,1.,vSeat.y),smoothstep(.28,.72,fn.i.y*.62+fn.j.y*.38))*ground*(1.-dirtCoverage));
      // Fallen needles and leaves lie banked against a stem, over whatever moss grows there.
      wMoss*=1.-.9*smoothstep(.35,.9,vSeat.z);
      wRoots=min(1.,wRoots+vSeat.z*(.25+.75*smoothstep(.05,.45,vFloor.x))*(1.-vFloor.y*.75)*ground*(1.-dirtCoverage));
      wLitter=min(1.,wLitter+vSeat.z*vFloor.y*.85*ground*(1.-dirtCoverage));
      // Leaves drifted in from the birches round about, and a few anywhere, with their twigs.
      wLitter=max(wLitter,smoothstep(.56,.76,fn.h.z*.65+fn.e.w*.35)*(.48+.35*smoothstep(.02,.25,vFloor.y))*ground*(1.-dirtCoverage));
      // What creeps back over the trail's margin, where few feet go: needles under the trees, moss where it grows.
      float margin=4.*worn*(1.-worn)*ground*pathSoft;
      wRoots=min(1.,wRoots+margin*smoothstep(.44,.66,fn.i.w)*.9*smoothstep(.1,.5,vFloor.x+.2));
      wMoss=min(1.,wMoss+margin*smoothstep(.54,.7,fn.e.y)*.9*vFloor.z);
      // Lean ground: a layer that is hardly wanted goes, by degrees.
      if(uGroundLean>.5){
        vec4 kept=smoothstep(vec4(.05),vec4(.2),vec4(wLitter,wRoots,wMoss,wRocky));
        wLitter*=kept.x;wRoots*=kept.y;wMoss*=kept.z;wRocky*=kept.w;patchOne=.6;
      }
      float wFloor=max(.08,1.-max(max(max(wRock,wRocky),max(wPath,wRoots)),wLitter));
      ${RELIEF?`      // ---- Parallax occlusion on the near ground. The view ray is marched down into the leading layer's relief (the colour's
      // alpha), and every layer is then read where the ray meets that relief: needle mats, roots and stones stand above the
      // soil and hide what lies behind them as the view moves. One texture read a step (the patch's strongest tap), faded out
      // between 6 and 10 m, where the relief is smaller than a pixel. The masks above stay where they were: only what each
      // layer shows moves. Three things keep the march from drawing a feature more than once (the stacked, ghosted look the
      // first version had; tools/ghosting measures it): the march covers only the band of heights the scan really uses
      // (groundLayerBand), so a step is a few millimetres and not the 2 cm of the map's whole 0..1 range; the step count follows
      // how far the ray's shift runs in pixels, so a step moves the lookup about one pixel; and the crossing is found by
      // bisecting the last step, not by one linear guess between two samples that may lie on different stones.
      vec2 gDx=dFdx(groundUv),gDy=dFdy(groundUv);
      vec2 reliefShift=vec2(0.);float reliefShade=1.,reliefDepthOut=0.,reliefStepsOut=0.,reliefStepM=0.;
      if(uParallax>0.){
        vec3 toEye=cameraPosition-vGroundPosition;float eyeDistance=length(toEye);
        float reach=uParallax*(1.-smoothstep(6.,10.,eyeDistance))*(1.-steep)*ground*(1.-distantBlend)*(uSeat>.5?smoothstep(.62,.86,faceNormal.y):1.);
        if(reach>.01){
          int lead=0;float strongest=wFloor;
          if(wLitter>strongest){lead=1;strongest=wLitter;}
          if(wRoots>strongest){lead=2;strongest=wRoots;}
          if(wMoss>strongest){lead=3;strongest=wMoss;}
          if(wPath>strongest){lead=4;strongest=wPath;}
          if(wRocky>strongest){lead=5;strongest=wRocky;}
          vec4 frame=groundLayerFrame(lead);vec2 band=uReliefC.y>.5?groundLayerBand(lead):vec2(1.,0.);float layer=float(lead);
          float depth=uReliefC.z>.5?frame.w:groundLayerDepth(lead)*uReliefC.x;
          TexturePatch hp=groundTexturePatch(groundUv*frame.z+frame.xy);
          vec2 tapUv=hp.a,tapTurn=hp.ra;
          if(hp.w.y>hp.w.x&&hp.w.y>=hp.w.z){tapUv=hp.b;tapTurn=hp.rb;}else if(hp.w.z>hp.w.x&&hp.w.z>hp.w.y){tapUv=hp.c;tapTurn=hp.rc;}
          // The pixel's footprint is the unshifted one (taken above, in uniform control flow), never the patch's own.
          vec2 gx=patchRotate(gDx*frame.z,tapTurn),gy=patchRotate(gDy*frame.z,tapTurn);
          vec3 view=toEye/eyeDistance;
          float top=band.x,span=band.x-band.y,inv=1./span;
          // The whole depth of the relief as a shift of the lookup (the ground's metres), and the steps that cover it.
          vec2 full=-view.xz/max(view.y,.3)*vec2(1.,-1.)*depth*span*reach;
          float steps=clamp(ceil(length(full)/(max(length(gDx),length(gDy))*uRelief.w)),uRelief.x,uRelief.y);
          float dz=1./steps;vec2 perStep=full*frame.z*dz;
          // g is how far the ray is above the relief, in fractions of its depth: positive in the air, zero or less once inside.
          float h=reliefHeight(tapUv,layer,gx,gy);
          float g=(top-h)*inv,d=0.,dLo=0.,gLo=g;vec2 shift=vec2(0.);
          for(int i=0;i<RELIEF_STEPS;i++){
            if(g<=0.||float(i)>=steps)break;
            gLo=g;dLo=d;d+=dz;shift+=perStep;
            g=(top-reliefHeight(tapUv+patchRotate(shift,tapTurn),layer,gx,gy))*inv-d;
          }
          // The crossing lies in the last step: bisect it, then take the line through the two ends that remain.
          float lo=dLo,hi=d,gl=gLo,gh=g;
          if(g<=0.&&d>0.)for(int i=0;i<RELIEF_REFINE;i++){
            if(float(i)>=uRelief.z)break;
            float mid=.5*(lo+hi),gm=(top-reliefHeight(tapUv+patchRotate(full*frame.z*mid,tapTurn),layer,gx,gy))*inv-mid;
            if(gm>0.){lo=mid;gl=gm;}else{hi=mid;gh=gm;}
          }
          // A ray that never meets the relief runs on to the floor of its band.
          float hitDepth=g>0.?d:d>0.?mix(lo,hi,gl/max(gl-gh,1e-4)):0.;
          reliefShift=full*hitDepth;
          float hitH=top-hitDepth*span;reliefDepthOut=hitDepth;reliefStepsOut=steps;reliefStepM=length(perStep)/frame.z;
          // Relief shadows: from where the view ray met the relief, toward the sun. A ridge between the point and the sun
          // that stands above the sunbeam shades it, softly by how far above; this is what makes relief read in a still.
          vec3 sun=normalize(uSunDirection);
          if(sun.y>.05&&uReliefB.x>0.){
            vec2 toward=normalize(sun.xz+1e-5)*vec2(1.,-1.);
            float rise=sun.y/max(length(sun.xz),.05);
            vec2 at=tapUv+patchRotate(reliefShift*frame.z,tapTurn);float blocked=0.;
            for(int i=1;i<=6;i++){
              float run=.012*float(i*i)/3.;   // 4 mm to 12 cm out, closer steps near the point
              float hs=reliefHeight(at+patchRotate(toward*run*frame.z,tapTurn),layer,gx,gy);
              blocked=max(blocked,(hs-hitH)*depth-run*rise);
            }
            reliefShade=1.-reach*smoothstep(0.,.025,blocked)*.85*uReliefB.x;
          }
        }
      }`:`      // ---- Parallax occlusion on the near ground. The view ray is marched down into the leading layer's height (the colour's
      // alpha), and every layer is then read where the ray meets that relief: needle mats, roots and stones stand above the
      // soil and hide what lies behind them as the view moves. One texture read a step (the patch's strongest tap: its
      // weights are sharpened, so most of a patch is one tap), ten steps, faded out between 6 and 10 m, where the relief is
      // smaller than a pixel. The masks above stay where they were: only what each layer shows moves.
      float parallaxHeight=1.,reliefShade=1.,reliefDepthOut=0.,reliefStepsOut=10.,reliefStepM=0.;vec2 reliefShift=vec2(0.);
      if(uParallax>0.){
        vec3 toEye=cameraPosition-vGroundPosition;float eyeDistance=length(toEye);
        float reach=uParallax*(1.-smoothstep(6.,10.,eyeDistance))*(1.-steep)*ground*(1.-distantBlend)*(uSeat>.5?smoothstep(.62,.86,faceNormal.y):1.);
        if(reach>.01){
          int lead=0;float strongest=wFloor;
          if(wLitter>strongest){lead=1;strongest=wLitter;}
          if(wRoots>strongest){lead=2;strongest=wRoots;}
          if(wMoss>strongest){lead=3;strongest=wMoss;}
          if(wPath>strongest){lead=4;strongest=wPath;}
          if(wRocky>strongest){lead=5;strongest=wRocky;}
          vec4 frame=groundLayerFrame(lead);
          TexturePatch hp=groundTexturePatch(groundUv*frame.z+frame.xy);
          vec2 tapUv=hp.a,tapTurn=hp.ra;
          if(hp.w.y>hp.w.x&&hp.w.y>=hp.w.z){tapUv=hp.b;tapTurn=hp.rb;}else if(hp.w.z>hp.w.x&&hp.w.z>hp.w.y){tapUv=hp.c;tapTurn=hp.rc;}
          vec2 gx=patchRotate(hp.dx,tapTurn),gy=patchRotate(hp.dy,tapTurn);
          vec3 view=toEye/eyeDistance;
          // Shift of the read point (in this layer's texture units) per tenth of the relief's depth, as the ray descends.
          vec2 stepUv=-view.xz/max(view.y,.3)*frame.w*reach*vec2(1.,-1.)*frame.z*.1;
          float leadLayer=lead==4?pathLayer:float(lead);
          vec2 shift=vec2(0.);float depth=0.,h=textureGrad(uGroundColor,vec3(tapUv,leadLayer),gx,gy).a,lastH=h,lastDepth=0.;
          for(int i=0;i<10;i++){
            if(1.-h<=depth)break;
            lastH=h;lastDepth=depth;shift+=stepUv;depth+=.1;
            h=textureGrad(uGroundColor,vec3(tapUv+patchRotate(shift,tapTurn),leadLayer),gx,gy).a;
          }
          // Between the last step above the relief and the first below it, where the two lines cross.
          float below=depth-(1.-h),above=(1.-lastH)-lastDepth,t=above/max(above+below,1e-4);
          vec2 hit=depth>0.?shift-stepUv*(1.-t):vec2(0.);
          groundUv+=hit/frame.z;reliefShift=hit/frame.z;reliefStepM=length(stepUv/frame.z);reliefDepthOut=depth>0.?depth:0.;
          float hitH=mix(lastH,h,t);
          parallaxHeight=mix(1.,hitH,reach);
          // Relief shadows: from where the view ray met the relief, toward the sun. A ridge between the point and the sun
          // that stands above the sunbeam shades it, softly by how far above; this is what makes relief read in a still.
          vec3 sun=normalize(uSunDirection);
          if(sun.y>.05){
            vec2 toward=normalize(sun.xz+1e-5)*vec2(1.,-1.);
            float rise=sun.y/max(length(sun.xz),.05);
            vec2 at=tapUv+patchRotate(hit,tapTurn);float blocked=0.;
            for(int i=1;i<=6;i++){
              float run=.012*float(i*i)/3.;   // 4 mm to 12 cm out, closer steps near the point
              float hs=textureGrad(uGroundColor,vec3(at+patchRotate(toward*run*frame.z,tapTurn),leadLayer),gx,gy).a;
              blocked=max(blocked,(hs-hitH)*frame.w-run*rise);
            }
            reliefShade=1.-reach*smoothstep(0.,.025,blocked)*.85;
          }
        }
      }`}
      ${loop?nearSamples(devBuild):`TexturePatch floorP=groundTexturePatch(groundUv/2.5),litterP=groundTexturePatch(groundUv/3.+vec2(57.,9.)),rootsP=groundTexturePatch(groundUv/1.67+vec2(13.,71.));
      TexturePatch mossP=groundTexturePatch(groundUv/1.5+vec2(91.,37.)),pathP=groundTexturePatch(groundUv/mix(2.17,2.5,pathSoft)+vec2(29.,5.)),rockyP=groundTexturePatch(groundUv/2.+vec2(63.,44.));
      ${RELIEF?`// The relief moved the lookup, not the patches: their cells, taps and weights stay where the unshifted ground put them
      // (a shift that crossed into another cell read a different crop of the scan than the march had followed), and their
      // gradients are the pixel's own (a shifted uv has gradients that spike wherever the relief steps between pixels).
      shiftPatch(floorP,reliefShift/2.5);shiftPatch(litterP,reliefShift/3.);shiftPatch(rootsP,reliefShift/1.67);
      shiftPatch(mossP,reliefShift/1.5);shiftPatch(pathP,reliefShift/mix(2.17,2.5,pathSoft));shiftPatch(rockyP,reliefShift/2.);
      patchBand=uReliefB.y;`:''}
      vec4 cFloor=samplePatchLayer(uGroundColor,floorP,0.);
      vec4 cLitter=cFloor,cRoots=cFloor,cMoss=cFloor,cPath=cFloor,cRocky=cFloor,cRock=cFloor;
      if(wLitter>.02||road>.001)cLitter=samplePatchLayer(uGroundColor,litterP,1.);
      if(wRoots>.02)cRoots=samplePatchLayer(uGroundColor,rootsP,2.);
      if(wMoss>.02)cMoss=samplePatchLayer(uGroundColor,mossP,3.);
      if(wPath>.02||road>.001)cPath=samplePatchLayer(uGroundColor,pathP,pathLayer);
      if(wRocky>.02){cRocky=samplePatchLayer(uGroundColor,rockyP,5.);cRocky.rgb*=vec3(.66,.66,.64);}`}
      // The floor's colours by cause (ground-floor.ts): humus under the canopy and on the heath, the moss brought to olive and
      // its pale share of lichen.
      cFloor.rgb=floorTint(cFloor.rgb,shade,vFloor.w);
      if(wMoss>.02)cMoss.rgb=mossTint(cMoss.rgb,lichenShare);
      if(wPath>.02||road>.001){
        // Each candidate brought to this floor: the leafy mud a little warmer, the forest mud out of near black, the pale earth brown.
        // The leafy mud is half covered in small green leaves (13 % of the scan: hue past 45 degrees and saturated). Through the
        // earth's tint they came out a yellow khaki, and as the moss scan a dark emerald: neither is the green beside the path,
        // which is the floor scan's own moss mats. By uPathTune.y the leaves take the floor's colour at that very spot (the floor
        // is read at every pixel anyway), so the green on the path is the green round it by construction.
        vec3 pathScan=cPath.rgb;
        cPath.rgb*=uPathStyle<.5?vec3(1.):uPathStyle<1.5?uPathTint:uPathStyle<2.5?vec3(1.95,1.72,1.5):vec3(.92,.82,.68);
        if(uPathStyle>.5&&uPathStyle<1.5){
          float hi=max(max(pathScan.r,pathScan.g),pathScan.b),lo=min(min(pathScan.r,pathScan.g),pathScan.b);
          float leaf=smoothstep(.72,.92,(pathScan.g-pathScan.b)/max(pathScan.r-pathScan.b,1e-4))*smoothstep(.3,.45,(hi-lo)/max(hi,1e-4));
          cPath.rgb=mix(cPath.rgb,cFloor.rgb,leaf*uPathTune.y);
          // Earth and trodden needles, darker down the middle where it is walked.
          cPath.rgb=pathEarth(cPath.rgb,.55)*(1.-.2*smoothstep(.6,1.,worn));
        }
      }
      // Rock is read only where it shows, here and for its normals below (nothing of it is blended in where wRock is under .02).
      bool rocky=wRock>.02;
      TexturePatch stoneX=patchWhere(rocky&&stoneWeights.x>0.,vGroundPosition.zy/2.+vec2(21.,48.),atDx.zy/2.,atDy.zy/2.);
      TexturePatch stoneY=patchWhere(rocky&&stoneWeights.y>0.,vGroundPosition.xz/2.+vec2(21.,48.),atDx.xz/2.,atDy.xz/2.);
      TexturePatch stoneZ=patchWhere(rocky&&stoneWeights.z>0.,vGroundPosition.xy/2.+vec2(21.,48.),atDx.xy/2.,atDy.xy/2.);
      if(rocky){
        cRock=vec4(0.);
        if(stoneWeights.x>0.)cRock+=samplePatchLayer(uGroundColor,stoneX,6.)*stoneWeights.x;
        if(stoneWeights.y>0.)cRock+=samplePatchLayer(uGroundColor,stoneY,6.)*stoneWeights.y;
        if(stoneWeights.z>0.)cRock+=samplePatchLayer(uGroundColor,stoneZ,6.)*stoneWeights.z;
      }
      // The floor's relief (ground-floor.ts): moss cushions stand on the hummocks, needles drift into the hollows between them.
      FloorRelief fr=floorRelief(p);
      // A moss edge is no outline. The cover thins over some 30 cm, first to the moss's own tops and then to single tufts, along a
      // border that wanders by 30 and by 4 cm; it lies over whatever the other layers make there. mossField is how much moss wants
      // to be at a spot (smooth), mossCover whether this texel has it.
      float mossField=0.,mossCover=0.;
      if(wMoss>.02){
        mossField=clamp(wMoss*1.2-.12+(fn.c.z-.5)*1.1+(fr.mound-.5)*.5,0.,1.)*min(1.,wMoss*3.);
        float edge=clamp(mossField+(surfaceNoise(p*25.+3.)-.5)*.6*min(1.,mossField*4.),0.,1.);
        float tops=.91-edge*(.18+.3*edge);  // the height in the scan above which it shows
        mossCover=mix(smoothstep(tops-.025,tops+.025,cMoss.a)*step(.01,edge),smoothstep(.3,.6,edge),smoothstep(7.,14.,detailDistance));
      }
      wMoss=0.;
      // (Needles banked against a foot lie heaped and dry: nothing darker than their neighbours where they meet the bark.)
      if(wRoots>.02)cRoots.rgb=needleAge(cRoots.rgb,fn,max(fr.mound,vSeat.z*.55));
      float hollow=1.-smoothstep(.3,.62,fr.mound),heaped=fr.drift-.5;
      // Height blend: each layer stands at its own height plus how much it is wanted; within a short band of the highest, layers share.
      float hFloor=cFloor.a*.7+wFloor,hLitter=wLitter>.02?cLitter.a*.7+wLitter+heaped*.35+(hollow-.5)*.25:-9.,hRoots=wRoots>.02?cRoots.a*.7+wRoots+heaped*.3+(hollow-.5)*.3:-9.,hMoss=wMoss>.02?cMoss.a*.7+wMoss-(hollow-.5)*.55-heaped*.2:-9.;
      // The forest mud's height map is nearly flat and high: at full weight it took every pixel of the path and cut a hard edge.
      float hPath=wPath>.02?cPath.a*(uPathStyle<.5?.7:abs(uPathStyle-2.)<.5?.15:.5)+wPath:-9.,hRocky=wRocky>.02?cRocky.a*.7+wRocky:-9.,hRock=wRock>.02?cRock.a*.7+wRock:-9.;
      float top=max(max(max(hFloor,hLitter),max(hRoots,hMoss)),max(max(hPath,hRocky),hRock))-.16;
      float bFloor=max(hFloor-top,0.),bLitter=max(hLitter-top,0.),bRoots=max(hRoots-top,0.),bMoss=max(hMoss-top,0.),bPath=max(hPath-top,0.),bRocky=max(hRocky-top,0.),bRock=max(hRock-top,0.);
      {float under=bFloor+bLitter+bRoots+bPath+bRocky+bRock,left=1.-mossCover;
        bFloor*=left;bLitter*=left;bRoots*=left;bPath*=left;bRocky*=left;bRock*=left;bMoss=mossCover*under;}
      float bSum=bFloor+bLitter+bRoots+bMoss+bPath+bRocky+bRock+1e-5;
      vec3 groundColor=(cFloor.rgb*bFloor+cLitter.rgb*bLitter+cRoots.rgb*bRoots+cMoss.rgb*bMoss+cPath.rgb*bPath+cRocky.rgb*bRocky+cRock.rgb*bRock)/bSum;
      float groundHeight=(cFloor.a*bFloor+cLitter.a*bLitter+cRoots.a*bRoots+cMoss.a*bMoss+cPath.a*bPath+cRocky.a*bRocky+cRock.a*bRock)/bSum;
      ${devBuild?`// Dev: how many scan copies are layered in this pixel, as 1 / (sum of squared tap weights over all layers).
      float tapSumSq=0.;{float nF=bFloor/bSum,nL=bLitter/bSum,nR=bRoots/bSum,nM=bMoss/bSum,nP=bPath/bSum,nK=bRocky/bSum,nS=bRock/bSum;
        ${loop?'':'vec3 taps[6]=vec3[6](floorP.w,litterP.w,rootsP.w,mossP.w,pathP.w,rockyP.w);'}
        tapSumSq=nF*nF*dot(taps[0],taps[0])+nL*nL*dot(taps[1],taps[1])+nR*nR*dot(taps[2],taps[2])+nM*nM*dot(taps[3],taps[3])+nP*nP*dot(taps[4],taps[4])+nK*nK*dot(taps[5],taps[5])+nS*nS;}`:''}
      vec3 leafColor=cLitter.rgb,dirt=cPath.rgb;
      // The stony layer's scan is the palest of the set; on this island the stones are dark and damp.
      float stoneShare=bRock/bSum;
      // Broad variation over tens of metres: patches of sun-bleached and damp ground, never a visible repeat.
      float broad=surfaceNoise(p*.065+5.)*.65+surfaceNoise(p*.19)*.35;
      groundColor*=mix(vec3(.84,.87,.8),vec3(1.07,1.05,.98),broad);
      ${road?road.colour:`if(road>.001){
        float roadDistance=abs(p.y-roadCenter(p.x));
        float roadWidth=roadHalfWidth(p.x);
        float shoulder=smoothstep(roadWidth*.42,roadWidth+.2,roadDistance);
        float roadMoss=smoothstep(.36,.76,surfaceNoise(p*.23))*(.12+shoulder*.72);
        float tracks=exp(-pow((roadDistance-roadWidth*.48)/.23,2.));
        vec3 asphalt=samplePatch(uRoadMap,roadPatch).rgb*.78;
        asphalt*=.86+surfaceNoise(p*.09+71.)*.26;
        asphalt*=1.-tracks*.09;
        // Real litter and soil reclaim the shoulders; no flat green paint.
        vec3 reclaimed=mix(groundColor,leafColor*vec3(.68,.63,.53),.32);
        vec3 roadSurface=mix(asphalt,reclaimed,roadMoss);
        float sediment=shoulder*smoothstep(.36,.7,surfaceNoise(p*.61+vec2(8.,31.)))*.42;
        roadSurface=mix(roadSurface,leafColor*vec3(.66,.6,.49),sediment);
        groundColor=mix(groundColor,roadSurface,road*.94);
      }`}
      {float far=smoothstep(12.,26.,distance(cameraPosition,vGroundPosition));if(far>0.)groundColor=plantCover(groundColor,fn,vFloor,smoothstep(.55,.82,floorNormal.y),(1.-road)*(1.-dirtCoverage),far);}
      if(bank>.001){
        vec3 pebbles=samplePatch(uBedMap,gravelPatch).rgb;
        pebbles*=mix(vec3(.86,.88,.79),vec3(1.08,1.03,.97),surfaceNoise(p*.21+36.));
        float wetness=1.-smoothstep(.02,.55,vGroundPosition.y-streamHeight(vGroundPosition.z));
        groundColor=mix(groundColor,pebbles*mix(.78,.52,wetness),bank);
      }
      if(distantBlend>0.){
        vec3 baseNormal=inverseTransformDirection(normalize(vNormal),viewMatrix);
        groundColor=mix(groundColor,${WORLD_V2?'farGround(vGroundPosition,baseNormal)':'uDistantTint*horizonTexture(uStoneMap,vGroundPosition,baseNormal)'},distantBlend);
      }
      float mtnSky=1.;
      float sandCover=0.,snowCover=0.,mz=0.,beachWet=0.,shingle=0.,strand=0.;Mountain mtn;
      TexturePatch coastDetail=patchWhere(false,p,p,p);
      ${WORLD_V2?`
      float coast=coastDistance(p),lake=lakeDistance(p);
      float brokenEdge=(surfaceNoise(p*.22)-.5)*4.+(surfaceNoise(p*1.1)-.5)*1.3;
      sandCover=max(1.-smoothstep(beachWidth(p)*.65,beachWidth(p)+8.,coast+brokenEdge),
        (1.-smoothstep(2.,8.,lake+brokenEdge*.4))*.65);
      sandCover*=smoothstep(.55,.9,slopeNormal.y)*(1.-road);
      snowCover=snowCoverage(vGroundPosition,slopeNormal);
      if(max(sandCover,snowCover)>.001){
        coastDetail=patchWhere(true,groundUv/.85+vec2(17.,63.),uvDx/.85,uvDy/.85);
        ${RELIEF?'shiftPatch(coastDetail,reliefShift/.85);':''}
      }
      if(sandCover>.001){
        gravelPatch=patchWhere(true,groundUv/2.2+vec2(9.,31.),uvDx/2.2,uvDy/2.2);
        vec3 scan=coastPatch(uCoastalMap,coastDetail,0.).rgb;
        strand=1.-smoothstep(70.,110.,coast);
        float grain=clamp(dot(scan,vec3(.2126,.7152,.0722))*1.25+.38,.42,.9);
        float dampLake=(1.-smoothstep(.05,.45,vGroundPosition.y-${LAKE_LEVEL.toFixed(2)}))*(1.-smoothstep(4.,14.,lake));
        vec3 sand=SAND_ALBEDO*grain*mix(1.,.46,dampLake);
        if(strand>.001){
          // Windrows of dark pebbles follow the last high water. Roughen the edge in metres on
          // the beach itself so the tide mark wraps the hummocks and breaks around dry pockets.
          float drift=surfaceNoise(p*.68+12.)-.5,grit=surfaceNoise(p*3.1+37.)-.5;
          float wrack=coast+brokenEdge*.4+drift*.64+grit*.28;
          float height=vGroundPosition.y-(${SEA_LEVEL.toFixed(2)})+drift*.11+grit*.04;
          beachWet=strand*(1.-smoothstep(.08,.34,height));
          float strip=1.-smoothstep(0.,1.4,abs(wrack-5.3));
          shingle=strand*smoothstep(.26,.86,strip*.48+drift*.48+grit*.38+broad*.86)*.87;
          vec3 sediment=STRAND_ALBEDO*grain*(.77+broad*.37+drift*.24+grit*.19);
          if(shingle>.005)sediment=mix(sediment,samplePatch(uBedMap,gravelPatch).rgb*vec3(.79,.85,.87),shingle);
          sand=mix(sand,sediment*mix(1.,.35,beachWet),strand);
        }
        groundColor=mix(groundColor,sand,sandCover);
      }
      // The forest floor gives way to the mountain's ground cover before the actual streaming edge (112 m at most).
      // Height, normal and sky occlusion meet the same 4 m terrain there, even when the edge moves during streaming.
      vec3 mtnDx=dFdx(vGroundPosition),mtnDy=dFdy(vGroundPosition);
      mz=mountainZone(vGroundPosition);
      if(mz>.001){
        float mtnFar=smoothstep(uNearCoverage*.54,uNearCoverage,detailDistance);
        vec3 mtnN=inverseTransformDirection(normalize(vNormal),viewMatrix);
        if(mtnFar>0.){
          vec3 edge=texture(uMacro,macroAt(p,2.)).gba;
          if(edge.z>0.){
            vec2 e=edge.xy*2.-1.;
            vec3 ridge=normalize(vec3(2.*e.x,1.-dot(e,e),2.*e.y));
            mtnN=normalize(mix(mtnN,ridge,distantBlend));
            mtnSky=mix(1.,mix(edge.z,sqrt(edge.z),.38),mtnFar*mz);
          }
        }
        mtn=mountainLook(vGroundPosition,mtnN,mountainGeo(vGroundPosition),mtnDx,mtnDy);
        mz*=mix(smoothstep(.1,.24,1.-mtnN.y)*(1.-mtn.forest),1.,mtnFar);
        snowCover*=1.-mz;sandCover*=1.-mz;
        groundColor=mix(groundColor,mtn.albedo,mz);
      }
      if(snowCover>.001)groundColor=mix(groundColor,coastPatch(uCoastalMap,coastDetail,1.).rgb*vec3(.88,.94,1.),snowCover);
      `:''}
      diffuseColor.rgb=groundColor;
      `).replace('#include <roughnessmap_fragment>',`
      // The layers' normals and roughness, from the second array, for the layers the colour blend used.
      ${loop?'vec4 groundSurface=surfaces[0]*bFloor+surfaces[1]*bLitter+surfaces[2]*bRoots+surfaces[3]*bMoss+surfaces[4]*bPath+surfaces[5]*bRocky;':`vec4 sFloor=samplePatchLayerSurface(uGroundSurface,floorP,0.);
      vec4 groundSurface=sFloor*bFloor;
      if(bLitter>0.)groundSurface+=samplePatchLayerSurface(uGroundSurface,litterP,1.)*bLitter;
      if(bRoots>0.)groundSurface+=samplePatchLayerSurface(uGroundSurface,rootsP,2.)*bRoots;
      if(bMoss>0.)groundSurface+=samplePatchLayerSurface(uGroundSurface,mossP,3.)*bMoss;
      if(bPath>0.)groundSurface+=samplePatchLayerSurface(uGroundSurface,pathP,pathLayer)*bPath;
      if(bRocky>0.)groundSurface+=samplePatchLayerSurface(uGroundSurface,rockyP,5.)*bRocky;`}
      groundSurface/=max(bSum-bRock,1e-5);
      // Each stuff its own sheen (needles and leaves a little, moss none, damp humus in the hollows and trodden earth more), over
      // the scans' own variation.
      float stuff=(bFloor*.86+bLitter*.74+bRoots*.74+bMoss*.98+bPath*mix(.86,.72,smoothstep(.6,1.,worn))+bRocky*.8)/max(bSum-bRock,1e-5);
      float roughnessFactor=clamp(mix(groundSurface.w,stuff,.65)-.12*hollow*(1.-bMoss/bSum),.35,1.);
      ${road?road.roughness:'if(road>.001)roughnessFactor=mix(roughnessFactor,samplePatch(uRoadNormal,roadPatch).a*.82+.08,road);'}
      if(bank>.001)roughnessFactor=mix(roughnessFactor,samplePatch(uBedNormal,gravelPatch).a*.72+.12,bank);
      roughnessFactor=mix(roughnessFactor,.98,distantBlend);
      if(sandCover>.001)roughnessFactor=mix(roughnessFactor,mix(coastPatch(uCoastalNormal,coastDetail,0.).a*.72+.15,.43+.17*shingle,beachWet),sandCover);
      if(snowCover>.001)roughnessFactor=mix(roughnessFactor,.94,snowCover);
      if(mz>.001)roughnessFactor=mix(roughnessFactor,mtn.roughness,mz);
      `).replace('#include <normal_fragment_maps>',`
      vec3 detailNormal=normalize(vec3(groundSurface.xy,max(groundSurface.z,.05)));
      ${road?road.normal:'if(road>.001){vec3 n=samplePatchNormal(uRoadNormal,roadPatch);n.xy*=.5;detailNormal=mix(detailNormal,n,road);}'}
      if(bank>.001){vec3 n=samplePatchNormal(uBedNormal,gravelPatch);n.xy*=.65;detailNormal=mix(detailNormal,n,bank);}
      if(sandCover>.001){
        vec3 sandN=mix(vec3(0.,0.,1.),coastNormal(coastDetail,0.),.62-.26*beachWet);
        if(shingle>.005)sandN=mix(sandN,samplePatchNormal(uBedNormal,gravelPatch),shingle*.74);
        detailNormal=mix(detailNormal,normalize(sandN),sandCover);
      }
      if(snowCover>.001)detailNormal=mix(detailNormal,coastNormal(coastDetail,1.),snowCover*.7);
      vec3 worldGroundNormal=inverseTransformDirection(normal,viewMatrix);
      {
        // Hummocks and clumps tilt the light; moss lifts its cushions higher, a trodden way is flat.
        float shaped=ground*(1.-steep)*(1.-distantBlend)*(1.-sandCover)*(1.-snowCover)*(1.-.7*dirtCoverage),near=1.-smoothstep(32.,48.,detailDistance);
        vec2 tilt=(fr.rise+fr.lumps*near*(1.+1.4*bMoss/bSum))*shaped;
        // A cushion stands some 2 cm over what it grows on: the slope of how much moss wants to be there turns its flank to the
        // light. Not of the cover itself, which jumps within a pixel and dotted every edge with black specks.
        float cushion=mossField*.022*(1.-smoothstep(7.,14.,detailDistance));
        vec3 px=dFdx(vGroundPosition),py=dFdy(vGroundPosition);vec2 rises=vec2(dFdx(cushion),dFdy(cushion));
        float across=px.x*py.z-px.z*py.x;
        if(abs(across)>1e-9)tilt+=clamp(vec2(rises.x*py.z-rises.y*px.z,rises.y*px.x-rises.x*py.x)/across,-.55,.55)*ground;
        worldGroundNormal=normalize(worldGroundNormal-vec3(tilt.x,0.,tilt.y));
      }
      vec3 groundTangent=normalize(vec3(worldGroundNormal.y,-worldGroundNormal.x,0.));
      vec3 groundBitangent=normalize(cross(worldGroundNormal,groundTangent));
      vec3 surfaceNormal=normalize(groundTangent*detailNormal.x+groundBitangent*detailNormal.y+worldGroundNormal*detailNormal.z);
      if(stoneShare>.002){
        vec3 nx=vec3(0.,0.,1.),ny=vec3(0.,0.,1.),nz=vec3(0.,0.,1.);
        if(stoneWeights.x>0.)nx=samplePatchLayerSurface(uGroundSurface,stoneX,6.).xyz;
        if(stoneWeights.y>0.)ny=samplePatchLayerSurface(uGroundSurface,stoneY,6.).xyz;
        if(stoneWeights.z>0.)nz=samplePatchLayerSurface(uGroundSurface,stoneZ,6.).xyz;
        nx.xy*=.8;ny.xy*=.8;nz.xy*=.8;
        vec3 nX=vec3(worldGroundNormal.x*abs(nx.z),worldGroundNormal.y+nx.y,worldGroundNormal.z+nx.x);
        vec3 nY=vec3(worldGroundNormal.x+ny.x,worldGroundNormal.y*abs(ny.z),worldGroundNormal.z+ny.y);
        vec3 nZ=vec3(worldGroundNormal.x+nz.x,worldGroundNormal.y+nz.y,worldGroundNormal.z*abs(nz.z));
        vec3 stoneDetail=normalize(nX*stoneWeights.x+nY*stoneWeights.y+nZ*stoneWeights.z);
        surfaceNormal=normalize(mix(surfaceNormal,stoneDetail,stoneShare*(1.-sandCover)*(1.-snowCover)));
      }
      normal=normalize(mat3(viewMatrix)*mix(surfaceNormal,worldGroundNormal,distantBlend));
      if(mz>.001)normal=normalize(mix(normal,mat3(viewMatrix)*mtn.normal,mz));
      `).replace('#include <lights_physical_fragment>',`
      #include <lights_physical_fragment>
      // Moss, needles, litter and dry soil are loose fibre and crumbs: seen along the ground they hide their own glints. The standard
      // material makes any surface a mirror at a grazing angle (F90 of 1), and a low moon ahead turned the floor beside the path white as
      // snow (.178 of white on the brightest tenth of the lower half, .091 without it). The road, wet banks and wet sand keep theirs.
      {float sheen=mix(1.,${LOOSE_SHEEN},(1.-road)*(1.-bank)*(1.-sandCover*beachWet)*(1.-mz));material.specularColor*=sheen;material.specularF90*=sheen;}
      `).replace('#include <lights_fragment_end>',`
      #include <lights_fragment_end>
      // The relief's own shadows (see the parallax above) take the direct light only: sky light still reaches the hollows.
      reflectedLight.directDiffuse*=reliefShade;reflectedLight.directSpecular*=reliefShade;
      // Occlusion dims the sky's light alone, in the hollows between hummocks and clumps. Creases where things meet are the
      // lighting's own occlusion pass.
      float groundAo=1.-.24*hollow-.14*(1.-smoothstep(.25,.6,fr.drift))*(1.-distantBlend);
      reflectedLight.indirectDiffuse*=mtnSky*groundAo;reflectedLight.indirectSpecular*=mtnSky*groundAo;
      // Past the sun's own 72 m map (shadows.ts) the island-wide one (far-shadow.ts) carries the trees' and the land's shadows.
      {float w=smoothstep(26.,34.,length(vGroundPosition.xz-cameraPosition.xz));if(w>0.){
        float bias=mix(.8,max(.8,uBeachBias),strand*sandCover);
        float far=mix(1.,farShadow(vGroundPosition,bias),w);reflectedLight.directDiffuse*=far;reflectedLight.directSpecular*=far;
      }}
      `);
    // Dev debug views (uReliefB.z), as grey: 1 the layer count * .06, 2 a constant (uReliefB.w), 3 the depth the ray reached * .5, 4 the steps * .01,
    // 5 how far the lookup jumps between neighbouring pixels (pixels * .04), 6 how far one march step moves it (pixels * .04).
    if(devBuild)shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      #include <opaque_fragment>
      if(uReliefB.z>.5){
        float footprint=max(length(dFdx(vGroundPosition.xz)),length(dFdy(vGroundPosition.xz)))+1e-6;
        float jump=(length(dFdx(reliefShift))+length(dFdy(reliefShift)))*.5/footprint;
        float v=uReliefB.z>5.5?reliefStepM/footprint*.04:uReliefB.z>4.5?jump*.04:uReliefB.z>3.5?reliefStepsOut*.01:uReliefB.z>2.5?reliefDepthOut*.5:uReliefB.z>1.5?uReliefB.w:clamp(1./max(tapSumSq,1e-4),1.,8.)*.06;
        gl_FragColor=vec4(vec3(v),1.);
      }
      `);
    if(WORLD_V2){
      const {text,features,missed}=specializeGround(shader.fragmentShader,mask,compactPrograms);
      if(devBuild&&missed)console.warn(`SILENCE: missing ground mask ${missed}, using the whole shader.`);
      if(features)shader.uniforms.uGroundFeatures={value:features};
      shader.fragmentShader=text;
    }
    useNoiseLattice(shader,noiseRows);
  };
  // The straight forest floor is compiled without the road, river, mountains or distant hand-over. Other tiles
  // can share the bridge program while keeping their own masks (sim/world/ground-features.ts).
  const cacheKey=(mask:number)=>`silence-ground-layers-v6${WORLD_V2?`-w2-${WORLD_SEED}`:''}-${perfOn('groundTaps')?'taps':'all'}-${perfOn('groundRelief')?'relief':'legacy'}${devBuild?'-dev':''}-${compactPrograms?'shared':'cut'}${road?.table?'-lookup':''}${groundLoop?'-loop':''}${latticeKey()}-${groundProgram(mask,compactPrograms)}`;
  material.onBeforeCompile=compileGround(FULL_GROUND);
  material.userData.parallax=parallax;material.userData.relief=relief;
  material.customProgramCacheKey=()=>cacheKey(FULL_GROUND);
  const groundVariants=new Map<number,THREE.MeshStandardMaterial>();
  let bandMaterials:THREE.Material[]|undefined;
  /** The ground's material with only `keep` left in: any of the GROUND_ features or none, with or without GROUND_FAR. */
  const groundVariant=(keep:number)=>{
    let variant=groundVariants.get(keep);
    if(!variant){
      variant=new THREE.MeshStandardMaterial({roughness:1,color:0xffffff});variant.userData=material.userData;
      variant.onBeforeCompile=compileGround(keep);
      variant.customProgramCacheKey=()=>cacheKey(keep);
      groundVariants.set(keep,variant);
    }
    return variant;
  };
  // Seats (ground-seat.ts) are drawn by the very programs of the ground under them (same cache keys), with uSeat on.
  const seatMaterials=new Map<number,THREE.MeshStandardMaterial>();
  const seatMaterial=(keep:number,kind=1)=>{
    let seat=seatMaterials.get(keep*4+kind);
    if(!seat){
      const own=new THREE.MeshStandardMaterial({roughness:1,color:0xffffff}),compile=compileGround(keep);
      own.userData=material.userData;
      own.onBeforeCompile=(shader,renderer)=>{compile.call(own,shader,renderer);shader.uniforms.uSeat={value:kind};};
      own.customProgramCacheKey=()=>cacheKey(keep);
      seatMaterials.set(keep*4+kind,own);seat=own;
    }
    return seat;
  };
  // Their programs are built behind the loading veil (in every light state, like everything else): a tile by the river must not
  // compile the bank's variant in the frame it is first drawn.
  let variantsWarmed=false;
  const warmGroundVariants=()=>{
    const warm=scene.userData.gpuWarmup as GpuWarmup|undefined;if(!warm)return;
    variantsWarmed=true;
    const stand=new THREE.PlaneGeometry(1,1),group=new THREE.Group();
    stand.setAttribute('floorCover',new THREE.BufferAttribute(new Float32Array(16),4));stand.setAttribute('treeGround',new THREE.BufferAttribute(new Float32Array(4),1));stand.setAttribute('biome',new THREE.BufferAttribute(new Float32Array(16),4));stand.setAttribute('horizonY',new THREE.BufferAttribute(new Float32Array(4),1));
    for(const keep of groundSpecializations(compactPrograms)){const mesh=new THREE.Mesh(stand,groundVariant(keep));mesh.receiveShadow=true;group.add(mesh);}
    warm.add({label:'ground variants',textures:[],object:group});
  };
  // `keep` is the minimum set of features the tile's program must provide.
  const terrainChunks=new Map<string,{tile:TerrainTile;mesh:THREE.Mesh;keep:number}>();
  // The low-detail distant surface preserves the mountain silhouette and covers
  // teleports while near chunks stream. It is below the exact walkable surface.
  // The water's far reflection pass (river.ts) sets this to the sea's level while it draws: the ground under the water is cut
  // away there, as the reflector's oblique near plane should do but cannot reliably with a 20 km far plane (the seabed showed
  // in the sea's reflection as dark streaks along the horizon). Below everything otherwise.
  const reflectionClip={value:-1e9};scene.userData.reflectionClip=reflectionClip;
  const horizonMaterial=new THREE.MeshStandardMaterial({map:stoneMap,color:horizonColor,roughness:.98});
  horizonMaterial.onBeforeCompile=shader=>{
    shader.uniforms.uNearCenter={value:nearCenter};
    shader.uniforms.uNearCoverage=nearCoverage;
    shader.uniforms.uBeachBias=beachBias;
    shader.uniforms.uCoastalMap={value:coastalMap};shader.uniforms.uCoastalNormal={value:coastalNormal};
    shader.uniforms.uMountainColor={value:mountain.color};shader.uniforms.uMountainSurface={value:mountain.surface};shader.uniforms.uMacro={value:mountainMacro};shader.uniforms.uSunDirection=sunDirection;shader.uniforms.uReflectionClip=reflectionClip;if(farShadow)Object.assign(shader.uniforms,farShadow.uniforms);shader.uniforms.uGroundColor={value:groundLayers.color};
    shader.vertexShader=`attribute vec4 horizonA,horizonB;varying vec4 vHorizonA,vHorizonB;varying vec3 vHorizon;varying vec3 vRidgeNormal;\n${shader.vertexShader}`.replace('#include <worldpos_vertex>','#include <worldpos_vertex>\nvHorizonA=horizonA;vHorizonB=horizonB;vHorizon=(modelMatrix*vec4(transformed,1.)).xyz;vRidgeNormal=normalize(mat3(modelMatrix)*normal);');
    shader.fragmentShader=`uniform vec2 uNearCenter;uniform float uNearCoverage,uReflectionClip;uniform vec3 uSunDirection;varying vec3 vHorizon;varying vec3 vRidgeNormal;\n${farShadowSource}\n${textureVariationGLSL}\nuniform sampler2DArray uGroundColor;\n${groundFloorGLSL}\n${WORLD_V2?farGroundGLSL(groundLoop):''}\n${horizonTextureGLSL}\n${horizonGLSL}\nfloat hz=0.;Mountain hm;\n${coastalGLSL}\n${coastalMaterialGLSL}\n${shader.fragmentShader}`.replace('#include <map_fragment>',`
      if(length(vHorizon.xz-uNearCenter)<uNearCoverage||vHorizon.y<uReflectionClip)discard;
      ${WORLD_V2?`
      vec3 mtnDx=dFdx(vHorizon),mtnDy=dFdy(vHorizon);
      hz=mountainZone(vHorizon);
      if(hz<1.)diffuseColor.rgb=farGround(vHorizon,normalize(vRidgeNormal));
      if(hz>.001){hm=mountainLook(vHorizon,normalize(vRidgeNormal),mountainGeo(vHorizon),mtnDx,mtnDy);diffuseColor.rgb=mix(diffuseColor.rgb,hm.albedo,hz);}
      TexturePatch detail=groundTexturePatch(vHorizon.xz/2.1);
      float snow=snowCoverage(vHorizon,normalize(vRidgeNormal));
      float sand=(1.-smoothstep(beachWidth(vHorizon.xz)*.65,beachWidth(vHorizon.xz)+8.,coastDistance(vHorizon.xz)))*smoothstep(.55,.9,vRidgeNormal.y);
      diffuseColor.rgb=mix(diffuseColor.rgb,STRAND_ALBEDO*clamp(dot(coastPatch(uCoastalMap,detail,0.).rgb,vec3(.2126,.7152,.0722))*1.25+.38,.42,.9),sand);
      diffuseColor.rgb=mix(diffuseColor.rgb,coastPatch(uCoastalMap,detail,1.).rgb*vec3(.88,.94,1.),snow*(1.-hz));
      `:'diffuseColor.rgb*=horizonTexture(map,vHorizon,vRidgeNormal);'}
    `).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n      if(hz>.001)roughnessFactor=mix(roughnessFactor,hm.roughness,hz);')
      .replace('#include <lights_physical_fragment>',`#include <lights_physical_fragment>\n      {float sheen=mix(${LOOSE_SHEEN},1.,hz);material.specularColor*=sheen;material.specularF90*=sheen;}`)
      .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n      if(hz>.001)normal=normalize(mix(normal,mat3(viewMatrix)*hm.normal,hz));')
      // The land's own shadows and sky occlusion beyond the sun's shadow map (terrain-horizon.ts).
      .replace('#include <lights_fragment_end>',`
        #include <lights_fragment_end>
        float beyond=smoothstep(0.,36.,length(vHorizon.xz-uNearCenter)-uNearCoverage);
        float bias=mix(.8,1.2,beyond);
        ${WORLD_V2?'bias=mix(bias,max(bias,uBeachBias),sand);':''}
        float sh=mix(1.,horizonShadow(normalize(uSunDirection)),beyond)*farShadow(vHorizon,bias);
        float skyView=horizonSky();
        float sky=mix(1.,mix(skyView,sqrt(skyView),.38*hz),mix(hz,1.,beyond));
        reflectedLight.directDiffuse*=sh;reflectedLight.directSpecular*=sh;
        reflectedLight.indirectDiffuse*=sky;reflectedLight.indirectSpecular*=sky;
      `);
    useNoiseLattice(shader,noiseRows);
  };
  const horizon=new THREE.Group(),horizonCasterMaterial=new THREE.MeshBasicMaterial();
  let horizonGeometry:THREE.BufferGeometry|undefined,caster:THREE.Mesh|undefined;
  let sections:THREE.BufferGeometry[]=[];
  // The mountain silhouette is retained in the main view (layer 2 is enabled
  // by the game camera), but does not need a duplicate draw in the water's
  // layer-0 reflection. Reflected terrain fades into the same fog/sky before
  // this coarse horizon contributes a visible landmark.
  horizon.name='Coastal headlands and alpine skyline';horizon.layers.set(2);
  // Layer 3: the water's far reflection pass (river.ts) draws it, with the far range and the sky, out to the far plane.
  horizon.layers.enable(3);scene.add(horizon);
  // The 148,225 heights and their eight horizons took 1.3 s on the page thread.
  // Build them alongside the near terrain, forest and shader compilation. The
  // loading veil still waits for the grid and both bakes that depend on it.
  const horizonItem='mountain-bake:horizon',manager=THREE.DefaultLoadingManager;
  const background=!!renderer&&WORLD_V2&&perfOn('horizonWorker')&&typeof Worker!=='undefined';
  if(background)manager.itemStart(horizonItem);
  const cancelHorizon=requestHorizonGrid(MACRO_N,MACRO_STEP,-WORLD_EXTENT,()=>background?startWorldWorker('bake'):undefined,({heights,n,step,x0,a,b})=>{
    heightGrid={heights,n,step,x0};
    horizonGeometry=groundGeometry(WORLD_EXTENT*2,n-1,0,0,undefined,heights);
    horizonGeometry.setAttribute('horizonA',new THREE.BufferAttribute(a,4,true));horizonGeometry.setAttribute('horizonB',new THREE.BufferAttribute(b,4,true));
    sections=perfOn('horizonTiles')?horizonTiles(horizonGeometry,n-1,6):[horizonGeometry];
    for(const section of sections){
      const piece=new THREE.Mesh(section,horizonMaterial);piece.renderOrder=2;
      piece.layers.set(2);piece.layers.enable(3);piece.matrixAutoUpdate=false;horizon.add(piece);freeze(piece);
    }
    // The complete basin also casts into the island-wide shadow, even below near tiles.
    if(farShadow){
      caster=new THREE.Mesh(horizonGeometry,horizonCasterMaterial);caster.name='Distant ground (shadow caster)';caster.matrixAutoUpdate=false;
      farShadow.casters.add(caster);farShadow.invalidate();
    }
    if(WORLD_V2)void bakeIslandMasks(heights,n,step,x0).then(bake=>{
      if(disposedMacro)return;
      setPanel(0,bake.masks);
      gotMountainTrees({trees:bake.trees,horizons:bake.treeHorizons});
    });
  },()=>{
    gotHeightGrid(heightGrid);
    if(background)manager.itemEnd(horizonItem);
  });
  // The open sea's floor, past the distant terrain's edge (its 1.5 km square) out to where the sea ends (river.ts, 16 km), a metre
  // below the island's shelf (coastal-geography.ts levels it 46 m under the sea). Without it the water there had nothing under
  // it and let the sky through: a pale, ragged strip at the horizon, and the shelf's edge a dark band before it.
  const seaFloorGeometry=new THREE.RingGeometry(WORLD_EXTENT*.98,16000,96,1);seaFloorGeometry.rotateX(-Math.PI/2);
  const seaFloorMaterial=new THREE.MeshStandardMaterial({color:0x4a463c,roughness:1});
  const seaFloor=new THREE.Mesh(seaFloorGeometry,seaFloorMaterial);seaFloor.name='Open sea floor';seaFloor.position.y=SEA_LEVEL-47.2;
  seaFloor.layers.set(2);seaFloor.matrixAutoUpdate=false;seaFloor.updateMatrix();scene.add(seaFloor);freeze(seaFloor);
  // The road across the bridge is the road: a strip over the deck drawn with this same ground material, so its asphalt,
  // aggregate, cracks, patches, paint and worn edges are the very ones of the approaches (they are worked out from the world
  // position), and nothing marks where the bridge begins. The deck model under it carries the road only from afar. It stands
  // 1.5 cm over the deck and runs 0.4 m onto each approach, over the joint; the ground's riverbed gravel only reaches 1.35 m above
  // the water, and the road shader's cut-out under the deck only below the deck's level, so neither touches it.
  if(WORLD_V2){
    const L=BRIDGE_HALF_SPAN+.4,W=BRIDGE_RAIL-.1,nx=96,nz=18,c=Math.cos(ROAD_CROSSING.yaw),sn=Math.sin(ROAD_CROSSING.yaw);
    const count=(nx+1)*(nz+1),pos=new Float32Array(count*3),uv=new Float32Array(count*2),index:number[]=[];
    for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){
      const lx=-L+2*L*i/nx,lz=-W+2*W*j/nz,k=j*(nx+1)+i;
      // The deck's local +x turns to (cos yaw, -sin yaw) in the world, as the bridge's own placement does.
      const x=ROAD_CROSSING.x+lx*c+lz*sn,z=ROAD_CROSSING.z-lx*sn+lz*c;
      pos[k*3]=x;pos[k*3+1]=ROAD_CROSSING.level+.015;pos[k*3+2]=z;uv[k*2]=x/480;uv[k*2+1]=-z/480;
      if(i<nx&&j<nz){const a=k,b=k+1,d=k+nx+1,e=d+1;index.push(a,d,b,b,d,e);}
    }
    const deck=new THREE.BufferGeometry();
    deck.setAttribute('position',new THREE.BufferAttribute(pos,3));deck.setAttribute('uv',new THREE.BufferAttribute(uv,2));
    deck.setAttribute('normal',new THREE.BufferAttribute(new Float32Array(count*3).map((_,i)=>i%3===1?1:0),3));
    deck.setAttribute('treeGround',new THREE.BufferAttribute(new Float32Array(count),1));
    deck.setAttribute('floorCover',new THREE.BufferAttribute(new Float32Array(count*4),4));
    deck.setAttribute('biome',new THREE.BufferAttribute(new Float32Array(count*4),4));
    deck.setAttribute('horizonY',new THREE.BufferAttribute(new Float32Array(count).fill(ROAD_CROSSING.level+.015),1));
    deck.setIndex(index);deck.computeBoundingSphere();
    const roadOnDeck=new THREE.Mesh(deck,material);roadOnDeck.name='Road over the bridge deck';roadOnDeck.receiveShadow=true;
    if(perfOn('terrainLast'))roadOnDeck.renderOrder=1;
    scene.add(roadOnDeck);freeze(roadOnDeck);
  }
  let worker:Worker|undefined;
  const requested=new Set<string>(),prepared:PreparedTerrainTile[]=[];
  let pendingChunks=0,pendingNear=0,lastCoverageUpdate=performance.now();
  const tileKey=({x,z}:TerrainTile)=>`${x},${z}`;
  function addTile(tile:TerrainTile,geometry:THREE.BufferGeometry){
    // Its heights stay cached for as long as the tile is built (game/sim/world/world.ts): the forest and props round the player read them.
    cacheTerrainBlock(tile.x,tile.z);
    const mesh=new THREE.Mesh(geometry,material);
    mesh.receiveShadow=true;mesh.name='Streamed forest terrain';mesh.visible=false;
    // The ground is drawn after the forest (render order 1): grass, trunks and rocks cover much of it, and drawn first their
    // depth rejects the ground's pixels behind them before its parallax shader runs. Every forest material can discard (its
    // distance dissolve), so the GPU cannot hide them for free the other way round. Measured at 1920x1080: -1.2 ms at the
    // canopy station, -0.45 ms at spawn (interleaved A/B, work/perf/ov.js).
    if(perfOn('terrainLast'))mesh.renderOrder=1;
    let features=groundTileFeatures(tile.x,tile.z);
    if(features===GROUND_ROAD&&geometry.index?.array instanceof Uint16Array){
      const indices=geometry.index.array,plain=separateRoad(indices,tile.x,tile.z);
      if(plain===indices.length)features=0;
      else if(plain>0){
        geometry.addGroup(0,plain,0);
        geometry.addGroup(plain,indices.length-plain,1);
      }
    }
    scene.add(mesh);freeze(mesh);terrainChunks.set(tileKey(tile),{tile,mesh,keep:features});
  }
  function stopWorker(){
    worker?.terminate();worker=undefined;requested.clear();prepared.length=0;
  }
  function updateChunks(player:THREE.Vector3,initial=false) {
    nearCenter.set(player.x,player.z);
    // Keep a short queue on the existing worker. The first batches can finish while the main
    // thread is still placing props. Attach just one result per frame to bound geometry work.
    const data=prepared.shift();
    if(data){
      const {tile}=data;
      if(tileDistanceSquared(tile.x,tile.z,player.x,player.z)<RETAIN_RADIUS**2){
        cacheTerrainBlock(tile.x,tile.z,data.heights);
        layout.cacheCell(tile.x,tile.z,data.layout);
        addTile(tile,unpackTerrainTile(data));
      }
      requested.delete(tileKey(tile));
    }
    const ahead=perfOn('queueTerrain'),depth=ahead?(initial?12:3):1;
    const batch:{x:number;z:number;distance:number}[]|undefined=initial&&worker&&ahead?[]:undefined;
    let coverage2=DETAIL_RADIUS**2,next:TerrainTile|undefined,nextDistance2=Infinity;
    pendingChunks=0;pendingNear=0;
    const minX=Math.floor((player.x-PREFETCH_RADIUS)/TERRAIN_CHUNK),maxX=Math.floor((player.x+PREFETCH_RADIUS)/TERRAIN_CHUNK);
    const minZ=Math.floor((player.z-PREFETCH_RADIUS)/TERRAIN_CHUNK),maxZ=Math.floor((player.z+PREFETCH_RADIUS)/TERRAIN_CHUNK);
    for(let z=minZ;z<=maxZ;z++)for(let x=minX;x<=maxX;x++){
      const distance2=tileDistanceSquared(x,z,player.x,player.z);
      if(distance2>=PREFETCH_RADIUS**2||terrainChunks.has(`${x},${z}`))continue;
      const inWorld=x>=-WORLD_EXTENT/TERRAIN_CHUNK&&x<WORLD_EXTENT/TERRAIN_CHUNK&&z>=-WORLD_EXTENT/TERRAIN_CHUNK&&z<WORLD_EXTENT/TERRAIN_CHUNK;
      // The first ring round the spawn was built here, on the page's thread: 38 tiles, 2.6 s (measured in Node), most of it the
      // trees' ground masks, all of it a frozen page at start-up. The worker builds them like every other tile, nearest first, while
      // the loading veil waits for them (pendingNear); only a browser that blocks workers still builds them here.
      if(initial&&!worker&&inWorld&&distance2<DETAIL_RADIUS**2){
        const tile={x,z};addTile(tile,buildTerrainTile(tile,layout));continue;
      }
      if(inWorld&&distance2<DETAIL_RADIUS**2)pendingNear++;
      // A single missing tile limits where the coarse surface can be clipped.
      coverage2=Math.min(coverage2,distance2);
      if(!inWorld)continue;
      pendingChunks++;
      if(requested.has(`${x},${z}`))continue;
      batch?.push({x,z,distance:distance2});
      if(distance2<nextDistance2){nextDistance2=distance2;next={x,z};}
    }
    if(batch&&worker){
      batch.sort((a,b)=>a.distance-b.distance);
      for(const {x,z} of batch.slice(0,depth)){requested.add(`${x},${z}`);worker.postMessage({x,z});}
    }else if(!initial&&requested.size<depth&&next){
      if(worker){
        requested.add(tileKey(next));worker.postMessage(next);
      }else{
        // The same geometry is available in browsers that block workers.
        addTile(next,buildTerrainTile(next,layout));
      }
    }
    const now=performance.now(),coverage=Math.sqrt(coverage2);
    // Normal movement stays inside the prefetched window. After a jump to an
    // uncached area, reveal the complete detail outward over the coarse ground.
    nearCoverage.value=initial?coverage:Math.min(coverage,nearCoverage.value+Math.min(now-lastCoverageUpdate,50)*.16);
    lastCoverageUpdate=now;
    // Inside this radius the hand-over to the distant ground is exactly zero (the shader's own smoothstep), so a tile whose farthest
    // corner is inside it (a metre to spare) draws the same without that code; the others keep it (GROUND_FAR).
    const handOver=Math.max(nearCoverage.value*.65,nearCoverage.value-TRANSITION_WIDTH),variants=WORLD_V2&&perfOn('groundVariants');
    if(variants&&!variantsWarmed&&perfOn('streamWarmup'))warmGroundVariants();
    for(const [key,{tile,mesh,keep}] of terrainChunks){
      const distance2=tileDistanceSquared(tile.x,tile.z,player.x,player.z);
      mesh.visible=distance2<nearCoverage.value**2;
      const farX=Math.max(Math.abs(player.x-tile.x*TERRAIN_CHUNK),Math.abs(player.x-(tile.x+1)*TERRAIN_CHUNK)),farZ=Math.max(Math.abs(player.z-tile.z*TERRAIN_CHUNK),Math.abs(player.z-(tile.z+1)*TERRAIN_CHUNK));
      const features=variants&&keep!==GROUND_ALL?keep|(Math.hypot(farX,farZ)+1>=handOver?GROUND_FAR:0):FULL_GROUND;
      if(features===GROUND_ROAD&&mesh.geometry.groups.length&&perfOn('roadBands')){
        mesh.material=bandMaterials??=[groundVariant(0),groundVariant(GROUND_ROAD)];
      }else mesh.material=features===FULL_GROUND?material:groundVariant(features);
      // three.js draws opaque things of one render order grouped by material, then front to back. With one ground material that was
      // front to back; with the variants it became by program, and on a mountainside (ground behind ground) the far tiles' pixels
      // were shaded and then covered, and the variants (made later than the far forest's material) came after the far forest's
      // impostors at the same order, which then drew every tree the hillside hides: 1.4 ms slower at the overlook. The order is now
      // the tile's own distance, nearest first, after the streamed forest (0) and before the far forest (1).
      if(perfOn('terrainLast'))mesh.renderOrder=variants?.5+Math.sqrt(distance2)*1e-4:1;
      if(distance2>RETAIN_RADIUS**2){scene.remove(mesh);mesh.geometry.dispose();terrainChunks.delete(key);releaseTerrainBlock(tile.x,tile.z);}
    }
  }
  try{
    worker = startWorldWorker('terrain');
    worker.onmessage=(event:MessageEvent<PreparedTerrainTile>)=>{prepared.push(event.data);};
    worker.onerror=stopWorker;
    worker.onmessageerror=stopWorker;
  }catch{
    // Keep streaming from the deterministic builder if the browser blocks it.
  }
  updateChunks(spawn,true);
  // The seats round trunks, boulders and logs, and the ground map that lets those objects take the ground's cover at their foot
  // (ground-blend.ts; the forest finds it on the scene).
  const builtGeometry=(tx:number,tz:number)=>terrainChunks.get(`${tx},${tz}`)?.mesh.geometry;
  const seatTiles=new WeakMap<THREE.BufferGeometry,{geometry:THREE.BufferGeometry;material:THREE.Material;roots:THREE.Material}>();
  const seatSource=()=>scene.userData.seatSource as SeatSource|undefined,seatCell=(cx:number,cz:number)=>layout.cell(cx,cz),seatTile=(tx:number,tz:number)=>{
    const chunk=terrainChunks.get(`${tx},${tz}`);if(!chunk)return undefined;
    let held=seatTiles.get(chunk.mesh.geometry);
    if(!held){const keep=WORLD_V2&&perfOn('groundVariants')&&chunk.keep!==GROUND_ALL?chunk.keep:FULL_GROUND;seatTiles.set(chunk.mesh.geometry,held={geometry:chunk.mesh.geometry,material:seatMaterial(keep),roots:seatMaterial(keep,2)});}
    return held;
  };
  const seats=createGroundSeats({scene,cell:seatCell,source:seatSource,tile:seatTile}),roots=createTreeRoots({scene,cell:seatCell,source:seatSource,tile:seatTile});
  const groundMap=createGroundMap(groundLayers);scene.userData.groundBlend=groundMap;
  const river=createRiver(scene,riverX,heightAt);
  const boulderGeo=createRockGeometry(49),boulderMat=createRockMaterial(true);
  const riverStones=new THREE.InstancedMesh(boulderGeo,boulderMat,420);
  riverStones.name='Stream gravel and waterworn stones';
  const stoneDummy=new THREE.Object3D();
  const riverRockMatrices=new WeakMap<LayoutScatter,{matrix:THREE.Matrix4;collider:SolidCollider}>();
  let collisionVersion=0;
  const activeColliders:SolidCollider[]=[];
  const lastRockPosition=new THREE.Vector3(999,0,999);
  function riverStone(item:LayoutScatter){
    const cached=riverRockMatrices.get(item);if(cached)return cached;
    const {x,z,size,yaw,variant}=item;
    stoneDummy.rotation.set((variant-.5)*.6,yaw,(hash(x,z)-.5)*.5);stoneDummy.scale.set(size*(.7+hash(x+9,z)*.6),size*.65,size);
    const p=boulderGeo.attributes.position,v=new THREE.Vector3(),samples:{x:number;y:number;z:number}[]=[];let minY=Infinity,maxY=-Infinity,radius=0;
    for(let i=0;i<p.count;i++){v.fromBufferAttribute(p,i).multiply(stoneDummy.scale).applyQuaternion(stoneDummy.quaternion);minY=Math.min(minY,v.y);maxY=Math.max(maxY,v.y);radius=Math.max(radius,Math.hypot(v.x,v.z));if(p.getY(i)<-.3)samples.push({x:v.x,y:v.y,z:v.z});}
    const y=groundedOrigin(samples,x,z,heightAt,.016);stoneDummy.position.set(x,y,z);stoneDummy.updateMatrix();
    const result={matrix:stoneDummy.matrix.clone(),collider:{kind:'capsule' as const,ax:x,az:z,bx:x,bz:z,radius,minY:y+minY,maxY:y+maxY,tag:'river stone',surfaceHeight:createMeshSurface(boulderGeo,stoneDummy.matrix)}};riverRockMatrices.set(item,result);return result;
  }
  riverStones.receiveShadow=true;riverStones.castShadow=true;scene.add(riverStones);freeze(riverStones);
  // Old chipped stone verge markers. Their painted cap is worn into the
  // aggregate, rather than a second perfectly rectangular black mesh.
  const markerMat=createRockMaterial();
  markerMat.color.set(0xb9b5a4);
  const markerGeometries:THREE.BufferGeometry[]=[];
  for(let i=0;i<13;i++){
    const {x,z}=roadMarkerSpot(i);if(Math.abs(x-riverX(z))<9)continue;
    const geo=new THREE.CylinderGeometry(.105,.14,.69,18,12,false);
    const p=geo.attributes.position;
    const colors=new Float32Array(p.count*3);
    for(let k=0;k<p.count;k++){
      const px=p.getX(k),py=p.getY(k),pz=p.getZ(k);
      const wear=noise(px*31+2,py*37+pz*9);
      p.setXYZ(k,px*(.93+wear*.15),py+(py>.30?(wear-.5)*.065:0),pz*(.94+wear*.1));
      const band=py>.13&&py<.24;
      const shade=band&&wear>.29 ? .20+wear*.16 : .62+wear*.32;
      colors[k*3]=shade;colors[k*3+1]=shade*.99;colors[k*3+2]=shade*.91;
    }
    geo.setAttribute('color',new THREE.BufferAttribute(colors,3));geo.computeVertexNormals();
    const post=new THREE.Mesh(geo,markerMat);markerMat.vertexColors=true;
    post.position.set(x,heightAt(x,z)+.24,z);post.rotation.z=(hash(i,7)-.5)*.5;post.rotation.y=hash(i,6)*6.3;
    post.castShadow=true;post.receiveShadow=true;scene.add(post);freeze(post);markerGeometries.push(geo);
    distantProps.push({object:post,x,z,radius:.5});
    solidColliders.push({kind:'capsule',ax:x,az:z,bx:x,bz:z,radius:.16,minY:post.position.y-.36,maxY:post.position.y+.39,tag:'road marker'});
  }
  // A rotting footbridge beside the stream: something has dragged one plank away.
  // Both landings reach beyond the widest bank blend (8.5m), so the first
  // visible board is a small step from dry ground, not a ledge over the slope.
  const bridgeZ=-35, bridgeX=riverX(bridgeZ),bridgeHalf=12;
  const plankCount=76,plankSpacing=bridgeHalf*2/plankCount,plankWidth=plankSpacing-.015,plankDepth=.095,missingPlank=46;
  const bridgeGroup=new THREE.Group();bridgeGroup.name='Footbridge';scene.add(bridgeGroup);
  distantProps.push({object:bridgeGroup,x:bridgeX,z:bridgeZ,radius:bridgeHalf});
  const wood=createWeatheredWoodMaterial();
  const leftDeck=heightAt(bridgeX-bridgeHalf,bridgeZ)+.075,rightDeck=heightAt(bridgeX+bridgeHalf,bridgeZ)+.075;
  const crown=Math.max(waterHeightAt(bridgeZ)+4.3,(leftDeck+rightDeck)*.5+.4);
  const bridgeY=(x:number)=>{
    const t=THREE.MathUtils.clamp((x-bridgeX+bridgeHalf)/(bridgeHalf*2),0,1);
    return THREE.MathUtils.lerp(leftDeck,rightDeck,t)+Math.sin(t*Math.PI)*(crown-(leftDeck+rightDeck)*.5);
  };
  const plankX=(i:number)=>bridgeX-bridgeHalf+(i+.5)*plankSpacing;
  const plankY=(i:number)=>bridgeY(plankX(i))+Math.sin(i*.67)*.008;
  const bridgeGeometries:THREE.BufferGeometry[]=[];
  function timber(a:THREE.Vector3,b:THREE.Vector3,width:number,depth:number,tag='bridge timber'){
    const g=new RoundedBoxGeometry(width,a.distanceTo(b),depth,2,Math.min(width,depth)*.10);
    const uv=g.attributes.uv,p=g.attributes.position,n=g.attributes.normal;
    const grainU=hash(a.x*7.1,a.z)*13.7,grainV=hash(b.x,b.z*3.3)*19.3;
    for(let i=0;i<p.count;i++){
      if(Math.abs(n.getY(i))>.7)uv.setXY(i,p.getX(i)*2,p.getZ(i)*2);
      else if(Math.abs(n.getX(i))>Math.abs(n.getZ(i)))uv.setXY(i,p.getZ(i)*2,p.getY(i)*2);
      else uv.setXY(i,p.getX(i)*2,p.getY(i)*2);
      uv.setXY(i,uv.getX(i)+grainU,uv.getY(i)+grainV);
    }
    const mesh=new THREE.Mesh(g,wood);mesh.position.copy(a).add(b).multiplyScalar(.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),b.clone().sub(a).normalize());mesh.castShadow=true;mesh.receiveShadow=true;bridgeGroup.add(mesh);bridgeGeometries.push(g);
    mesh.updateMatrixWorld(true);
    const bounds=new THREE.Box3().setFromObject(mesh);
    solidColliders.push({kind:'capsule',ax:a.x,az:a.z,bx:b.x,bz:b.z,radius:Math.max(width,depth)*.5,minY:bounds.min.y,maxY:bounds.max.y,tag,surfaceHeight:createMeshSurface(g,mesh.matrixWorld)});
  }
  for(let i=0;i<plankCount;i++) {
    if(i===missingPlank)continue;
    const x=plankX(i),y=plankY(i);
    timber(new THREE.Vector3(x,y,bridgeZ-.80),new THREE.Vector3(x+(hash(i,7)-.5)*.025,y+.005,bridgeZ+.80),plankWidth,plankDepth,'bridge deck');
  }
  for(const dz of [-.59,.59]){
    // Segmented stringers follow the raised deck rather than cutting straight
    // through the passage below it. Posts sit outside the stream's clear span.
    for(let i=0;i<12;i++){
      const ax=bridgeX-bridgeHalf+i*2,bx=ax+2;
      timber(new THREE.Vector3(ax,bridgeY(ax)-.14,bridgeZ+dz),new THREE.Vector3(bx,bridgeY(bx)-.14,bridgeZ+dz),.16,.18);
    }
    for(const dx of [-5.1,5.1]){
      const x=bridgeX+dx,z=bridgeZ+dz;
      const foot=heightAt(x,z)-.18;
      timber(new THREE.Vector3(x,foot,z),new THREE.Vector3(x+.025,bridgeY(x)-.08,z),.23,.23,'bridge support');
      const braceX=x+Math.sign(dx)*1.45;
      timber(new THREE.Vector3(x,foot+.5,z),new THREE.Vector3(braceX,bridgeY(braceX)-.19,z),.16,.16,'bridge support');
    }
  }
  // Every weathered board retains its own UVs and exact collision surface, but
  // static timber shares one draw call (also in the shadow/reflection passes).
  const transformedTimbers=bridgeGroup.children.map(object=>{
    const mesh=object as THREE.Mesh;return mesh.geometry.clone().applyMatrix4(mesh.matrix);
  });
  const combinedTimbers=mergeGeometries(transformedTimbers,false)!;
  for(const geometry of transformedTimbers)geometry.dispose();
  bridgeGeometries.push(combinedTimbers);bridgeGroup.clear();
  const combinedBridge=new THREE.Mesh(combinedTimbers,wood);combinedBridge.castShadow=true;combinedBridge.receiveShadow=true;bridgeGroup.add(combinedBridge);freeze(bridgeGroup);
  return {
    /** The range's forest (mountain-bake.ts): x, y, z, height in metres per tree, and eight horizon bytes each. */
    mountainTrees,
    /** The near ground's per-vertex data for the distant ground (far-forest-bake.ts), once baked. */
    setFarGround(a:Uint8Array,b:Uint8Array){
      const attrs=horizonGeometry?.attributes;
      if(attrs)packHorizonSurface(b,attrs.normal.array,attrs.horizonA.array,attrs.horizonB.array);
      // A and, behind it, the floor (far-forest-bake.ts).
      const panel=MACRO_N*MACRO_N*4;
      setPanel(1,a.subarray(0,panel));setPanel(2,b);if(a.length>panel)setPanel(3,a.subarray(panel));
    },
    /** The distant terrain's height grid (n x n, `step` apart from (x0, x0)). */
    get heightGrid(){return heightGrid;},
    heightGridReady,
    water:river,
    get solidColliders(){return activeColliders;},
    get collisionVersion(){return collisionVersion;},
    get streamingStats(){return {nearChunks:terrainChunks.size,pendingChunks:pendingChunks+seats.pending+roots.pending,pendingNear,seats:seats.stats,roots:roots.stats,detailRadius:nearCoverage.value,worker:!!worker,heightVertexSpacing:TERRAIN_STEP};},
    update(time:number,player:THREE.Vector3,darkness:number) {
      setGroundDetail((scene.userData.graphicsGround as number|undefined)??2);
      river.update(time,player,darkness);
      const changed=lastRockPosition.distanceToSquared(player)>9;
      if(changed){
        activeColliders.length=0;activeColliders.push(...solidColliders);
        let count=0;const cx=Math.floor(player.x/32),cz=Math.floor(player.z/32);
        if(Math.abs(player.x-riverX(player.z))<70)for(let dx=-2;dx<=2;dx++)for(let dz=-2;dz<=2;dz++)for(const item of layout.cell(cx+dx,cz+dz).river){
          if((item.x-player.x)**2+(item.z-player.z)**2<43**2&&count<420){const stone=riverStone(item);riverStones.setMatrixAt(count++,stone.matrix);activeColliders.push(stone.collider);}
        }
        collisionVersion++;
        riverStones.count=count;riverStones.instanceMatrix.needsUpdate=true;riverStones.computeBoundingSphere();lastRockPosition.copy(player);
      }
      let propsChanged=false;
      for(const prop of distantProps){
        // Drawn out to where each is about a pixel across (330 m a metre of its radius, as the world's props: pois.ts PIXEL_RANGE);
        // the haze no longer hides 110 m, where the footbridge used to vanish. Hysteresis keeps shadows from toggling on the edge.
        const range=Math.min(1200,prop.radius*330)*(prop.object.visible?1.08:1)+prop.radius;
        const visible=(prop.x-player.x)**2+(prop.z-player.z)**2<range*range;
        if(prop.object.visible!==visible){prop.object.visible=visible;propsChanged=true;}
      }
      updateChunks(player);
      seats.update(player);roots.update(player);groundMap.update(player,builtGeometry);
      return changed||propsChanged;
    },
    bridgeHeight(x:number,z:number) {
      if(Math.abs(z-bridgeZ)>.8||Math.abs(x-bridgeX)>bridgeHalf+.18)return -Infinity;
      const nearest=Math.floor((x-bridgeX+bridgeHalf)/plankSpacing);
      let support=-Infinity;
      for(let i=Math.max(0,nearest-1);i<=Math.min(plankCount-1,nearest+1);i++){
        if(i===missingPlank)continue;
        // The player's foot can straddle the missing board by touching an
        // adjacent real board; the gap itself has no floor or hidden ramp.
        if(Math.abs(x-plankX(i))<=plankWidth*.5+.18)support=Math.max(support,plankY(i)+.005+plankDepth*.5);
      }
      return support;
    },
    dispose() {
      seats.dispose();roots.dispose();groundMap.dispose();for(const seat of seatMaterials.values())seat.dispose();
      stopWorker();disposedMacro=true;heightGrid=undefined;cancelHorizon();
      if(caster)farShadow?.casters.remove(caster);
      if(hollow){scene.remove(hollow);hollow.geometry.dispose();hollow.material.dispose();}
      for(const variant of groundVariants.values())variant.dispose();for(const {tile,mesh} of terrainChunks.values()){scene.remove(mesh);mesh.geometry.dispose();releaseTerrainBlock(tile.x,tile.z);}terrainChunks.clear();scene.remove(horizon);for(const section of sections)if(section!==horizonGeometry)section.dispose();horizonGeometry?.dispose();horizonMaterial.dispose();horizonCasterMaterial.dispose();scene.remove(seaFloor);seaFloorGeometry.dispose();seaFloorMaterial.dispose();for(const t of textures)t.dispose();for(const g of bridgeGeometries)g.dispose();material.dispose();river.dispose();boulderGeo.dispose();boulderMat.dispose();markerMat.dispose();for(const g of markerGeometries)g.dispose();wood.dispose();
    }
  };
}
