import * as THREE from 'three';
import { onContextLoss } from '../gpu/context-loss';
import { createCloudNoise, NOISE } from './cloud-noise';
import { CLOUDS, MAP, PHASE, SHADOW, cloudWeather, coverThreshold, crossfade, hasJumped, penumbraRadius, shadowFrame, shadowStrength, unitsDue, type Vec3 } from './cloud-map-math';

/**
 * The volumetric clouds. The sky is only ever seen from one small place, so nothing is marched per screen pixel: a map of the upper
 * sky (hemi-octahedral) is ray-marched a tile at a time, about 1.6 s a map, and the dome reads it. There are three: the one before,
 * the current one and the one being drawn; the dome blends the first into the second while the third is drawn, so nothing pops.
 * A map holds what does not depend on the light's colour: R the key light scattered towards the eye (for a key of 1), G the sky's
 * light (an ambient of 1), B the light from the ground below, A what comes through from behind. The colours go on when it is read,
 * so a changing light never lags. Each map remembers where, when and under which key it was drawn, and is read shifted by the
 * player's and the wind's movement since.
 *
 * With each map goes the ground's shadow map: the same cloud field, marched along the key light, in a plane across it, so a
 * shadow on the ground belongs to the cloud in that direction in the sky.
 */

const SKY_UNITS = MAP.tiles * MAP.tiles, SHADOW_UNITS = SHADOW.tiles * SHADOW.tiles;
/** A map's work in order: the shadow's tiles, its soft edge, the sky's tiles. */
export const UNITS = SHADOW_UNITS + 1 + SKY_UNITS;
/** Slices of noise a frame while the game loads, and after a lost context in play. */
const NOISE_LOADING = 16;

const number = (v: number) => { const s = v.toPrecision(9); return /[.e]/.test(s) ? s : s + '.'; };
const windLength = Math.hypot(CLOUDS.wind[0], CLOUDS.wind[1]);

/** Shared GLSL: the shells the layers lie on, and the map's own mapping (cloud-map-math.ts). */
const SHELL_GLSL = `
  const float PLANET=${number(CLOUDS.planet)};
  float cloudShell(float mu,float eye,float height){
    float b=(PLANET+eye)*mu,c=(height-eye)*(2.*PLANET+height+eye);return c/(b+sqrt(b*b+c));
  }
  vec2 hemiUv(vec3 d){vec2 p=d.xz/(abs(d.x)+abs(d.y)+abs(d.z));return vec2(p.x+p.y,p.x-p.y)*.5+.5;}
`;

