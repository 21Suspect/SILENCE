/**
 * Bark, stone and dead wood take the ground's own surface over their lowest hand's breadth or two (docs/forest.md section 3): moss
 * and needles climb out of the soil onto them, further on the north side, in the dark of furrows and between roots, so no object
 * meets the floor in a line.
 *
 * A material learns where the ground is from a small map of the terrain round the player (its heights and floor, copied from the
 * built tiles' own vertex data), so instanced things need nothing of their own. A trunk also works out how high its seat stands
 * (ground-seat.ts treeCollar, from the stem's radius and the slope), so the cover starts at the soil and not under it. The cover is
 * read from the ground's texture arrays in world space with the terrain's patches, so it is the same crop that lies at the foot,
 * carried up the side: litter a few centimetres, moss further where the spot grows it. Fades out by 25 m.
 */
import * as THREE from 'three';
import { TERRAIN_CHUNK, TERRAIN_SEGMENTS, TERRAIN_STEP } from '../../sim/world/world';
import { perfOn } from '../../core/perf-flags';
import { textureVariationGLSL } from './texture-variation';
import { latticeKey, useNoiseLattice } from './noise-lattice';
import { groundFloorGLSL } from './ground-floor';

/** Tiles a side held in the map, and its texels a side: one a terrain vertex. */
const TILES = 4, SIZE = TILES * TERRAIN_SEGMENTS;
export const BLEND_FADE_NEAR = 19, BLEND_FADE_FAR = 25;
const NOWHERE = -1e4;

