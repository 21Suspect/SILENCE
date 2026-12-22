import * as THREE from 'three';
import { perfOn } from '../../core/perf-flags';
import { AO_RADIUS, AO_THICK, AO_FADE_FAR, aoQuality } from './ambient-occlusion-math';

/**
 * Fine ambient occlusion: how much of the light from all round a point its nearest two metres shut out, from the depth the opaque pass
 * already writes, at half resolution. Output (RGBA half float): r = visibility 0..1 (1 open), b = the texel's own view depth in metres.
 * ambient-light.ts closes the ambient light off by it, and only that: never the sun, a torch or a lamp.
 *
 * Each slice through the view direction keeps the half circle it sees as 32 sectors, one bit each, equal shares of the light on the
 * surface (Therrien, Levesque and Gilet, "Screen Space Indirect Lighting with Visibility Bitmask", 2023). A sample shuts the sectors
 * between its front and its back, AO_THICK behind it, and what lies past that is open again. The horizons this replaces (GTAO) knew
 * only the highest thing on each side and took everything under it for solid, so a grass blade was a wall: a wood is all blades, twigs
 * and fronds, and each wore a dark halo on the floor behind it.
 *
 * Kept from before, because trunks against fog and sky are where such things go wrong:
 *  - Normals come from the nearer of the two depth neighbours on each axis, so they do not bend across silhouettes.
 *  - Noise is interleaved gradient noise on the screen grid, turned a little every frame (golden-ratio steps), and the result is
 *    accumulated over frames: last frame's is reprojected through the camera's motion, dropped where the depth disagrees, clamped to
 *    the current neighbourhood's range, then blended in at 85%. A depth-aware separable blur goes before it.
 *  - The sky (depth 1) and anything past AO_FADE_FAR is left alone, so nothing can halo against the horizon.
 *
 * The 32 samples of a pixel lie up to 300 pixels off in directions that differ from its neighbour's: read from the full depth buffer nearly
 * each one was a cache miss. They read a copy in view metres at the size of the output instead, one texel for the four, the same one the
 * full depth gave them.
 */