/** The cloud field. One density for the sky's march and the shadow's. */
const FIELD_GLSL = `
  precision highp float;precision highp sampler3D;
  uniform sampler3D uBase,uDetail;uniform sampler2D uWeather;
  uniform vec3 uEye,uKey;uniform vec2 uBlow;
  uniform vec4 uLayer;uniform vec3 uLook;
  ${SHELL_GLSL}
  const vec2 WIND=vec2(${number(CLOUDS.wind[0] / windLength)},${number(CLOUDS.wind[1] / windLength)});
  float sat(float v){return clamp(v,0.,1.);}
  // Height above sea level round the curved layer (the planet's middle is under the eye the map was drawn from).
  float altitude(vec3 p){vec2 d=p.xz-uEye.xz;return p.y+dot(d,d)/(2.*PLANET);}
  // Where cloud is (x, a narrow ramp at its edge), how tall it may stand (y), and how far into one this is (z, a wide ramp: height
  // and fullness rising over the narrow one stood every far tower up as a wall). Two reads of the field, the second larger and
  // turned, so what repeats in one does not in the other.
  vec3 weatherAt(vec2 q,float lod){
    vec4 w=textureLod(uWeather,q/${number(CLOUDS.cover)},lod),s=textureLod(uWeather,vec2(q.y,-q.x)/${number(CLOUDS.coverB)}+vec2(.31,.73),lod);
    float over=w.r+(s.a-.5)*.2-uLayer.z,presence=smoothstep(0.,.11,over),core=smoothstep(0.,.27,over);
    // A sheet breaks into many more, smaller pieces than heaps do, gathered into banks: the same field read finer and weighted by
    // the broad one, blended in as the sky flattens (the cells fade from one into the other; a single field drawn smaller would
    // slide across the sky as the weather turned).
    if(uLayer.w>0.){
      // Drawn out along the wind, as the rows of a broken sheet lie.
      vec2 along=vec2(dot(q,WIND)*.6,dot(q,vec2(-WIND.y,WIND.x))*1.15);
      vec4 n=textureLod(uWeather,along/${number(CLOUDS.coverSheet)}+vec2(.57,.19),lod+1.);
      float broken=n.r*.82+w.r*.55-.185+(s.a-.5)*.2-uLayer.z;
      presence=mix(presence,smoothstep(0.,.16,broken),uLayer.w);core=mix(core,smoothstep(0.,.3,broken),uLayer.w);
    }
    return vec3(presence,sat((w.g-.5)*1.3+(s.g-.5)*.9+.5),core);
  }
  // Extinction (1/m) at a point. 'fine' false leaves out the torn edges (far samples of the light's march).
  float cloudDensity(vec3 p,float alt,float lod,bool fine){
    float h=(alt-uLayer.x)/uLayer.y;
    if(h<=0.||h>=1.)return 0.;
    // The wind carries the field; higher up it blows harder and the tops lean downwind.
    vec2 q=p.xz-uBlow-WIND*(${number(CLOUDS.shear)}*h);
    vec3 w=weatherAt(q,max(lod-1.,0.));
    if(w.x<=0.)return 0.;
    // A heap stands tall at a big cell's heart and low at its edge; a sheet keeps to the lower part of the layer.
    float top=mix(.18+.82*w.z*(.35+.65*w.y),.42+.42*w.y,uLayer.w),hr=h/top;
    if(hr>=1.)return 0.;
    // Full from just over the flat base and narrowing upwards: towards the top only the noise's highest lumps still stand.
    float body=(.45+.55*w.z)*smoothstep(0.,.36,w.x)*sat(h/.05)*(1.-hr*hr*hr)*(1.-.26*hr*(1.-uLayer.w));
    float n=textureLod(uBase,vec3(q.x,alt*1.15,q.y)/${number(CLOUDS.base)},lod).r;
    // A sheet is fuller of its noise than a heap.
    float d=(n-(1.-body*(.86+.16*uLayer.w)))*3.;
    if(d<=0.)return 0.;
    if(fine){
      // Torn edges: round billows above, ragged wisps under the base (the edge noise turned inside out with height).
      vec3 at=vec3(q.x,alt-uLook.z*.9,q.y)/${number(CLOUDS.detail)};
      // Prefiltered with the step: detail finer than the march can resolve came out as hatching over the far clouds.
      float e=textureLod(uDetail,at,max(lod+.3,0.)).r;
      // A finer turn of the same noise near by: the small knobs of the cauliflower.
      if(lod<1.2)e+=(textureLod(uDetail,at*3.3+.4,lod+.5).r-.475)*.55*(1.2-lod)/1.2;
      e=sat((e-.475)*1.5+.475);
      // Small scraps are torn further than the heart of a heap.
      float bite=mix(e,1.-e,sat(hr*4.))*mix(.7,.56,smoothstep(.15,.85,w.x));
      d=(d-bite)/(1.-bite);
      if(d<=0.)return 0.;
    }
    // Thicker towards the top, as a heap is; the base a little thinner and ragged. A soft ramp at the edge: a hard one shows
    // every step of the march.
    d=min(d,1.);
    return d*d*(2.-d)*uLook.x*(.55+.75*sat(hr*1.6));
  }
  // The thin high layer: how much of the light it takes at a point of its shell.
  float cirrusAt(vec2 p,float lod){
    vec2 q=p-uBlow*1.8;
    vec2 along=vec2(dot(q,WIND),dot(q,vec2(-WIND.y,WIND.x)));
    return textureLod(uWeather,along/27000.,lod).b*uLook.y;
  }
`;

