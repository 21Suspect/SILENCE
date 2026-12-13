import { FAR_SHADOW } from './far-shadow';

/** The four-tap shadow filter can compare a flat shore to itself one texel
 * higher in the sun's image. The depth change is a texel times cot(elevation),
 * 2.9 m early in the morning. Cap the correction as the sun reaches the horizon. */
export function beachShadowBias(sunHeight:number) {
  const y=Math.max(.18,sunHeight);
  return FAR_SHADOW.span/FAR_SHADOW.size*Math.sqrt(Math.max(0,1-y*y))/y;
}

/** Sand and snow share two sampler slots. Keep the third panel's space for distant mips. */
export const coastalMaterialGLSL = `
  uniform sampler2D uCoastalMap,uCoastalNormal;
  uniform float uBeachBias;
  // The sheltered lake keeps pale sand. The outer coast is ground shale and shell.
  const vec3 SAND_ALBEDO=vec3(.84,.7,.47),STRAND_ALBEDO=vec3(.42,.37,.31);
  vec2 coastAtlasUV(vec2 uv,float layer){
    return vec2((fract(uv.x)*1024.+16.)/1056.,(fract(uv.y)*1024.+16.+layer*1056.)/3168.);
  }
  vec4 coastSample(sampler2D tex,vec2 uv,vec2 dx,vec2 dy,float layer){
    return textureGrad(tex,coastAtlasUV(uv,layer),dx*vec2(1024./1056.,1024./3168.),dy*vec2(1024./1056.,1024./3168.));
  }
  vec4 coastPatch(sampler2D tex,TexturePatch p,float layer){
    return coastSample(tex,p.a,patchRotate(p.dx,p.ra),patchRotate(p.dy,p.ra),layer)*p.w.x
      +coastSample(tex,p.b,patchRotate(p.dx,p.rb),patchRotate(p.dy,p.rb),layer)*p.w.y
      +coastSample(tex,p.c,patchRotate(p.dx,p.rc),patchRotate(p.dy,p.rc),layer)*p.w.z;
  }
  vec3 coastNormal(TexturePatch p,float layer){
    vec3 a=coastSample(uCoastalNormal,p.a,patchRotate(p.dx,p.ra),patchRotate(p.dy,p.ra),layer).xyz*2.-1.;
    vec3 b=coastSample(uCoastalNormal,p.b,patchRotate(p.dx,p.rb),patchRotate(p.dy,p.rb),layer).xyz*2.-1.;
    vec3 c=coastSample(uCoastalNormal,p.c,patchRotate(p.dx,p.rc),patchRotate(p.dy,p.rc),layer).xyz*2.-1.;
    a.xy=patchRotate(a.xy,vec2(p.ra.x,-p.ra.y));b.xy=patchRotate(b.xy,vec2(p.rb.x,-p.rb.y));c.xy=patchRotate(c.xy,vec2(p.rc.x,-p.rc.y));
    return normalize(a*p.w.x+b*p.w.y+c*p.w.z);
  }
`;
