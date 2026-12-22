import * as THREE from 'three';
import { crownDensity, CROWN_LAYERS, DENSEST, SKY_FIELD } from './sky-field-math';
import { onContextLoss } from '../gpu/context-loss';
import type { IslandHeights } from './mist-field';

/**
 * The island's sky field: for every 2 m of ground, the share of the sky seen through the trees from the floor, from 7 m and from 15 m
 * up, and the height of the ground there. The trees' crowns go in as optical thickness in four layers (sky-field-math.ts); one pass on
 * the GPU looks up from each cell along 24 rays. Worked out once, when the forest's layout is in; a strip a frame, so no frame waits
 * for it. The ambient light (post/ambient-light.ts) reads it for every pixel of the picture, and the mist is lit by it.
 */
const STRIPS = 16;

export type SkyField = ReturnType<typeof createSkyField>;

export function createSkyField(renderer: THREE.WebGLRenderer) {
  const { cells, extent } = SKY_FIELD;
  const target = new THREE.WebGLRenderTarget(cells, cells, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
  target.texture.name = 'sky seen through the trees';
  target.scissorTest = true;
  /** x: 1 once the field may be read; y: half the square's side in metres. */
  const uniforms = { skyField: { value: target.texture as THREE.Texture }, skyFieldBox: { value: new THREE.Vector2(0, extent) } };
  let material: THREE.ShaderMaterial | undefined, next = -1;
  const scene = new THREE.Scene(), camera = new THREE.Camera(), quad = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false; scene.add(quad);
  const unhook = onContextLoss(renderer, { restored: () => { if (material) { uniforms.skyFieldBox.value.x = 0; next = 0; } } });
  const layer = (l: number) => 'rgba'[l];

  return {
    uniforms,
    get ready() { return next >= STRIPS; },
    /** The island's trees (far-forest-bake.ts) and its ground: starts the field. */
    setForest(trees: Float32Array, grid: IslandHeights) {
      const density = new THREE.DataTexture(crownDensity(trees), cells, cells, THREE.RGBAFormat);
      density.magFilter = density.minFilter = THREE.LinearFilter; density.needsUpdate = true;
      const heights = new Uint16Array(grid.heights.length);
      for (let i = 0; i < heights.length; i++) heights[i] = THREE.DataUtils.toHalfFloat(grid.heights[i]);
      const ground = new THREE.DataTexture(heights, grid.n, grid.n, THREE.RedFormat, THREE.HalfFloatType);
      ground.magFilter = ground.minFilter = THREE.LinearFilter; ground.needsUpdate = true;
      material?.dispose();
      material = new THREE.ShaderMaterial({
        depthTest: false, depthWrite: false, uniforms: { density: { value: density }, ground: { value: ground }, grid: { value: new THREE.Vector3(grid.x0, grid.step, grid.n) } },
        vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader: `precision highp float;uniform sampler2D density,ground;uniform vec3 grid;varying vec2 vUv;
          vec4 crowns(vec2 p){vec2 uv=(p+${extent.toFixed(1)})/${(extent * 2).toFixed(1)};return uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.?vec4(0.):texture2D(density,uv)*${DENSEST.toFixed(2)};}
          float seen(vec2 p,float h){
            float sum=0.;
            for(int e=0;e<3;e++){
              float share=(float(e)+.5)/3.,rise=sqrt(share),cot=sqrt(1.-share)/rise;
              for(int a=0;a<8;a++){
                float phi=(float(a)+share)*.7853982,tau=0.;vec2 dir=vec2(cos(phi),sin(phi));
                ${CROWN_LAYERS.map(([lo, hi], l) => `{float lo=max(${lo.toFixed(1)},h),span=${hi.toFixed(1)}-lo;if(span>0.)tau+=(crowns(p+dir*(lo+span*.25-h)*cot).${layer(l)}+crowns(p+dir*(lo+span*.75-h)*cot).${layer(l)})*span*.5/rise;}`).join('\n                ')}
                sum+=exp(-tau);
              }
            }
            return sum/24.;
          }
          void main(){
            vec2 p=vUv*${(extent * 2).toFixed(1)}-${extent.toFixed(1)};
            float y=texture2D(ground,((p-grid.x)/grid.y+.5)/grid.z).r;
            gl_FragColor=vec4(seen(p,.3),seen(p,7.),seen(p,15.),y);
          }`,
      });
      material.addEventListener('dispose', () => { density.dispose(); ground.dispose(); });
      uniforms.skyFieldBox.value.x = 0; next = 0;
    },
    /** One strip of the field, if any is left to do. */
    update() {
      if (!material || next < 0 || next >= STRIPS) return;
      const rows = cells / STRIPS, saved = renderer.getRenderTarget(), auto = renderer.autoClear;
      target.viewport.set(0, 0, cells, cells); target.scissor.set(0, next * rows, cells, rows);
      quad.material = material; renderer.autoClear = false; renderer.setRenderTarget(target); renderer.render(scene, camera);
      renderer.setRenderTarget(saved); renderer.autoClear = auto;
      if (++next >= STRIPS) uniforms.skyFieldBox.value.x = 1;
    },
    dispose() { unhook(); material?.dispose(); target.dispose(); quad.geometry.dispose(); },
  };
}

/** GLSL: `skySeen(p, push)`, the share of the sky at a world point, read `push` metres to the side (the way a surface faces, so a trunk is lighter on its open side). */
export const SKY_FIELD_GLSL = `
  uniform sampler2D skyField;uniform vec2 skyFieldBox;
  float skySeen(vec3 p,vec2 push){
    if(skyFieldBox.x<.5)return .45;
    vec2 at=abs(p.xz);
    vec4 f=textureLod(skyField,(p.xz+push)/(2.*skyFieldBox.y)+.5,0.);
    float h=p.y-f.a,seen=h<7.?mix(f.r,f.g,clamp(h/7.,0.,1.)):mix(f.g,f.b,clamp((h-7.)/8.,0.,1.));
    // Above the crowns, and out at sea and up the range, the sky is open.
    return mix(seen,1.,max(smoothstep(15.,29.,h),smoothstep(skyFieldBox.y-60.,skyFieldBox.y-5.,max(at.x,at.y))));
  }
`;