const SKY_MARCH = `
  ${FIELD_GLSL}
  uniform float uSize,uForward;
  /** 0 under the sun, 1 under the moon. */
  uniform float uMoon;
  // The optical depth from a point towards the key light: a short cone of samples, wider apart and coarser as they go out.
  float lightDepth(vec3 p,float lod){
    float tau=0.,at=0.;
    for(int i=0;i<6;i++){
      float len=i==0?24.:i==1?44.:i==2?80.:i==3?150.:i==4?290.:700.;
      vec3 spread=i==0?vec3(.1,.2,-.1):i==1?vec3(-.25,.1,.2):i==2?vec3(.3,-.1,.15):i==3?vec3(-.1,-.2,-.3):i==4?vec3(.2,.25,.05):vec3(0.);
      vec3 s=p+uKey*(at+len*.5)+spread*len;at+=len;
      tau+=cloudDensity(s,altitude(s),lod+float(i)*.45,i<3)*len;
    }
    return tau;
  }
  float hg(float c,float g){return (1.-g*g)/pow(1.+g*g-2.*g*c,1.5);}
  float lobes(float c,float spread){return ${number(PHASE.share)}*hg(c,uForward*spread)+${number(1 - PHASE.share)}*hg(c,${number(PHASE.back)}*spread);}
  void main(){
    vec2 e=gl_FragCoord.xy/uSize*2.-1.,f=vec2(e.x+e.y,e.x-e.y)*.5;
    vec3 dir=normalize(vec3(f.x,max(0.,1.-abs(f.x)-abs(f.y)),f.y));
    float mu=dir.y,eye=max(uEye.y,0.);
    float t0=cloudShell(mu,eye,uLayer.x),t1=min(cloudShell(mu,eye,uLayer.x+uLayer.y),t0+22000.);
    float c=dot(dir,uKey),rimmed=uMoon*${number(PHASE.moonRim)}*smoothstep(.55,.9,c);
    vec3 across=rimmed>0.?normalize(uKey-dir*c+vec3(0.,1e-4,0.)):vec3(0.);
    // A moonlit cloud is modelled by its own shadow: less light passed round inside it than the sun's version keeps, and the
    // shadow deeper, or every small cloud reads as an evenly lit ball of cotton. Close round the moon a narrow lobe lines the thin
    // edges with silver.
    float gain=mix(${number(PHASE.gain)},${number(PHASE.moonGain)},uMoon),depth=mix(1.,${number(PHASE.moonDepth)},uMoon);
    vec3 phase=vec3(lobes(c,1.)+uMoon*${number(PHASE.moonLining)}*hg(c,.85),lobes(c,${number(PHASE.spread)})*gain,lobes(c,${number(PHASE.spread * PHASE.spread)})*gain*gain);
    float jitter=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));
    float through=1.;vec3 gathered=vec3(0.);
    // Steps of a tenth of a small cloud overhead, longer along the long slant paths low down; over clear air three at a time.
    // Steps grow with the distance, as a map texel does; over clear air two at a time.
    float grow=max((t1-t0)/180.,9.),dt=grow+t0*.0025,t=t0+dt*jitter*.7,stride=1.;int empty=0;
    for(int i=0;i<256;i++){
      if(t>=t1||through<.008)break;
      vec3 p=uEye+dir*t;float alt=altitude(p);
      dt=grow+t*.0025;
      // The noise's coarser copies far away, where a map texel is wider than the finest of it.
      float lod=max(0.,log2(max(dt*.85,t*.0022)/${number(CLOUDS.base / NOISE.base)}));
      float d=cloudDensity(p,alt,lod,true);
      if(d>0.){
        // Met after long strides: back to where the cloud's edge may lie.
        if(stride>1.){t-=dt*(stride-1.);stride=1.;empty=0;continue;}
        empty=0;
        float tau=lightDepth(p,lod)*depth;
        float sun=phase.x*exp(-tau)+phase.y*exp(-tau*${number(PHASE.reach)})+phase.z*exp(-tau*${number(PHASE.reach * PHASE.reach)});
        // Against the moon every thin edge lets it through, and each cloud was drawn in outline. The edge that faces the moon, the one
        // with nothing beside it that way across the view, keeps its light; the others lose most of it.
        if(rimmed>0.)sun*=1.-rimmed*(1.-exp(-cloudDensity(p+across*90.,alt,lod+.5,false)*220.));
        float h=sat((alt-uLayer.x)/(uLayer.y*.6));
        float step_=1.-exp(-d*dt);
        // The sky's light finds less of its way into the hollows that are shaded from the key: what gives a shaded side its shape.
        gathered+=through*step_*vec3(sun,(.34+.66*h)*(.7+.3*exp(-tau*.22)),sat(1.-h*1.3));
        through*=1.-step_;
        t+=dt;
      }else{
        empty++;stride=empty>6?2.:1.;t+=dt*stride;
      }
    }
    // The march stops at what is left of a hundred and twenty-fifth: taken as nothing, without a rim round it.
    through=sat((through-.008)/.992);
    // The high streaks, behind whatever stands below them.
    if(uLook.y>.001){
      float tc=cloudShell(mu,eye,${number(CLOUDS.cirrus)});
      float a=cirrusAt((uEye+dir*tc).xz,max(0.,log2(tc/22000.)))*smoothstep(.015,.09,mu);
      if(a>0.){
        float thin=a*.34;
        gathered+=through*thin*vec3(.55*hg(c,.55)+.62,.8,.12);
        through*=1.-thin*.62;
      }
    }
    // Right at the horizon the steps are far too long for what they meet: the layer sinks into the sea haze there instead.
    float above=smoothstep(.004,.04,mu);
    gl_FragColor=vec4(gathered*above,mix(1.,through,above));
  }
`;