export function createGroundMap(layers: { color: THREE.Texture; surface: THREE.Texture }) {
  const heights = new Float32Array(SIZE * SIZE).fill(NOWHERE), floors = new Uint8Array(SIZE * SIZE * 4);
  const height = new THREE.DataTexture(heights, SIZE, SIZE, THREE.RedFormat, THREE.FloatType);
  const floor = new THREE.DataTexture(floors, SIZE, SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  height.needsUpdate = floor.needsUpdate = true;
  const owner: (THREE.BufferGeometry | undefined)[] = new Array(TILES * TILES).fill(undefined);
  const uniforms = {
    uBlendHeight: { value: height }, uBlendFloor: { value: floor }, uBlendColor: { value: layers.color }, uBlendSurface: { value: layers.surface },
    uBlendOn: { get value() { return perfOn('groundBlend') ? 1 : 0; } },
    uBlendSeats: { get value() { return perfOn('groundSeats') ? 1 : 0; } },
  };
  const row = TERRAIN_SEGMENTS + 1;
  return {
    uniforms,
    heights, floors,
    /** Copies the tiles round the player that are not in the map yet; `geometryAt` gives a built tile's mesh data. */
    update(player: { x: number; z: number }, geometryAt: (tx: number, tz: number) => THREE.BufferGeometry | undefined) {
      const x0 = Math.floor((player.x + TERRAIN_CHUNK / 2) / TERRAIN_CHUNK) - TILES / 2, z0 = Math.floor((player.z + TERRAIN_CHUNK / 2) / TERRAIN_CHUNK) - TILES / 2;
      let changed = false;
      for (let tz = z0; tz < z0 + TILES; tz++) for (let tx = x0; tx < x0 + TILES; tx++) {
        const sx = (tx % TILES + TILES) % TILES, sz = (tz % TILES + TILES) % TILES, slot = sz * TILES + sx, geometry = geometryAt(tx, tz);
        if (owner[slot] === geometry) continue;
        owner[slot] = geometry; changed = true;
        const position = geometry?.attributes.position.array, cover = geometry?.attributes.floorCover?.array;
        for (let j = 0; j < TERRAIN_SEGMENTS; j++) for (let i = 0; i < TERRAIN_SEGMENTS; i++) {
          const to = (sz * TERRAIN_SEGMENTS + j) * SIZE + sx * TERRAIN_SEGMENTS + i, from = j * row + i;
          heights[to] = position ? position[from * 3 + 1] : NOWHERE;
          for (let c = 0; c < 4; c++) floors[to * 4 + c] = cover ? cover[from * 4 + c] * 255 : 0;
        }
      }
      if (changed) height.needsUpdate = floor.needsUpdate = true;
    },
    dispose() { height.dispose(); floor.dispose(); },
  };
}
export type GroundMap = ReturnType<typeof createGroundMap>;

const vertexHeader = `
  uniform highp sampler2D uBlendHeight;uniform sampler2D uBlendFloor;uniform float uBlendOn,uBlendSeats;
  /** x: the trunk models' typical radius at the foot (model units; 0 for what is no trunk), y: else the soil's rise round it (m). */
  uniform vec3 uBlendShape;
  /** A low thing's height in model units (0 unknown): its foot's cover stays under an eighth of it. */
  uniform float uBlendTall;
  varying vec3 vBlendAt;varying vec3 vBlend;varying vec4 vBlendFloor;
  #ifdef BLEND_ROOTS
    attribute float soilAbove;attribute vec3 stemJoin;
  #endif
  float blendHeight(vec2 texel){return texelFetch(uBlendHeight,ivec2(mod(texel,${SIZE}.)),0).r;}
`;
const vertexBody = `
  vBlend=vec3(9.,0.,0.);vBlendAt=vec3(0.);vBlendFloor=vec4(0.);
  {
    vec4 blendWorld=vec4(transformed,1.);
    #ifdef USE_INSTANCING
      blendWorld=instanceMatrix*blendWorld;
    #endif
    blendWorld=modelMatrix*blendWorld;
    float blendFar=distance(blendWorld.xz,cameraPosition.xz);
    if(uBlendOn>.5&&blendFar<${BLEND_FADE_FAR}.){
      vec2 t=blendWorld.xz/${TERRAIN_STEP.toFixed(10)},i=floor(t),f=t-i;
      float ground=mix(mix(blendHeight(i),blendHeight(i+vec2(1.,0.)),f.x),mix(blendHeight(i+vec2(0.,1.)),blendHeight(i+1.),f.x),f.y);
      float soil=uBlendShape.y,cap=0.;
      if(uBlendShape.x<=0.){
        // Stone, stump and log: measured from the ground itself, and never past a hand's breadth.
        float tall=uBlendTall;
        #ifdef USE_INSTANCING
          tall*=length(instanceMatrix[1].xyz);
        #endif
        cap=tall>0.?min(.12,.12*tall):.08;soil=0.;
      }
      #ifdef USE_INSTANCING
        if(uBlendShape.x>0.){
          // The seat's own height where it meets the bark (ground-seat.ts treeCollar and contactWave), and its fall beyond the
          // foot's flare; without the root ridges.
          vec3 stem=(modelMatrix*instanceMatrix[3]).xyz;
          float mean=uBlendShape.x*length(instanceMatrix[0].xyz);
          vec2 from=blendWorld.xz-stem.xz,c=floor(stem.xz/${TERRAIN_STEP.toFixed(10)}+.5);
          float r=length(from);
          vec2 rise=vec2(blendHeight(c+vec2(1.,0.))-blendHeight(c-vec2(1.,0.)),blendHeight(c+vec2(0.,1.))-blendHeight(c-vec2(0.,1.)))/${(2 * TERRAIN_STEP).toFixed(10)};
          float slope=min(.7,length(rise)),facing=dot(from/max(r,.001),rise/max(length(rise),.001));
          float side=facing>0.?1.+1.3*slope*facing:max(.22,1.+1.35*slope*facing);
          // (The fall starts just past the stem's own radius, as the seat's does: held up further out it painted a flare
          // far above the soil that lies there.)
          float u=clamp((r-mean*1.15)/clamp(.3+.8*mean,.55,1.15),0.,1.);
          float a=atan(from.y,from.x),s=fract(stem.x*.137+stem.z*.291)*6.2831853;
          soil=min(.32,clamp(.04+.17*mean,.07,.2)*side)*(1.+.2*sin(3.*a+s)+.12*sin(7.*a-2.*s))*pow(1.-u,2.2);
        }
      #endif
      vBlendAt=blendWorld.xyz;
      vBlend=vec3(min(blendWorld.y-ground-soil*uBlendSeats,9.),1.-smoothstep(${BLEND_FADE_NEAR}.,${BLEND_FADE_FAR}.,blendFar),cap);
      // A root knows how far it stands over its own bank (root-mesh.ts); it is a few centimetres high, so the cover is scaled to it.
      #ifdef BLEND_ROOTS
        // (Where it leaves the stem it is covered as the stem is.)
        vBlend.x=soilAbove*mix(uBlendShape.y,1.,stemJoin.z);vBlend.z=0.;
      #endif
      vBlendFloor=texelFetch(uBlendFloor,ivec2(mod(i,${SIZE}.)),0);
    }
  }
`;

const fragmentHeader = `
  #define GROUND_COVER
  uniform sampler2DArray uBlendColor,uBlendSurface;uniform vec3 uBlendShape;
  varying vec3 vBlendAt;varying vec3 vBlend;varying vec4 vBlendFloor;
  float gGroundLoose=0.;
  ${textureVariationGLSL}
  ${groundFloorGLSL}
  /** One layer of the ground at its world spot: the patch's leading crop, as terrain.ts lays the layers (groundLayerFrame). */
  void blendLayer(vec2 groundUv,float layer,vec3 frame,vec2 dx,vec2 dy,out vec4 colour,out vec3 surface){
    TexturePatch p=groundTexturePatch(groundUv*frame.z+frame.xy);
    vec2 uv=p.a,turn=p.ra;
    if(p.w.y>p.w.x&&p.w.y>=p.w.z){uv=p.b;turn=p.rb;}else if(p.w.z>p.w.x&&p.w.z>p.w.y){uv=p.c;turn=p.rc;}
    vec2 gx=patchRotate(dx*frame.z,turn),gy=patchRotate(dy*frame.z,turn);
    colour=textureGrad(uBlendColor,vec3(uv,layer),gx,gy);
    surface=textureGrad(uBlendSurface,vec3(uv,layer),gx,gy).xyz;
    surface.xy=patchRotate(surface.xy*2.-1.,vec2(turn.x,-turn.y));
  }
`;

/** Placed before the emissive chunk: colour, roughness and normal are set by then and the lights have not read them. */
const fragmentBody = `
  {
    // Derivatives outside the branch.
    vec3 bdx=dFdx(vBlendAt),bdy=dFdy(vBlendAt);
    if(vBlend.y>0.&&vBlend.x<.7){
      vec3 nW=inverseTransformDirection(normalize(normal),viewMatrix);
      vec3 sn=inverseTransformDirection(normalize(vNormal),viewMatrix);
      float above=vBlend.x,h=vBlendAt.y,spread=uBlendShape.z;
      float wide=surfaceNoise(vBlendAt.xz*2.6+h*1.9+41.),mid=surfaceNoise(vBlendAt.xz*7.3+h*6.1),fine=surfaceNoise(vBlendAt.xz*23.+h*19.);
      vec4 floorC=vBlendFloor;
      // Moss where the spot grows it and to the north; elsewhere only what falls and drifts, a few centimetres of it.
      float mossShare=smoothstep(.3,.7,floorC.z*.9+clamp(sn.z,0.,1.)*.45+(wide-.5)*.8+(mid-.5)*.3+max(sn.y-.5,0.)*.3);
      // How high each stands over the soil: ragged, and by the bark's own relief. Needles and crumbs fill the dark furrows long
      // before they cover the pale ridges, and lodge on whatever leans up.
      float furrow=clamp((.085-floorLuma(diffuseColor.rgb))*2.2,-.05,.09),ledge=max(nW.y-sn.y,0.)*.16;
      float more=(fine-.5)*.11+furrow+ledge+max(sn.y-.45,0.)*.18*(1.-smoothstep(.15,.4,above));
      float litterTop=(.05+.17*wide+(mid-.5)*.13)*spread,mossTop=(.06+.3*wide+.14*clamp(sn.z,0.,1.)+(mid-.5)*.26)*spread;
      // (Loose stuff rests only at the contact and on what leans up: steep bark above it keeps its own moss.)
      float rests=max(1.-smoothstep(0.,.05,above),smoothstep(.15,.6,sn.y));
      float litterOn=smoothstep(-.008,.022,litterTop-above+more)*(1.-mossShare),mossOn=smoothstep(-.01,.035,mossTop-above+more)*mossShare;
      if(uBlendShape.x>0.)litterOn*=rests;
      // At the soil line it is what lies on the soil there (ground-seat.ts: moss on the damp north side, needles or leaves banked on
      // the dry), whatever grows higher up: one stuff and one lie of the surface across the join, so there is no line to see.
      float atSoil=1.-smoothstep(.04,.17,above+(mid-.5)*.1+(fine-.5)*.08),dampSide=smoothstep(.05,.65,sn.z+(mid-.5)*.5);
      mossOn=max(mossOn*(1.-atSoil*(1.-dampSide)),atSoil*dampSide);
      litterOn=max(litterOn*(1.-atSoil*dampSide),atSoil*(1.-dampSide)*(uBlendShape.x>0.?rests:1.));
      // A low thing keeps all but its foot: no higher than the cap, along a ragged, broken edge.
      float keep=1.;
      if(vBlend.z>0.){
        float edge=vBlend.z*clamp(.65+(wide-.5)*.9+(mid-.5)*.8+(fine-.5)*.6,.2,1.);
        keep=1.-smoothstep(-.008,.012,above-edge);
        atSoil*=keep;litterOn*=keep;mossOn*=keep;
      }
      // Loose crumbs caught higher up than the bed itself, a finger's width each.
      float speck=surfaceNoise(vec2(vBlendAt.x+vBlendAt.z,h)*37.+3.)*.65+surfaceNoise(vec2(vBlendAt.x-vBlendAt.z,h)*83.)*.35;
      float crumb=smoothstep(.64,.72,speck)*(1.-smoothstep(litterTop,litterTop+.11*spread,above-furrow))*keep;
      litterOn=max(litterOn,crumb*(1.-mossShare*.6));
      float amount=min(litterOn+mossOn,1.)*vBlend.y;
      if(amount>.004){
        // The ground's own plane on what faces up, an upright one on a wall (a lean or a drape smears the scans round a root).
        vec3 an=abs(sn);float pick=(surfaceNoise(vBlendAt.xz*13.+h*11.)-.5)*.3;
        vec2 q=vBlendAt.xz,qx=bdx.xz,qy=bdy.xz;vec3 tu=vec3(1.,0.,0.),tv=vec3(0.,0.,-1.);
        if(an.y<=.6+pick){
          tv=vec3(0.,-1.,0.);
          if(an.x>an.z+pick){q=vBlendAt.zy;qx=bdx.zy;qy=bdy.zy;tu=vec3(0.,0.,1.);}
          else{q=vBlendAt.xy;qx=bdx.xy;qy=bdy.xy;}
        }
        vec2 groundUv=q*vec2(1.,-1.)+vec2(surfaceNoise(q*.18),surfaceNoise(q*.18+27.))*.38;
        vec2 gdx=qx*vec2(1.,-1.),gdy=qy*vec2(1.,-1.);
        vec4 cover4=vec4(0.);vec3 surf=vec3(0.);
        float share=mossOn/max(litterOn+mossOn,.001);
        if(share>.01){
          vec4 c;vec3 s;blendLayer(groundUv,3.,vec3(91.,37.,1./1.5),gdx,gdy,c,s);
          cover4+=vec4(mossTint(c.rgb,0.),c.a)*share;surf+=s*share;
        }
        if(share<.99){
          // Needles under conifers, leaves under broadleaf, else the floor's own humus. A trunk's foot always has one of the first two.
          // On stone and dead wood only a real needle bed beside it lays needles there; a thin fall of them read as fur.
          float kind=floorC.y>max(floorC.x,uBlendShape.x>0.?.45:.18)?1.:floorC.x>.45||uBlendShape.x>0.?2.:0.;
          vec3 frame=kind>1.5?vec3(13.,71.,1./1.67):kind>.5?vec3(57.,9.,1./3.):vec3(0.,0.,1./2.5);
          vec4 c;vec3 s;blendLayer(groundUv,kind,frame,gdx,gdy,c,s);
          // The needles at the foot are as old as the ground's beside them.
          // (Banked against a foot it lies heaped and dry: nothing darker than its neighbours at the contact.)
          vec3 rgb=kind<.5?floorTint(c.rgb,.8,floorC.w):kind>1.5?needleAge(c.rgb,floorNoise(vBlendAt.xz),clamp(floorRelief(vBlendAt.xz).mound,.35,.6)):c.rgb;
          cover4+=vec4(rgb,c.a)*(1.-share);surf+=s*(1.-share);
        }
        // Where the cover is thin its own hollows show the bark through, its tufts stand out.
        amount=max(clamp((amount-.5)*1.5+.5+(cover4.a-.55)*.9*(1.-abs(amount*2.-1.)),0.,.96),atSoil*vBlend.y*(uBlendShape.x>0.?max(rests,dampSide):1.))*step(.004,amount);
        gGroundLoose=amount;
        diffuseColor.rgb=mix(diffuseColor.rgb,cover4.rgb,amount);
        // Moss is dead matt; needles, leaves and humus catch a little light.
        roughnessFactor=mix(roughnessFactor,mix(mix(.8,.76,floorC.y),.98,share),amount);
        // Low down the surface leans over towards the ground's, and is lit like it.
        vec3 lie=normalize(mix(nW,vec3(0.,1.,0.),(vBlend.z>0.?.4:.65)*(1.-smoothstep(-.02,.13,above))));
        // (Moss takes its scan's relief harder: laid on a wall without it, the cushions read as a soft stain.)
        vec3 bumped=normalize(lie+(tu*surf.x+tv*surf.y)*(.85+.8*share));
        normal=normalize(mix(normal,mat3(viewMatrix)*bumped,amount*.85));
      }
    }
  }
`;

/** What stands in the ground: a trunk (its models' typical radius at the foot, in model units, whose seat the shader works out), or
 *  anything else (the soil's rise round it in metres, and how far up it the cover goes against a trunk's). */
export type BlendShape = { bole: number } | { rise: number; spread: number; tall?: number } | { roots: number; spread: number };
const LOW: BlendShape = { rise: .07, spread: .7 };

/** Gives a standard material the ground's cover over its foot. Call it after the material's other shader changes that replace
 *  map, roughness and normal chunks; it hooks chunks they leave alone. Without a map (tests, tools) nothing changes. */
export function blendIntoGround(material: THREE.Material, map: GroundMap | undefined, shape: BlendShape = LOW) {
  if (!map || !perfOn('groundBlend') || material.userData.groundBlend) return;
  material.userData.groundBlend = true;
  const roots = 'roots' in shape;
  const uBlendShape = { value: 'bole' in shape ? new THREE.Vector3(shape.bole, 0, 1) : new THREE.Vector3(0, roots ? shape.roots : shape.rise, shape.spread) };
  material.userData.blendShape = uBlendShape.value;
  const uBlendTall = { value: 'tall' in shape && shape.tall ? shape.tall : 0 };
  // Read now, as forest.ts fadeInstances does: the default key is the hook's own source, which the wrapper below would hide.
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    Object.assign(shader.uniforms, map.uniforms, { uBlendShape, uBlendTall });
    shader.vertexShader = ((roots ? '#define BLEND_ROOTS\n' : '') + vertexHeader + shader.vertexShader).replace('#include <project_vertex>', `${vertexBody}\n#include <project_vertex>`);
    shader.fragmentShader = (fragmentHeader + shader.fragmentShader).replace('#include <emissivemap_fragment>', `${fragmentBody}\n#include <emissivemap_fragment>`)
      // What lies on the thing is as dull at a grazing angle as the ground it came from (terrain.ts LOOSE_SHEEN).
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n  {float sheen=mix(1.,.12,gGroundLoose);material.specularColor*=sheen;material.specularF90*=sheen;}`);
    useNoiseLattice(shader);
  };
  material.customProgramCacheKey = () => `${key}-ground-blend-v12${roots ? '-roots' : ''}${latticeKey()}`;
}
