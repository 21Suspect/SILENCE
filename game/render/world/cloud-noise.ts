import * as THREE from 'three';

/**
 * The noises the clouds are cut from, made on the GPU at load (nothing to download) a few slices a frame: the lumps (128³,
 * Perlin and Worley noise in one channel), the torn edges (32³, Worley) and the weather field over the land (512², RGBA: where
 * cloud is, how tall it may stand, the high streaks, and a slow drift of the whole). All three repeat without a seam.
 */
export const NOISE = { base: 128, detail: 32, weather: 512 } as const;
/** One unit of work: a slice of the lumps, eight slices of the edges, or the whole weather field. */
const UNITS = NOISE.base + NOISE.detail / 8 + 1;

const SHADER = /* glsl */`
  precision highp float;precision highp int;
  uniform float slice,size;uniform int mode;
  uvec3 pcg(uvec3 v){v=v*1664525u+1013904223u;v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;v^=v>>16u;v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;return v;}
  vec3 rnd(ivec3 c){return vec3(pcg(uvec3(c+61))>>8u)*(1./16777216.);}
  float grad(ivec3 cell,ivec3 period,ivec3 o,vec3 f){return dot(rnd((cell+o)%period)*2.-1.,f-vec3(o));}
  float perlin(vec3 p,ivec3 period){
    ivec3 i=ivec3(floor(p));vec3 f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);
    return mix(mix(mix(grad(i,period,ivec3(0,0,0),f),grad(i,period,ivec3(1,0,0),f),u.x),mix(grad(i,period,ivec3(0,1,0),f),grad(i,period,ivec3(1,1,0),f),u.x),u.y),
      mix(mix(grad(i,period,ivec3(0,0,1),f),grad(i,period,ivec3(1,0,1),f),u.x),mix(grad(i,period,ivec3(0,1,1),f),grad(i,period,ivec3(1,1,1),f),u.x),u.y),u.z);
  }
  // 0.5 on average, mostly within 0.2 to 0.8.
  float fbm(vec3 p,ivec3 freq,int octaves){
    float sum=0.,amp=1.,total=0.;
    for(int o=0;o<8;o++){if(o>=octaves)break;sum+=amp*perlin(p*vec3(freq),freq);total+=amp;freq*=2;amp*=.55;}
    return clamp(sum/total*1.15+.5,0.,1.);
  }
  // 1 at a cell's heart, 0 a cell away.
  float worley(vec3 p,ivec3 freq){
    vec3 x=p*vec3(freq);ivec3 i=ivec3(floor(x));vec3 f=fract(x);float m=1.;
    for(int z=-1;z<=1;z++)for(int y=-1;y<=1;y++)for(int k=-1;k<=1;k++){
      ivec3 o=ivec3(k,y,z);vec3 d=vec3(o)+rnd((i+o+freq)%freq)-f;m=min(m,dot(d,d));
    }
    return 1.-sqrt(m);
  }
  float billows(vec3 p,int freq){return worley(p,ivec3(freq))*.625+worley(p,ivec3(freq*2))*.25+worley(p,ivec3(freq*4))*.125;}
  void main(){
    vec3 p=vec3(gl_FragCoord.xy/size,(slice+.5)/size);
    if(mode==0){
      // Perlin noise carrying Worley's round lumps, then carved by a finer Worley: heaps with cauliflower sides.
      float a=fbm(p,ivec3(4),4),w=billows(p,5),lumps=clamp(a*.62+w*.72-.17,0.,1.);
      float fine=billows(p+vec3(.37,.11,.73),9);
      gl_FragColor=vec4(clamp((lumps-(1.-fine)*.34)/.66,0.,1.));
    }else if(mode==1){
      gl_FragColor=vec4(billows(p,4));
    }else{
      p.z=.5;
      // Cells of cloud (Worley) where a broad Perlin field allows them, ragged by its finer octaves.
      float cells=worley(vec3(p.xy,.5)+vec3(fbm(p,ivec3(16,16,1),3)-.5,fbm(p+.4,ivec3(16,16,1),3)-.5,0.)*.07,ivec3(14,14,1));
      float land=fbm(p,ivec3(7,7,1),6);
      float presence=clamp(land*.78+cells*.36-.07,0.,1.);
      float tall=fbm(p+vec3(.21,.57,0.),ivec3(19,19,1),3);
      // The high streaks: long one way and fine across the other, bent a little so they are not ruled lines, and frayed.
      vec3 q=p+vec3(0.,(fbm(p,ivec3(3,3,1),2)-.5)*.045,0.);
      float streak=fbm(q,ivec3(3,26,1),5)*.6+fbm(q+.3,ivec3(9,70,1),4)*.4;
      float patches=fbm(p+vec3(.63,.29,0.),ivec3(5,7,1),5);
      float high=smoothstep(.36,.86,streak)*smoothstep(.44,.78,patches)*(.55+.9*fbm(p+.7,ivec3(24,24,1),4));
      float slow=fbm(p+vec3(.11,.83,0.),ivec3(3,3,1),4);
      gl_FragColor=vec4(presence,tall,high,slow);
    }
  }
`;

export function createCloudNoise(renderer: THREE.WebGLRenderer) {
  const volume = (size: number) => {
    const target = new THREE.WebGL3DRenderTarget(size, size, size, { format: THREE.RedFormat, type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
    target.texture.wrapR = THREE.RepeatWrapping;
    return target;
  };
  const base = volume(NOISE.base), detail = volume(NOISE.detail);
  const weather = new THREE.WebGLRenderTarget(NOISE.weather, NOISE.weather, { depthBuffer: false, generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  const material = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { slice: { value: 0 }, size: { value: 1 }, mode: { value: 0 } },
    vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: SHADER });
  const scene = new THREE.Scene(), camera = new THREE.Camera(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false; scene.add(quad);
  let next = 0;

  const slice = (target: THREE.WebGL3DRenderTarget, size: number, mode: number, z: number) => {
    material.uniforms.size.value = size; material.uniforms.mode.value = mode; material.uniforms.slice.value = z;
    // The smaller copies (mips, for the far clouds) are made once, after the last slice.
    target.texture.generateMipmaps = z === size - 1;
    renderer.setRenderTarget(target, z); renderer.render(scene, camera);
  };

  return {
    scene, camera,
    textures: { base: base.texture, detail: detail.texture, weather: weather.texture },
    weatherTarget: weather,
    get done() { return next >= UNITS; },
    /** Draws up to `units` of what is left. The caller saves and restores the renderer's target and autoClear. */
    step(units: number) {
      if (next === 0) for (const target of [base, detail]) { target.texture.generateMipmaps = true; renderer.initRenderTarget(target); }
      for (; units > 0 && next < UNITS; units--, next++) {
        if (next < NOISE.base) slice(base, NOISE.base, 0, next);
        else if (next < UNITS - 1) for (let z = (next - NOISE.base) * 8, end = z + 8; z < end; z++) slice(detail, NOISE.detail, 1, z);
        else { material.uniforms.size.value = NOISE.weather; material.uniforms.mode.value = 2; material.uniforms.slice.value = 0; renderer.setRenderTarget(weather); renderer.render(scene, camera); }
      }
    },
    /** A lost context took the pictures: made again from the start. */
    reset() { next = 0; },
    dispose() { base.dispose(); detail.dispose(); weather.dispose(); material.dispose(); quad.geometry.dispose(); },
  };
}
export type CloudNoise = ReturnType<typeof createCloudNoise>;