export function createAmbientOcclusion(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, shared: Record<string, { value: unknown }>) {
  const opts = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter } as const;
  const depthHalf = new THREE.WebGLRenderTarget(1, 1, { ...opts, type: THREE.FloatType, format: THREE.RedFormat });
  const targetA = new THREE.WebGLRenderTarget(1, 1, opts), targetB = new THREE.WebGLRenderTarget(1, 1, opts);
  const size = new THREE.Vector2(1, 1);
  const uniforms = {
    tDepth: shared.tDepth, tMetres: { value: depthHalf.texture }, aoSize: { value: size }, projScale: { value: new THREE.Vector2(1, 1) }, nearFar: { value: new THREE.Vector2(.1, 1000) },
    slices: { value: 2 }, steps: { value: 8 }, frame: { value: 0 },
  };
  const vertexShader = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
  const linear = `
    // Linear view distance along the view axis (positive), from the depth buffer's 0..1.
    float linearZ(float d){float n=nearFar.x,f=nearFar.y;return 2.*n*f/((f+n)-(2.*d-1.)*(f-n));}`;
  // The sky is far past everything: 1e6.
  const shrink = new THREE.ShaderMaterial({ uniforms, vertexShader, depthTest: false, depthWrite: false, fragmentShader: `
    precision highp float;uniform sampler2D tDepth;uniform vec2 nearFar;varying vec2 vUv;${linear}
    void main(){float d=textureLod(tDepth,vUv,0.).r;gl_FragColor=vec4(d>=1.?1e6:linearZ(d),0.,0.,1.);}` });
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader, depthTest: false, depthWrite: false, fragmentShader: `
    precision highp float;precision highp int;
    uniform highp sampler2D tMetres;uniform vec2 aoSize,projScale;uniform float slices,steps,frame;
    varying vec2 vUv;
    const float PI=3.14159265,RADIUS=${AO_RADIUS.toFixed(2)},THICK=${AO_THICK.toFixed(3)},FADE_FAR=${AO_FADE_FAR.toFixed(1)};
    vec3 viewPos(vec2 uv,float z){return vec3((uv*2.-1.)*z/projScale,-z);}
    vec3 viewAt(vec2 uv){return viewPos(uv,textureLod(tMetres,uv,0.).r);}
    uint bitCount32(uint v){v=v-((v>>1u)&0x55555555u);v=(v&0x33333333u)+((v>>2u)&0x33333333u);return (((v+(v>>4u))&0x0F0F0F0Fu)*0x01010101u)>>24u;}
    // The bits of the sectors from low to high (0..1), moved by the pixel's noise so that 32 steps do not show as bands.
    uint sectors(float low,float high,float shift){
      int from=int(clamp(floor(low*32.+shift),0.,32.)),n=int(clamp(floor(high*32.+shift),0.,32.))-from;
      return n<=0?0u:n>=32?0xFFFFFFFFu:((1u<<uint(n))-1u)<<uint(from);
    }
    void main(){
      float z0=textureLod(tMetres,vUv,0.).r;
      if(z0>FADE_FAR){gl_FragColor=vec4(1.,0.,min(z0,2e4),1.);return;}
      vec3 P=viewPos(vUv,z0),V=normalize(-P);
      // Normal from the nearer neighbour on each axis, so it never bends across a silhouette.
      vec2 px=1./aoSize;
      vec3 l=viewAt(vUv-vec2(px.x,0.)),r=viewAt(vUv+vec2(px.x,0.)),dn=viewAt(vUv-vec2(0.,px.y)),up=viewAt(vUv+vec2(0.,px.y));
      vec3 dx=abs(l.z-P.z)<abs(r.z-P.z)?P-l:r-P,dy=abs(dn.z-P.z)<abs(up.z-P.z)?P-dn:up-P;
      vec3 N=normalize(cross(dx,dy));if(dot(N,V)<0.)N=-N;
      // Off the surface by a little that grows with distance, as the depth's own steps do.
      P+=N*(.004+z0*.0012);
      float radiusPx=min(RADIUS*projScale.y*.5*aoSize.y/z0,150.);
      float noiseDir=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715)))+.618034*frame);
      float noiseStep=fract(noiseDir*7.+.5*fract(dot(floor(gl_FragCoord.xy),vec2(.3183,.7071)))+.754878*frame);
      float shift=fract(noiseStep*5.+noiseDir*3.);
      float open=0.,total=0.;
      if(radiusPx>1.5){
        for(int i=0;i<4;i++){
          if(float(i)>=slices)break;
          float phi=(float(i)+noiseDir)/slices*PI;
          vec2 dir2=vec2(cos(phi),sin(phi));vec3 dir=vec3(dir2,0.);
          vec3 ortho=dir-dot(dir,V)*V,axis=normalize(cross(dir,V)),projN=N-axis*dot(N,axis);
          float projLen=length(projN);
          if(projLen<1e-3)continue;
          // The surface normal's angle in the slice, as its cosine and its sine.
          float cosN=clamp(dot(projN,V)/projLen,-1.,1.),sinN=sign(dot(ortho,projN))*sqrt(1.-cosN*cosN);
          uint shut=0u;
          for(int s=0;s<8;s++){
            if(float(s)>=steps)break;
            float t=(float(s)+noiseStep)/steps;
            // Squared spacing: dense taps near the pixel, where creases are.
            vec2 off=dir2*max(t*t*radiusPx,1.)*px;
            for(int side=0;side<2;side++){
              float way=side==0?1.:-1.;vec2 uv=vUv+off*way;
              if(uv.x<0.||uv.x>1.||uv.y<0.||uv.y>1.)continue;
              vec3 front=viewAt(uv)-P,back=front-V*THICK;
              if(dot(front,front)>RADIUS*RADIUS*1.6)continue;
              // The front's and the back's angle in the slice from the surface's normal, then the share of its light below each.
              // (sin(way*acos(c)-n), written out; past a right angle, where its cosine is negative, it is all of that side.)
              vec2 c=clamp(vec2(dot(front,V)*inversesqrt(dot(front,front)),dot(back,V)*inversesqrt(dot(back,back))),-1.,1.),w=way*sqrt(1.-c*c);
              vec2 light=mix(w*cosN-c*sinN,vec2(way),lessThan(c*cosN+w*sinN,vec2(0.)))*.5+.5;float sa=light.x,sb=light.y;
              shut|=sectors(min(sa,sb),max(sa,sb),shift);
            }
          }
          open+=projLen*(1.-float(bitCount32(shut))/32.);total+=projLen;
        }
      }
      gl_FragColor=vec4(total>0.?open/total:1.,0.,z0,1.);
    }` });
  const blurUniforms = { tSrc: { value: null as THREE.Texture | null }, texel: { value: new THREE.Vector2() }, axis: { value: new THREE.Vector2(1, 0) } };
  const blur = new THREE.ShaderMaterial({ uniforms: blurUniforms, vertexShader, depthTest: false, depthWrite: false, fragmentShader: `
    precision highp float;
    uniform sampler2D tSrc;uniform vec2 texel,axis;varying vec2 vUv;
    void main(){
      vec4 c=texture2D(tSrc,vUv);
      float dc=max(c.b,.1);
      vec2 sum=c.rg;float total=1.;
      for(int k=1;k<=3;k++){
        float g=exp(-float(k*k)*.25);
        for(int s=0;s<2;s++){
          vec4 v=texture2D(tSrc,vUv+axis*texel*float(k)*(s==0?-1.:1.));
          float rel=(v.b-dc)/dc;
          // Tight in relative depth: 2.5% at 3 px already halves the weight, so slanted ground blurs and a trunk edge does not.
          float w=g*exp(-rel*rel*900.);
          sum+=v.rg*w;total+=w;
        }
      }
      gl_FragColor=vec4(sum/total,c.b,1.);
    }` });
  // ---- Temporal accumulation (see the module comment). History is r visibility, b view depth of its surface.
  const history = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, opts));
  let current = 0, frame = 0, fresh = true;
  const prevView = new THREE.Matrix4(), prevViewProj = new THREE.Matrix4(), lastEye = new THREE.Vector3(Infinity, 0, 0), eye = new THREE.Vector3();
  const temporalUniforms = {
    tCurrent: { value: null as THREE.Texture | null }, tHistory: { value: null as THREE.Texture | null }, texel: blurUniforms.texel,
    cameraWorld: shared.cameraWorld, projScale: uniforms.projScale, prevView: { value: prevView }, prevViewProj: { value: prevViewProj }, fresh: { value: 1 },
  };
  const temporal = new THREE.ShaderMaterial({ uniforms: temporalUniforms, vertexShader, depthTest: false, depthWrite: false, fragmentShader: `
    precision highp float;
    uniform sampler2D tCurrent,tHistory;uniform vec2 texel,projScale;uniform mat4 cameraWorld,prevView,prevViewProj;uniform float fresh;varying vec2 vUv;
    void main(){
      // Reprojection can reject adjacent pixels before the neighbourhood loop, leaving implicit
      // derivatives undefined. Both targets have a single level and clamp taps at the screen edge.
      vec4 c=textureLod(tCurrent,vUv,0.);
      float z=c.b;
      if(fresh>.5||z>=${AO_FADE_FAR.toFixed(1)}){gl_FragColor=c;return;}
      // Where this surface was on the screen last frame, and how far it was from the eye.
      vec3 world=(cameraWorld*vec4((vUv*2.-1.)*z/projScale,-z,1.)).xyz;
      vec4 clip=prevViewProj*vec4(world,1.);vec2 prevUv=clip.xy/clip.w*.5+.5;float prevZ=-(prevView*vec4(world,1.)).z;
      if(clip.w<=0.||prevUv.x<0.||prevUv.x>1.||prevUv.y<0.||prevUv.y>1.){gl_FragColor=c;return;}
      vec4 h=textureLod(tHistory,prevUv,0.);
      // A different surface was there (it has just come into view, or the history is of the trunk in front): start afresh.
      if(abs(h.b-prevZ)>.04*prevZ+.03){gl_FragColor=c;return;}
      // Clamped to what this neighbourhood shows now, so history can only smooth noise, never hold shade that has moved away.
      float lo=c.r,hi=c.r;
      for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){float v=textureLod(tCurrent,vUv+vec2(float(i),float(j))*texel,0.).r;lo=min(lo,v);hi=max(hi,v);}
      float past=clamp(h.r,lo-.02,hi+.02);
      gl_FragColor=vec4(mix(past,c.r,.15),c.g,z,1.);
    }` });
  const quadScene = new THREE.Scene(), quadCamera = new THREE.Camera();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material); quad.frustumCulled = false; quadScene.add(quad);
  return {
    get texture() { return history[current].texture as THREE.Texture; }, size,
    resize(width: number, height: number, level: number) {
      const q = aoQuality(level), w = Math.max(1, Math.ceil(width * q.scale)), h = Math.max(1, Math.ceil(height * q.scale));
      depthHalf.setSize(w, h); targetA.setSize(w, h); targetB.setSize(w, h); for (const t of history) t.setSize(w, h); size.set(w, h); blurUniforms.texel.value.set(1 / w, 1 / h);
      uniforms.slices.value = q.slices; uniforms.steps.value = q.steps; fresh = true;
    },
    render() {
      uniforms.projScale.value.set(camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]);
      uniforms.nearFar.value.set(camera.near, camera.far);
      uniforms.frame.value = frame++ % 4096;
      const previous = renderer.getRenderTarget();
      quad.material = shrink; renderer.setRenderTarget(depthHalf); renderer.render(quadScene, quadCamera);
      quad.material = material; renderer.setRenderTarget(targetA); renderer.render(quadScene, quadCamera);
      quad.material = blur;
      blurUniforms.tSrc.value = targetA.texture; blurUniforms.axis.value.set(1, 0); renderer.setRenderTarget(targetB); renderer.render(quadScene, quadCamera);
      blurUniforms.tSrc.value = targetB.texture; blurUniforms.axis.value.set(0, 1); renderer.setRenderTarget(targetA); renderer.render(quadScene, quadCamera);
      // A teleport or a cut: nothing on screen was where the history says.
      camera.getWorldPosition(eye);
      if (eye.distanceTo(lastEye) > 3) fresh = true; lastEye.copy(eye);
      const next = 1 - current;
      temporalUniforms.tCurrent.value = targetA.texture; temporalUniforms.tHistory.value = history[current].texture;
      temporalUniforms.fresh.value = fresh || !perfOn('aoTemporal') ? 1 : 0;
      quad.material = temporal; renderer.setRenderTarget(history[next]); renderer.render(quadScene, quadCamera);
      current = next; fresh = false;
      shared.tAO.value = history[current].texture;
      prevView.copy(camera.matrixWorldInverse); prevViewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      renderer.setRenderTarget(previous);
    },
    dispose() { depthHalf.dispose(); shrink.dispose(); targetA.dispose(); targetB.dispose(); for (const t of history) t.dispose(); material.dispose(); blur.dispose(); temporal.dispose(); quad.geometry.dispose(); },
  };
}
