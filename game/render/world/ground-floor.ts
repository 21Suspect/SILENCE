/**
 * The ground's material by cause (docs/forest.md section 3): which of the floor's scans lie where comes from what grows overhead and
 * how wet the spot is (sim/world/stands.ts floorAt), baked per vertex for the near ground (terrain-geometry.ts floorCover) and on
 * the distant ground's 4 m grid (far-forest-bake.ts). Both are mixed by the one function below, so nothing changes where they meet.
 * Fine noise only frays the borders.
 */
import { floorAt } from '../../sim/world/stands';

/** Writes (needles, leaves, moss, heather) at (x, z) into `out` from `at`, and returns the shade. */
export function writeFloor(x: number, z: number, out: Float32Array | Uint8Array, at: number, scale = 1) {
  const f = floorAt(x, z);
  out[at] = f.needles * scale; out[at + 1] = f.leaves * scale; out[at + 2] = f.moss * scale; out[at + 3] = f.heather * scale;
  return f.shade;
}

/** Needs surfaceNoise (texture-variation.ts). */
export const groundFloorGLSL = `
  struct FloorMix{float needle,litter,moss,rocky,lichen;};
  /** The noise the floor's masks are frayed with, by size: patches of 2 m (a), 1.2 m (h), 60 cm (b, g), 45 cm (e), 30 cm (c, i), 17 cm (d)
   *  and 10 cm (j). Nine reads for what were forty separate noises; which channel serves what is written where it is used. */
  struct FloorNoise{vec4 a,b,c,d,e,g,h,i,j;};
  FloorNoise floorNoise(vec2 p){
    return FloorNoise(noise4(p*.5+61.),noise4(p*1.6+5.),noise4(p*3.2+19.),noise4(p*5.9+2.),noise4(p*2.3+31.),noise4(p*1.75+83.),noise4(p*.85+17.),noise4(p*3.6+57.),noise4(p*10.+7.));
  }
  /** floorC: needles, leaves, moss, heather (0..1). north: how far the ground there leans to the north (+z), where moss keeps. */
  FloorMix floorMix(vec2 p,FloorNoise n,vec4 floorC,float rootBlend,float stone,float level,float ground,float dirt,float north){
    // Only where a cover is coming or going is it frayed: its middle stays whole.
    vec4 broken=n.b-.5;
    float fine=n.d.x-.5,broad=n.a.x-.5;
    vec4 f=clamp(floorC+(broken*1.2+fine*.55+broad*.7)*floorC*(1.-floorC)*2.4,0.,1.);
    FloorMix m;
    // The needle bed under the conifers. At a trunk's foot it carries the roots through, unless leaves lie there.
    m.needle=clamp(max(f.x*1.08,rootBlend*.82*(1.-f.y*.65)),0.,1.)*ground*(1.-dirt*.65);
    m.litter=clamp(f.y*(.9+.2*n.h.w+.25*rootBlend),0.,1.)*ground*(1.-dirt*.7);
    // Moss in cushions: thick on wet ground and north slopes, broken by its own mounds, never a sheet with an outline.
    // Looked up through a warped plane: the cushions' outlines run in fingers, not in the round blobs of the noise.
    vec2 q=p+(n.c.xy-.5)*.6;
    float cushion=surfaceNoise(q*.31+77.)*.5+surfaceNoise(q*1.3+11.)*.32+n.d.y*.18;
    float wanted=f.z*(.78+.5*cushion)+(cushion-.52)*.75+clamp(north,0.,.5)*.55*f.z;
    m.moss=smoothstep(.22,.82,wanted)*(.5+.45*f.z)*level*(1.-stone)*ground*(1.-dirt)*(1.-f.y*.3);
    // Pine heath: raw humus, reindeer lichen in pale cushions, stones showing through.
    m.lichen=f.w*smoothstep(.6,.76,n.g.w*.46+n.d.z*.32+n.j.w*.22)*ground*(1.-dirt)*level;
    m.rocky=f.w*smoothstep(.62,.78,n.h.x*.68+n.c.w*.32)*.9;
    return m;
  }
  float floorLuma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
  /** The low plants (ecology.ts) as the ground's own colour where they are too small to draw: they are gone at 21 m, the shrubs thin out to
   *  the hundredth, and past that the slopes and the far shores were bare orange needles. floorC as in floorMix (each cover's stand has
   *  its share of plants), level 1 on ground a plant can hold on to, free 1 off roads and trails, far 0 where the plants are drawn. */
  vec3 plantCover(vec3 c,FloorNoise n,vec4 floorC,float level,float free,float far){
    float share=clamp(.36*floorC.x+.42*floorC.y+.52*floorC.w+.34*floorC.z,0.,.6)*(.45+1.1*smoothstep(.3,.7,n.a.z*.7+n.c.w*.3))*level*free*far;
    vec3 plants=mix(vec3(.044,.061,.021),vec3(.052,.054,.027),floorC.w)*(.7+.6*n.d.z);
    return mix(c,plants,min(share,.72));
  }
  /** The red-brown trail's earth drawn towards trodden needles: in the new, warmer shade the tinted scan read brick red. */
  vec3 pathEarth(vec3 c,float k){return mix(c,floorLuma(c)*vec3(1.12,.99,.74),k)*.95;}
  // ---- The floor's relief under the mesh's 67 cm vertices: hummocks, then clumps and needle drifts (needles and crumbs are the
  // scans' own maps). Lights the floor by its shape; no shade is painted into its colour.
  /** Value noise and its derivative: x the value, yz d/dx and d/dy. */
  vec3 reliefNoise(vec2 p){
    vec2 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.),du=30.*f*f*(f*(f-2.)+1.);
    vec4 c=noiseCorners(i);
    float k1=c.y-c.x,k2=c.z-c.x,k3=c.x-c.y-c.z+c.w;
    return vec3(c.x+k1*u.x+k2*u.y+k3*u.x*u.y,du*(vec2(k1,k2)+k3*u.yx));
  }
  /** mound: hummocks 0.6 to 1.4 m, drift: clumps 13 to 35 cm (both 0..1); rise and lumps their slopes, dh/dx and dh/dz. */
  struct FloorRelief{float mound,drift;vec2 rise,lumps;};
  FloorRelief floorRelief(vec2 p){
    const mat2 one=mat2(.8,-.6,.6,.8),two=mat2(.6,.8,-.8,.6);
    vec3 a=reliefNoise(p*.5+3.),b=reliefNoise(one*p*1.63+17.),c=reliefNoise(p*3.4+29.),d=reliefNoise(two*p*7.6+41.);
    FloorRelief r;
    r.mound=a.x*.66+b.x*.34;r.drift=c.x*.62+d.x*.38;
    // Hummocks some 2 m and 60 cm across, clumps and drifts of 30 and 13 cm.
    r.rise=(a.yz*.5*.66*1.35+(b.yz*one)*1.63*.34)*.42;
    r.lumps=(c.yz*3.4*.62+(d.yz*two)*7.6*.38)*.05;
    return r;
  }
  /** The base scan is moss mats and needle lanes on a reddish earth, (.095, .07, .023) on the whole: short turf where the light comes in
   *  (as scanned, a sunny clearing was orange earth between its grasses), mostly brown humus under a canopy and on the heath. */
  vec3 floorTint(vec3 c,float shade,float heath){
    float turf=(1.-smoothstep(.1,.42,shade))*(1.-.75*heath),brown=clamp(.3+shade*.6+heath*.45,0.,.92)*(1.-turf);
    c=mix(c,floorLuma(c)*vec3(.84,1.07,.44),turf*.85);
    c=mix(c,floorLuma(c)*vec3(1.19,.95,.62),brown);
    // Raw humus on the heath is a darker stuff; the canopy's shade is the lights' work and is not painted on.
    return c*mix(1.,.72,heath);
  }
  /** The needle bed by where it lies (mound: floorRelief, 0..1): dried pale on the hummocks, damp and dark in the hollows; over
   *  that, half-metre patches of an older, greyer fall and of bleached needles. It is the needles that differ; no shade is painted. */
  vec3 needleAge(vec3 c,FloorNoise n,float mound){
    float dry=smoothstep(.36,.66,mound*.72+n.a.w*.28);
    float old=smoothstep(.46,.64,n.e.z*.68+n.d.w*.32);
    float bleached=smoothstep(.6,.72,n.g.z*.62+n.c.z*.38);
    // Warm greys and straw: under the green-gold shade light a neutral grey read as ash.
    c=mix(c,floorLuma(c)*vec3(1.09,1.,.84),.42+dry*.05);
    c=mix(c,floorLuma(c)*vec3(1.1,.99,.82),old*.5);
    c=mix(c,floorLuma(c)*vec3(1.22,1.02,.68)*1.35,bleached*.6);
    return c*mix(vec3(.74,.7,.7),vec3(1.3,1.29,1.24),dry);
  }
  /** The moss scan brought to an olive green, about (.052, .064, .027) linear: green in the sun by itself. At (.066, .062, .030) it leant on
   *  the shade's green light and lay orange in every clearing. Its bright leaflets drawn towards the mean: at full contrast and strength it read as a bed of green plants. A dry pale straw-grey where it stands for reindeer lichen, keeping
   *  the cushions' own dark hollows (flat and white it read as snow). */
  vec3 mossTint(vec3 c,float lichen){
    float y=floorLuma(c);
    vec3 moss=mix(vec3(y),c,.57)*vec3(1.,1.05,.85)*mix(.062/max(y,.004),1.,.6);
    return mix(moss,y*(.5+min(y*9.,1.2))*vec3(1.4,1.4,1.05)+vec3(.004),lichen);
  }
`;