const SHADOW_MARCH = `
  ${FIELD_GLSL}
  uniform vec3 uRight,uUp;uniform vec4 uPlane;uniform float uSize;
  // Along the key light from a point near sea level to the shell 'height' up.
  float reach(vec3 o,float height){
    vec3 d=vec3(o.x-uEye.x,o.y+PLANET,o.z-uEye.z);float b=dot(d,uKey),c=dot(o.xz-uEye.xz,o.xz-uEye.xz)+(o.y-height)*(2.*PLANET+o.y+height);
    return -c/(b+sqrt(b*b-c));
  }
  void main(){
    vec2 m=uPlane.xy+(gl_FragCoord.xy/uSize*2.-1.)*uPlane.zw;
    vec3 o=uRight*m.x+uUp*m.y;o-=uKey*(o.y/uKey.y);
    float t0=reach(o,uLayer.x),t1=min(reach(o,uLayer.x+uLayer.y),t0+16000.);
    float dt=(t1-t0)/56.,tau=0.,lod=max(0.,log2(dt/${number(CLOUDS.base / NOISE.base)})-1.);
    for(int i=0;i<56;i++){
      vec3 p=o+uKey*(t0+(float(i)+.5)*dt);
      tau+=cloudDensity(p,altitude(p),lod,true)*dt;
      if(tau>9.)break;
    }
    // What a thick cloud lets through is its own forward-scattered glow, never under the floor; a thin edge passes most.
    float left=${number(SHADOW.floor)}+${number(1 - SHADOW.floor)}*exp(-tau*.62);
    if(uLook.y>.001){
      float tc=reach(o,${number(CLOUDS.cirrus)});
      left*=1.-cirrusAt((o+uKey*tc).xz,0.)*.3;
    }
    gl_FragColor=vec4(max(left,${number(SHADOW.floor)}));
  }
`;

/** The shadow's soft edge: the sun's own width seen from the cloud. A disc of twelve taps in the map, across the light. */
const SHADOW_SOFTEN = `
  precision highp float;uniform sampler2D uSharp;uniform vec2 uRadius;uniform float uSize;uniform vec2 uCorner;
  void main(){
    vec2 uv=(gl_FragCoord.xy-uCorner)/uSize;
    float sum=texture2D(uSharp,uv).r*2.;
    for(int i=0;i<12;i++){
      float a=float(i)*2.39996323,r=sqrt((float(i)+.5)/12.);
      sum+=texture2D(uSharp,uv+vec2(cos(a),sin(a))*r*uRadius).r;
    }
    gl_FragColor=vec4(sum/14.);
  }
`;

const vec4s = () => [new THREE.Vector4(), new THREE.Vector4()];

/** What the dome and the stars read (sky.ts), one set for the page. */
export const cloudDomeUniforms = {
  cloudMapA: { value: null as THREE.Texture | null }, cloudMapB: { value: null as THREE.Texture | null },
  /** Metres the eye has moved since each map, less the wind's. */
  cloudShiftA: { value: new THREE.Vector3() }, cloudShiftB: { value: new THREE.Vector3() },
  cloudKeyA: { value: new THREE.Color() }, cloudKeyB: { value: new THREE.Color() },
  cloudAmbient: { value: new THREE.Color() }, cloudBelow: { value: new THREE.Color() },
  /** x the blend from A to B, y 1 once a map is in, z the eye's height. */
  cloudState: { value: new THREE.Vector3(0, 0, 0) },
};

