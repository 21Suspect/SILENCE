import * as THREE from 'three';
import { loadTextureArray } from './texture-array';

/**
 * CC0 scans from Poly Haven, packed with height in the colour texture's alpha and OpenGL normal XY and roughness in RGB
 * (public/textures/mountain/attribution.json, tools/assets/mountain). The island's summits are below the summer snow line.
 *   alpine   aerial_rocks_04        grass, gravel and outcrops
 *   crag     mountainside           fractured bedrock, scanned at 7.2 m, mean linear luminance .099
 *   blocks   namaqualand_cliff_02   jointed granite, scanned at 6.5 m, mean linear luminance .127
 */
export const MOUNTAIN_LAYERS = ['alpine', 'crag', 'blocks'] as const;

type Layers = { color: THREE.DataArrayTexture; surface: THREE.DataArrayTexture; ready: Promise<unknown> };
const loaded = new WeakMap<THREE.WebGLRenderer, Layers>();
/** The two arrays, loaded once per renderer for every material that uses them. Without one (tests, tools), 1-pixel stand-ins. */
export function mountainLayers(renderer?: THREE.WebGLRenderer): Layers {
  if (!renderer) {
    const blank = (srgb: boolean) => { const t = new THREE.DataArrayTexture(new Uint8Array(4 * MOUNTAIN_LAYERS.length).fill(128), 1, 1, MOUNTAIN_LAYERS.length); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
    return { color: blank(true), surface: blank(false), ready: Promise.resolve() };
  }
  let shared = loaded.get(renderer);
  if (!shared) {
    const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const url = (kind: string, ext: string) => MOUNTAIN_LAYERS.map(n => `/textures/mountain/${n}-${kind}.${ext}`);
    const color = loadTextureArray(renderer, url('color', 'webp'), { size: 2048, srgb: true, anisotropy });
    const surface = loadTextureArray(renderer, url('surface', 'jpg'), { size: 1024, anisotropy });
    shared = { color: color.texture as THREE.DataArrayTexture, surface: surface.texture as THREE.DataArrayTexture, ready: Promise.all([color.ready, surface.ready]) };
    loaded.set(renderer, shared);
  }
  return shared;
}

/**
 * One surface on both sides of the detail boundary. The 4 m terrain carries the shape of the buttresses and ravines.
 * The scans add bedding, fissures and loose stone, evaluated only down to scales that still occupy several pixels.
 */
export const mountainGLSL = `
  uniform sampler2DArray uMountainColor,uMountainSurface;
  struct Mountain{vec3 albedo;vec3 normal;float roughness;float forest;};
  float mtnHash(vec2 q){
    vec3 p=fract(q.xyx*vec3(.1031,.1030,.0973));
    p+=dot(p,p.yzx+33.33);
    return fract((p.x+p.y)*p.z);
  }
  float mtnNoise(vec2 p){
    vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
    return mix(mix(mtnHash(i),mtnHash(i+vec2(1.,0.)),f.x),mix(mtnHash(i+vec2(0.,1.)),mtnHash(i+vec2(1.,1.)),f.x),f.y);
  }
  // Two overlapping crops of the scan, with the same offsets in both maps. Explicit gradients of the original projection
  // keep the mip level stable through crop changes, projection blends and branches that skip a layer.
  struct MtnScan{vec4 color;vec3 surface;};
  MtnScan mtnScan(vec2 uv,vec2 dx,vec2 dy,float id,float seed){
    float cell=mtnNoise(uv*.57+seed)*4.,t=smoothstep(.22,.78,fract(cell));
    vec2 delta=vec2(.75487767,.56984029);
    vec3 a=vec3(uv+fract(delta*floor(cell)),id),b=vec3(uv+fract(delta*(floor(cell)+1.)),id);
    MtnScan s;
    s.color=mix(textureGrad(uMountainColor,a,dx,dy),textureGrad(uMountainColor,b,dx,dy),t);
    s.surface=mix(textureGrad(uMountainSurface,a,dx,dy),textureGrad(uMountainSurface,b,dx,dy),t).rgb;
    return s;
  }
  // Compress the darkest and lightest parts of each scan before combining scales. Multiplying their full contrasts
  // together buried the large planes and could turn an entire sunlit wall almost black.
  float mtnTone(vec4 c,float mean){
    float y=dot(c.rgb,vec3(.2126,.7152,.0722));
    return (y-mean)/(y+mean)+.32*(c.a-.5);
  }
  // The map's first row is its top. Flip the V coordinate for upright faces but keep the scanned normal's green pointing up.
  vec4 mtnFace(vec2 p,vec2 dx,vec2 dy,float pixel,float joints){
    mat2 plane=mat2(.978,-.208,-.208,-.978);
    vec2 uv=plane*p,gx=plane*dx,gy=plane*dy;
    MtnScan wall=mtnScan(uv/46.,gx/46.,gy/46.,1.,3.1);
    float tone=.53*mtnTone(wall.color,.099),rough=wall.surface.z;
    vec2 normal=(wall.surface.xy*2.-1.)*.39;
    float blocks=smoothstep(7.,23.,15./pixel);
    if(blocks>0.){
      MtnScan slab=mtnScan(uv/15.+vec2(5.,-2.),gx/15.,gy/15.,2.,8.5);
      float weight=blocks*mix(.48,1.,joints);
      tone+=.58*mtnTone(slab.color,.127)*weight;
      normal+=(slab.surface.xy*2.-1.)*.54*weight;
      rough=mix(rough,slab.surface.z,weight*.6);
    }
    float grain=smoothstep(11.,34.,5.6/pixel);
    if(grain>0.){
      MtnScan crack=mtnScan(uv/5.6-vec2(7.,6.),gx/5.6,gy/5.6,1.,1.2);
      tone+=.76*mtnTone(crack.color,.099)*grain;
      normal+=(crack.surface.xy*2.-1.)*.58*grain;
      rough=mix(rough,crack.surface.z,grain*.45);
    }
    float grit=smoothstep(22.,52.,1.45/pixel);
    if(grit>0.){
      MtnScan chips=mtnScan(uv/1.45,gx/1.45,gy/1.45,2.,5.);
      tone+=.54*mtnTone(chips.color,.127)*grit;
      normal+=(chips.surface.xy*2.-1.)*.36*grit;
    }
    // Return the perturbation in world horizontal/up coordinates.
    return vec4(tone,plane*vec2(normal.x,-normal.y),rough);
  }
  Mountain mountainLook(vec3 p,vec3 n,vec4 geo,vec3 dx,vec3 dy){
    Mountain m;
    float pixel=max(.001,min(max(length(dx),length(dy)),2.2*min(length(dx),length(dy))));
    float ridge=geo.r*2.-1.,flow=geo.g,debris=geo.b;
    vec2 q=p.xz;
    float weather=mtnNoise(q/57.+vec2(3.1,7.3)),chip=mtnNoise(q/12.-4.);
    float cliff=1.-smoothstep(.54,.74,n.y+(chip-.5)*.11-max(0.,ridge)*.07);
    float scree=smoothstep(.08,.52,debris+(chip-.5)*.15)*(1.-cliff);
    float forest=smoothstep(.035,.72,geo.a+(chip-.5)*.13)*(1.-cliff);
    float rock=smoothstep(.13,.41,1.-n.y+(chip-.5)*.11+ridge*.065);
    float face=rock*(1.-scree)*(1.-forest);
    // Favour the dominant upright projection and introduce the other continuously around corners.
    float wx=abs(n.x),wz=abs(n.z);
    wx=smoothstep(.26,.74,wx/max(wx+wz,1e-4));wz=1.-wx;
    vec4 x=vec4(0.),z=vec4(0.);
    if(face>.001){
      if(wx>0.)x=mtnFace(p.zy,dx.zy,dy.zy,pixel,cliff)*wx;
      if(wz>0.)z=mtnFace(p.xy,dx.xy,dy.xy,pixel,cliff)*wz;
    }
    // Long mineral seams dip through the rock. The runnels below a catchment remain dark and damp.
    float strike=p.x*.91+p.z*.41;
    float bed=mtnNoise(vec2(strike/66.,(p.y+strike*.23+weather*11.+chip*3.)/12.));
    float wet=smoothstep(.07,.55,flow)*(1.-smoothstep(.8,.96,n.y));
    vec3 stone=mix(vec3(.073,.073,.068),vec3(.129,.117,.099),smoothstep(.14,.86,bed*.68+weather*.32));
    stone*=clamp(1.+x.x+z.x,.53,1.52)*(1.+.29*ridge)*(1.-.37*wet);
    // Thin mats of lichen on the damp lips of the slabs break up the bare wall below the tree line.
    float ledge=n.y+.42*(x.z+z.z)+.14*(chip-.5)-.08*ridge;
    float cover=smoothstep(.49,.72,ledge)*(1.-smoothstep(52.,124.,p.y+ridge*21.));
    float moss=smoothstep(.23,.68,weather*.34+chip*.52+wet*.19-x.x-z.x);
    stone=mix(stone,vec3(.047,.054,.027)*(.68+.68*bed),.78*cover*moss);

    // From above, the scan's small outcrops break up the tree line. Angular fallen blocks collect below the steep faces.
    vec3 ground=stone;
    vec2 groundN=vec2(0.);
    if(face<.999){
      MtnScan turf=mtnScan(q/48.,dx.xz/48.,dy.xz/48.,0.,4.4);
      float high=smoothstep(68.,139.,p.y+ridge*18.+(chip-.5)*34.);
      float exposed=max(scree,smoothstep(.23,.82,weather*.45+high*.6+ridge*.2));
      float base=clamp(dot(turf.color.rgb,vec3(.2126,.7152,.0722))/.077,.42,1.65);
      vec3 grass=mix(vec3(.057,.061,.035),vec3(.097,.084,.049),weather);
      vec3 gravel=vec3(.126,.117,.102)*(.87+chip*.24);
      ground=mix(grass,gravel,exposed)*mix(1.,base,.68);
      groundN=(turf.surface.xy*2.-1.)*vec2(.52,-.52);
      float detail=max(exposed,.47*rock)*smoothstep(8.,21.,7.5/pixel);
      if(detail>.001){
        MtnScan chips=mtnScan(q/7.5,dx.xz/7.5,dy.xz/7.5,2.,5.);
        ground*=1.+mtnTone(chips.color,.127)*detail;
        groundN+=(chips.surface.xy*2.-1.)*vec2(.65,-.65)*detail;
      }
    }
    // Dark humus beneath the conifers, thinning to heath where the forest gives way to rock.
    vec3 floorColor=mix(vec3(.021,.031,.023),vec3(.046,.052,.025),weather)*(.84+.32*chip);
    m.albedo=mix(mix(ground,stone,rock*(1.-scree)),floorColor,forest);
    vec3 bump=vec3(z.y,x.z+z.z,x.y)*face+vec3(groundN.x,0.,groundN.y)*(1.-face)*(1.-forest);
    m.normal=normalize(n+bump-n*dot(n,bump));
    m.roughness=mix(.93,clamp((x.w+z.w)*.48+.46-wet*.14,.55,.98),face);
    m.forest=forest;
    return m;
  }
`;