/** What anything the key light reaches reads (post/ambient-light.ts, river.ts, atmosphere.ts). Off until the sky turns it on. */
export const cloudShadowUniforms = {
  cloudShadowMap: { value: null as THREE.Texture | null },
  cloudShadowU: { value: vec4s() }, cloudShadowV: { value: vec4s() },
  cloudShadowSlot: { value: new THREE.Vector2(0, 0) },
  /** x, y how strongly each map's shadows show, z the blend, w the average past the map's edge. */
  cloudShadowState: { value: new THREE.Vector4(0, 0, 0, 1) },
};

/** GLSL: `cloudShadow(p)`, the share of the key light the clouds leave at a world point. */
export const CLOUD_SHADOW_GLSL = `
  uniform sampler2D cloudShadowMap;uniform vec4 cloudShadowU[2],cloudShadowV[2],cloudShadowState;uniform vec2 cloudShadowSlot;
  float cloudShadowRead(vec3 p,vec4 u,vec4 v,float slot){
    vec2 uv=vec2(dot(p,u.xyz)+u.w,dot(p,v.xyz)+v.w);
    float past=smoothstep(.46,.498,max(abs(uv.x-.5),abs(uv.y-.5)));
    vec2 at=clamp(uv,.002,.998);
    return mix(textureLod(cloudShadowMap,vec2((at.x+slot)/3.,at.y),0.).r,cloudShadowState.w,past);
  }
  float cloudShadow(vec3 p){
    if(cloudShadowState.x+cloudShadowState.y<=0.)return 1.;
    float a=mix(1.,cloudShadowRead(p,cloudShadowU[0],cloudShadowV[0],cloudShadowSlot.x),cloudShadowState.x);
    float b=mix(1.,cloudShadowRead(p,cloudShadowU[1],cloudShadowV[1],cloudShadowSlot.y),cloudShadowState.y);
    return mix(a,b,cloudShadowState.z);
  }
`;

/** GLSL for the dome: `cloudsAt(ray)` gives the clouds' own light (rgb) and what comes through from behind them (a). */
export const CLOUD_DOME_GLSL = `
  uniform sampler2D cloudMapA,cloudMapB;uniform vec3 cloudShiftA,cloudShiftB,cloudKeyA,cloudKeyB,cloudAmbient,cloudBelow,cloudState;
  ${SHELL_GLSL}
  float cloudDistance(float mu){return cloudShell(max(mu,0.),cloudState.z,${number(CLOUDS.mean)});}
  vec4 cloudRead(sampler2D map,vec3 shift,vec3 ray,float far){
    vec3 q=vec3(ray.x,max(ray.y,0.),ray.z)*far;q.xz+=shift.xz;
    return textureLod(map,hemiUv(normalize(q)),0.);
  }
  vec4 cloudsAt(vec3 ray){
    if(cloudState.y<.5||ray.y<=0.)return vec4(0.,0.,0.,1.);
    float far=cloudDistance(ray.y);
    vec4 a=cloudRead(cloudMapA,cloudShiftA,ray,far),b=cloudRead(cloudMapB,cloudShiftB,ray,far);
    vec3 light=mix(a.r*cloudKeyA+a.g*cloudAmbient+a.b*cloudBelow,b.r*cloudKeyB+b.g*cloudAmbient+b.b*cloudBelow,cloudState.x);
    float rise=smoothstep(0.,.008,ray.y);
    return vec4(light*rise,mix(1.,mix(a.a,b.a,cloudState.x),rise));
  }
`;

export type CloudFrame = {
  /** The game's clock of the clouds (seconds, what the wind has had), its hour, where the eye is. */
  time: number; hours: number; eye: THREE.Vector3;
  /** Towards the sun (the moon is opposite) and its sine of elevation as `sun.y`. */
  sun: THREE.Vector3;
  /** The sun's and the moon's light on the clouds, the sky's on them and the ground's from below (linear). */
  sunLight: THREE.Color; moonLight: THREE.Color; ambient: THREE.Color; below: THREE.Color;
  /** Map size wanted (MAP.size or MAP.sizeLow), and whether the ground takes shadows. */
  size: number; shadows: boolean;
};

type Drawn = {
  eye: THREE.Vector3; time: number; sun: THREE.Vector3; key: THREE.Vector3; isSun: boolean; cover: number; base: number;
  /** Whether its shadow map is being drawn: the switch on and the key high enough for shadows to show. */
  shadowed: boolean;
  right: Vec3; up: Vec3; centre: [number, number]; half: [number, number];
};

export function createCloudMap(renderer: THREE.WebGLRenderer) {
  const noise = createCloudNoise(renderer);
  const linear = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false } as const;
  const sky = [0, 1, 2].map(i => { const t = new THREE.WebGLRenderTarget(1, 1, linear); t.texture.name = `cloud map ${i}`; t.scissorTest = true; return t; });
  const byte = { type: THREE.UnsignedByteType, format: THREE.RedFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false } as const;
  const sharp = new THREE.WebGLRenderTarget(SHADOW.size, SHADOW.size, byte); sharp.scissorTest = true;
  /** The three shadow maps side by side: one sampler. */
  const atlas = new THREE.WebGLRenderTarget(SHADOW.size * 3, SHADOW.size, byte); atlas.scissorTest = true; atlas.texture.name = 'cloud shadows';
  const field = {
    uBase: { value: noise.textures.base }, uDetail: { value: noise.textures.detail }, uWeather: { value: noise.textures.weather },
    uEye: { value: new THREE.Vector3() }, uKey: { value: new THREE.Vector3(0, 1, 0) }, uBlow: { value: new THREE.Vector2() },
    /** x base, y thickness, z the field's level for cloud, w how flat. */
    uLayer: { value: new THREE.Vector4(1000, 1200, .6, 0) },
    /** x extinction, y the high streaks, z the edges' own slow churn (seconds). */
    uLook: { value: new THREE.Vector3(.06, .2, 0) },
  };
  const common = { depthTest: false, depthWrite: false, vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}' };
  const skyMaterial = new THREE.ShaderMaterial({ ...common, uniforms: { ...field, uSize: { value: MAP.size }, uForward: { value: PHASE.forward as number }, uMoon: { value: 0 } }, fragmentShader: SKY_MARCH });
  const shadowMaterial = new THREE.ShaderMaterial({ ...common, fragmentShader: SHADOW_MARCH,
    uniforms: { ...field, uSize: { value: SHADOW.size }, uRight: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3() }, uPlane: { value: new THREE.Vector4() } } });
  const softMaterial = new THREE.ShaderMaterial({ ...common, fragmentShader: SHADOW_SOFTEN,
    uniforms: { uSharp: { value: sharp.texture }, uRadius: { value: new THREE.Vector2() }, uSize: { value: SHADOW.size }, uCorner: { value: new THREE.Vector2() } } });
  const scene = new THREE.Scene(), camera = new THREE.Camera(), quad = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(new THREE.PlaneGeometry(2, 2), skyMaterial);
  quad.frustumCulled = false; scene.add(quad);

  const drawn: (Drawn | null)[] = [null, null, null];
  let before = -1, current = -1, drawing = -1, done = 0, started = 0, blend = 0, hurry = true, fading = false, last = NaN, compiled = false, disposed = false;

  /** The programs are linked off the page's thread before the first use (a march this long froze the page for a second linked at
   * its first draw). */
  const compile = () => {
    const compileAsync = (renderer as { compileAsync?: THREE.WebGLRenderer['compileAsync'] }).compileAsync;
    if (!compileAsync) { compiled = true; return; }
    const saved = renderer.getRenderTarget(), meshes = new THREE.Scene();
    for (const material of [skyMaterial, shadowMaterial, softMaterial]) meshes.add(new THREE.Mesh(quad.geometry, material));
    // A target bound, so the variant linked is the one that draws into a target.
    renderer.setRenderTarget(sharp);
    const linked = compileAsync.call(renderer, meshes, camera);
    renderer.setRenderTarget(saved);
    linked.then(() => { compiled = true; }, () => { compiled = true; });
  };
  compile();

  const restart = () => {
    before = current = drawing = -1; blend = 0; hurry = true; fading = false; drawn[0] = drawn[1] = drawn[2] = null;
    cloudDomeUniforms.cloudState.value.y = 0; cloudShadowUniforms.cloudShadowState.value.set(0, 0, 0, 1);
  };
  const unhook = onContextLoss(renderer, { restored: () => { noise.reset(); restart(); } });

  /** Takes the sky as it is now for the next map. */
  function begin(f: CloudFrame) {
    drawing = [0, 1, 2].find(i => i !== before && i !== current)!;
    if (sky[drawing].width !== f.size) sky[drawing].setSize(f.size, f.size);
    const isSun = f.sun.y >= -.006, key = f.sun.clone().multiplyScalar(isSun ? 1 : -1), weather = cloudWeather(f.hours);
    // A key at the horizon or under it would march for ever; the clouds keep their light from just above it.
    const march = field.uKey.value.set(key.x, Math.max(key.y, .02), key.z).normalize();
    const frame = shadowFrame([march.x, march.y, march.z]);
    drawn[drawing] = { eye: f.eye.clone(), time: f.time, sun: f.sun.clone(), key, isSun, cover: weather.cover, base: weather.base, shadowed: f.shadows && key.y > .034, right: frame.right, up: frame.up, centre: frame.centre, half: frame.half };
    field.uEye.value.copy(f.eye);
    field.uBlow.value.set(CLOUDS.wind[0] * f.time, CLOUDS.wind[1] * f.time);
    field.uLayer.value.set(weather.base, weather.thick, coverThreshold(weather.cover), weather.flat);
    field.uLook.value.set(weather.sigma, weather.cirrus, f.time);
    skyMaterial.uniforms.uSize.value = f.size;
    // The moon's rim on a cloud is softer than the sun's: at the sun's forward lobe every far cloud at night was drawn in outline.
    skyMaterial.uniforms.uForward.value = isSun ? PHASE.forward : PHASE.moon;
    skyMaterial.uniforms.uMoon.value = isSun ? 0 : 1;
    shadowMaterial.uniforms.uRight.value.set(...frame.right); shadowMaterial.uniforms.uUp.value.set(...frame.up);
    shadowMaterial.uniforms.uPlane.value.set(frame.centre[0], frame.centre[1], frame.half[0], frame.half[1]);
    done = 0; started = f.time;
  }

  /** One unit of the map being drawn: a tile of its shadow map, the soft edge of it, or a tile of the sky. */
  function unit(index: number) {
    const map = drawn[drawing]!;
    if (index < SHADOW_UNITS) {
      if (!map.shadowed) return;
      const side = SHADOW.size / SHADOW.tiles, x = index % SHADOW.tiles, y = Math.floor(index / SHADOW.tiles);
      sharp.viewport.set(x * side, y * side, side, side); sharp.scissor.copy(sharp.viewport);
      quad.material = shadowMaterial; renderer.setRenderTarget(sharp);
    } else if (index === SHADOW_UNITS) {
      if (!map.shadowed) return;
      const radius = penumbraRadius(map.base, map.key.y);
      softMaterial.uniforms.uRadius.value.set(radius / (2 * map.half[0]), radius / (2 * map.half[1]));
      softMaterial.uniforms.uCorner.value.set(drawing * SHADOW.size, 0);
      atlas.viewport.set(drawing * SHADOW.size, 0, SHADOW.size, SHADOW.size); atlas.scissor.copy(atlas.viewport);
      quad.material = softMaterial; renderer.setRenderTarget(atlas);
    } else {
      const tile = index - SHADOW_UNITS - 1, size = sky[drawing].width, x = tile % MAP.tiles, y = Math.floor(tile / MAP.tiles);
      const x0 = Math.floor(x * size / MAP.tiles), y0 = Math.floor(y * size / MAP.tiles);
      sky[drawing].viewport.set(x0, y0, Math.floor((x + 1) * size / MAP.tiles) - x0, Math.floor((y + 1) * size / MAP.tiles) - y0);
      sky[drawing].scissor.copy(sky[drawing].viewport);
      quad.material = skyMaterial; renderer.setRenderTarget(sky[drawing]);
    }
    renderer.render(scene, camera);
  }

  /** Where and how the dome and the ground read the two maps on screen, this frame. */
  function publish(f: CloudFrame) {
    const dome = cloudDomeUniforms, shade = cloudShadowUniforms;
    if (current < 0) { dome.cloudState.value.y = 0; shade.cloudShadowState.value.set(0, 0, 0, 1); return; }
    dome.cloudMapA.value = sky[before].texture; dome.cloudMapB.value = sky[current].texture;
    dome.cloudState.value.set(blend, 1, Math.max(f.eye.y, 0));
    dome.cloudAmbient.value.copy(f.ambient); dome.cloudBelow.value.copy(f.below);
    shade.cloudShadowMap.value = atlas.texture;
    const state = shade.cloudShadowState.value;
    let mean = 1;
    for (let k = 0; k < 2; k++) {
      const slot = k === 0 ? before : current, map = drawn[slot]!, seconds = f.time - map.time;
      const windX = CLOUDS.wind[0] * seconds, windZ = CLOUDS.wind[1] * seconds;
      (k === 0 ? dome.cloudShiftA : dome.cloudShiftB).value.set(f.eye.x - map.eye.x - windX, f.eye.y - map.eye.y, f.eye.z - map.eye.z - windZ);
      (k === 0 ? dome.cloudKeyA : dome.cloudKeyB).value.copy(map.isSun ? f.sunLight : f.moonLight);
      const u = shade.cloudShadowU.value[k], v = shade.cloudShadowV.value[k], [w, h] = map.half, r = map.right, up = map.up;
      u.set(r[0] / (2 * w), r[1] / (2 * w), r[2] / (2 * w), .5 - map.centre[0] / (2 * w) - (windX * r[0] + windZ * r[2]) / (2 * w));
      v.set(up[0] / (2 * h), up[1] / (2 * h), up[2] / (2 * h), .5 - map.centre[1] / (2 * h) - (windX * up[0] + windZ * up[2]) / (2 * h));
      if (k === 0) shade.cloudShadowSlot.value.x = slot; else shade.cloudShadowSlot.value.y = slot;
      // As strong as this map's own light is high now.
      const strength = f.shadows && map.shadowed ? shadowStrength(map.isSun ? f.sun.y : -f.sun.y) : 0;
      if (k === 0) state.x = strength; else state.y = strength;
      mean = 1 - Math.min(.7, map.cover) * (1 - SHADOW.floor) * .9;
    }
    state.z = blend; state.w = mean;
  }

  return {
    /** Whether a whole map is in (the first load hurries until then). */
    get ready() { return current >= 0; },
    /** Dev and tests: what is being drawn and shown. */
    get state() { return { before, current, drawing, done, blend, hurry, compiled, noise: noise.done }; },
    targets: { sky, atlas, sharp, noise },
    update(f: CloudFrame) {
      if (disposed) return;
      const dt = Number.isFinite(last) ? Math.min(.1, Math.max(0, f.time - last)) : 0;
      last = f.time;
      if (!compiled) return;
      const saved = renderer.getRenderTarget(), auto = renderer.autoClear, info = renderer.info?.render, calls = info?.calls, triangles = info?.triangles;
      renderer.autoClear = false;
      if (!noise.done) noise.step(current < 0 ? NOISE_LOADING : 4);
      else {
        // A jump of the clock or the player: the map in hand is of another sky. Start afresh and hurry.
        const at = drawn[drawing >= 0 ? drawing : current];
        if (at && hasJumped(at.sun.angleTo(f.sun), Math.hypot(f.eye.x - at.eye.x, f.eye.z - at.eye.z), f.time - at.time) && !(hurry && done === 0)) { begin(f); hurry = true; }
        if (drawing < 0) { hurry ||= current < 0; begin(f); }
        for (let n = hurry ? Math.min(MAP.hurry, UNITS - done) : unitsDue(f.time - started, done, UNITS, MAP.perFrame); n > 0; n--) unit(done++);
        // The blend follows this map's progress: by the clock in play (the pace has drawn at least that much), by the work when hurried
        // (the clock stands still while the game loads).
        const progress = hurry ? done / UNITS : Math.min(done / UNITS, (f.time - started) / MAP.seconds);
        blend = current < 0 ? 0 : crossfade(blend, progress, fading, Math.max(dt, 1 / 240));
        if (blend >= 1) fading = false;
        // The finished map comes on screen once the blend before it is through: until then it is exactly the current one there.
        if (done >= UNITS && (current < 0 || blend >= 1)) {
          before = current < 0 ? drawing : current; current = drawing; drawing = -1;
          fading = hurry && before !== current; hurry = false; blend = before === current ? 1 : 0;
        }
      }
      renderer.setRenderTarget(saved); renderer.autoClear = auto;
      if (info) { info.calls = calls!; info.triangles = triangles!; }
      publish(f);
    },
    /** The clouds are switched off: nothing reads them. */
    idle() { restart(); last = NaN; },
    dispose() {
      disposed = true; unhook(); restart();
      cloudDomeUniforms.cloudMapA.value = cloudDomeUniforms.cloudMapB.value = null; cloudShadowUniforms.cloudShadowMap.value = null;
      noise.dispose(); for (const t of sky) t.dispose(); sharp.dispose(); atlas.dispose();
      skyMaterial.dispose(); shadowMaterial.dispose(); softMaterial.dispose(); quad.geometry.dispose();
    },
  };
}
export type CloudMap = ReturnType<typeof createCloudMap>;
