import * as THREE from 'three';
import { perfOn } from '../../core/perf-flags';
import { textureSeedGLSL, textureVariationGLSL } from './texture-variation';
import { latticeKey, useNoiseLattice } from './noise-lattice';
import { barkReliefGLSL, barkReliefBegin, barkReliefCavity, shadeDirectionalLights, type BarkRelief } from './bark-relief';
import { skyOcclusion } from './foliage-shading';

/**
 * The standing trees' bark (forest.ts). Two crops of the scan, a fixed offset apart, hand over along a slow field that runs
 * round and up each stem, the handover following the bark itself (the lighter ridge of one crop over the other's furrow), so
 * nowhere shows a blend of two barks and the repeat is broken; the three-crop blend of the other surfaces averaged the plates
 * into mush and laid diagonal bands across an oak (its cells are skew triangles). Both crops are the same texture, periodic
 * round the trunk, so the back of a trunk has no seam. Over that, what the scans lack and what tells a species from arm's length:
 * a slow change of tone along and round the stem and between trees, moss on the damp side and on top of the roots, lichen
 * patches and the silver birch's black rough foot. All of it is positions in
 * metres from the tree's base, so it sits still on the tree however the forest streams.
 *
 * The distant trunks (and the impostors baked from them) keep the maps and vertex colours; the additions only vary what they
 * average.
 *
 * Spruce bark breaks into thin scales a few centimetres across (the scan alone read as an even grain at arm's length): cells
 * of the bark's own uv, so they sit on the surface and grow finer on thinner wood, each a shade of grey-brown or rufous,
 * its lower edge lifted off the one below. A snag (`bare`) is weathered silver wood where its `flatWood` says so: long grain,
 * cracks, the moss and lichen still growing on it.
 *
 * Cost per bark pixel: one or two colour and normal reads and one roughness read, against the three of each before; the scales
 * are nine cheap cells more, only within 10 m.
 */
export type BarkLook = {
  /** Metres moss climbs on the damp side of the stem (0 none), the birch's black foot 0..1. */
  moss?: number; foot?: number;
  /** A spruce's scales, 0..1; and whether wood marked `flatWood` is bare, weathered (snags). */
  scales?: number; bare?: boolean;
  /** The bark of roots (root-mesh.ts): a mesh of its own that wears the stem's very bark where it leaves it. */
  root?: boolean;
  /** The ground's texture arrays (ground-layers.ts): the trunk's moss is their moss layer, the same plant as on the floor. */
  ground?: { color: THREE.Texture; surface: THREE.Texture };
};

const vertexHeader = `varying vec2 vBarkSeed;varying vec4 vBarkAt;varying float vBarkUp;varying vec3 vBarkWorld;
#ifdef BARK_ROOT
attribute vec2 barkTree;attribute vec3 barkLocal;varying vec3 vStem;
#endif
${textureSeedGLSL}\n`;
const vertexBody = `#include <begin_vertex>
  vec4 barkOrigin=vec4(0.,0.,0.,1.);vec3 barkScale=vec3(1.);
  #ifdef USE_INSTANCING
    barkOrigin=instanceMatrix*barkOrigin;
    barkScale=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
  #endif
  // Hashed here, once for the whole tree: hashed in the fragment from the interpolated position, the last bits of the
  // interpolation became a different offset at every pixel and every bark read as grey stucco.
  vec2 barkSpot=(modelMatrix*barkOrigin).xz;
  vBarkSeed=seedHash(barkSpot)*19.3;
  vBarkAt=vec4(position*barkScale,seedHash(barkSpot+71.3).x);
  // How far up its (31 unit) model the point is, whatever the tree's height.
  vBarkUp=position.y/31.;
  // A root's points stand in the world: they bring the tree's place and their own in its frame, so all that is laid on by either
  // (the crops, the tones, the moss) runs on from the stem.
  #ifdef BARK_ROOT
    vBarkSeed=seedHash(barkTree)*19.3;vBarkAt=vec4(barkLocal,seedHash(barkTree+71.3).x);vBarkUp=0.;vStem=stemJoin;
  #endif`;

/** Where the point ends up in the world (after the roots have followed the ground): the floor's moss is laid in world metres. */
const worldBody = `{vec4 barkWorld=vec4(transformed,1.);
  #ifdef USE_INSTANCING
    barkWorld=instanceMatrix*barkWorld;
  #endif
  vBarkWorld=(modelMatrix*barkWorld).xyz;}
  #include <project_vertex>`;

const fragmentHeader = `
  uniform vec2 uBarkLook;   // moss reach (m), birch's black foot
  uniform float uBarkScales;
  varying vec2 vBarkSeed;varying vec4 vBarkAt;varying float vBarkUp;
  // Crevices and cracks shut the sky out (never painted into the colour); the sun still reaches them.
  float barkOpen=1.;
  vec2 barkTap,barkShift=vec2(0.),barkGx,barkGy;float barkEdge=1.,barkH=.5,barkRough=1.,barkMossy=0.,barkTone=.5;
  vec3 barkScan=vec3(0.);
  vec3 barkMapN=vec3(0.,0.,1.),barkTilt=vec3(0.);
  varying vec3 vBarkWorld;
  #ifdef BARK_ROOT
    varying vec3 vStem;
  #endif
  #ifdef BARK_MOSS
    uniform sampler2DArray uMossColor,uMossSurface;
    // The floor's moss (layer 3, 1.5 m to a tile) laid on from the three sides; the weights under a twentieth are not read.
    vec4 mossRead(sampler2DArray map,vec3 q,vec3 dx,vec3 dy,vec3 w,out vec3 tilt){
      vec4 c=vec4(0.);tilt=vec3(0.);
      if(w.x>0.){vec4 t=textureGrad(map,vec3(q.zy,3.),dx.zy,dy.zy);c+=t*w.x;tilt+=vec3(0.,t.g*2.-1.,t.r*2.-1.)*w.x;}
      if(w.y>0.){vec4 t=textureGrad(map,vec3(q.x,-q.z,3.),vec2(dx.x,-dx.z),vec2(dy.x,-dy.z));c+=t*w.y;tilt+=vec3(t.r*2.-1.,0.,1.-t.g*2.)*w.y;}
      if(w.z>0.){vec4 t=textureGrad(map,vec3(q.xy,3.),dx.xy,dy.xy);c+=t*w.z;tilt+=vec3(t.r*2.-1.,t.g*2.-1.,0.)*w.z;}
      return c;
    }
  #endif
  // Value noise over positions in space. The patches' 2-D noise over a projection of them laid diagonal stripes wherever a
  // surface ran along the projection (round the flare at a trunk's foot).
  float barkNoise(vec3 p){
    vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
    vec2 a=i.xy+i.z*vec2(37.,17.),b=a+vec2(37.,17.);
    vec4 c=mix(noiseCorners(a),noiseCorners(b),f.z);
    return mix(mix(c.x,c.y,f.x),mix(c.z,c.w,f.x),f.y);
  }
`;

/** map_fragment: the two crops, the relief, the slow tone, the spruce's scales and the birch's foot. */
const colourRead = `
  {
    vec3 p=vBarkAt.xyz;
    vec2 uv=vMapUv+vBarkSeed,other=uv+vec2(.43,.57);
    barkGx=dFdx(vMapUv);barkGy=dFdy(vMapUv);
    // Stretched up the stem, so the handovers run with the furrows.
    float field=barkNoise(p*vec3(3.4,.8,3.4)+vec3(vBarkSeed,0.)*13.);
    vec2 gx1=barkGx,gy1=barkGy,gx2=barkGx,gy2=barkGy;
    #ifdef BARK_ROOT
      // A root's own bark is laid along it. Where it leaves the stem the crop the stem shows at that very spot takes over, and the
      // handover below lets it follow the plates: there is no line where the one mesh ends and the other begins.
      gx2=dFdx(vStem.xy);gy2=dFdy(vStem.xy);
      other=vStem.xy+vBarkSeed+step(.5,field)*vec2(.43,.57);
      field=vStem.z+(barkNoise(p*vec3(11.,7.,11.)+3.7)-.5)*.8*(1.-abs(vStem.z*2.-1.));
      if(field>.5){barkGx=gx2;barkGy=gy2;}
    #endif
    barkTap=field>.5?other:uv;
    barkEdge=smoothstep(.04,.14,abs(field-.5));
    ${barkReliefBegin}
    uv+=barkShift;other+=barkShift;
    float w=step(.5,field);
    vec4 colour=textureGrad(map,barkTap,barkGx,barkGy);
    // Within the handover band both crops are read, and the lighter one (the ridges) wins by a margin, so the edge follows
    // the plates instead of cross-fading through them.
    if(field>.4&&field<.6){
      vec4 a=textureGrad(map,uv,gx1,gy1),b=textureGrad(map,other,gx2,gy2);
      w=smoothstep(.47,.53,field+(dot(b.rgb-a.rgb,vec3(.333)))*1.6);
      colour=mix(a,b,w);
    }
    diffuseColor*=colour;
    #ifdef USE_NORMALMAP
      if(w<=0.||w>=1.)barkMapN=textureGrad(normalMap,w<.5?uv:other,barkGx,barkGy).xyz*2.-1.;
      else barkMapN=mix(textureGrad(normalMap,uv,gx1,gy1).xyz,textureGrad(normalMap,other,gx2,gy2).xyz,w)*2.-1.;
    #endif
    #ifdef USE_ROUGHNESSMAP
      barkRough=textureGrad(roughnessMap,barkTap,barkGx,barkGy).g;
    #endif
    // Tone: slowly up and round the stem (bark weathers in patches), and a shade warmer or colder from tree to tree.
    barkTone=barkNoise(p*vec3(2.1,.55,2.1)+vec3(vBarkSeed.yx,5.)*7.);
    diffuseColor.rgb*=mix(vec3(.93,.94,.93),vec3(1.07,1.06,1.04),barkTone)*mix(vec3(.93,.96,1.02),vec3(1.08,1.02,.93),vBarkAt.w);
    // A spruce's scales: cells of the uv (40 round the trunk's texture, a little taller than wide), their edges dark
    // crevices, each its own shade, the lower lip of each lifted so the light catches it and shadows the one below.
    if(uBarkScales>0.){
      vec2 g=(vMapUv+barkShift)*vec2(40.,27.);
      #ifdef BARK_ROOT
        if(field>.5)g=(vStem.xy+barkShift)*vec2(40.,27.);
      #endif
      // Pushed about, or the cells stood in rows and read as netting.
      g+=(vec2(barkNoise(p*vec3(23.,17.,23.)),barkNoise(p*vec3(19.,15.,19.)+5.))-.5)*1.5;
      float sharp=(1.-smoothstep(5.,10.,length(vViewPosition)))*(1.-smoothstep(.22,.55,length(fwidth(g))))*uBarkScales;
      if(sharp>0.){
        vec2 cell=floor(g),f=g-cell,id=vec2(0.),toward=vec2(0.);float d1=9.,d2=9.;
        for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
          vec2 o=vec2(x,y),c=cell+o;c.x=mod(c.x,40.);
          vec2 h=patchHash(c+vec2(3.7,9.1)),q=o+.1+h*.8-f;float d=dot(q*vec2(1.,.8),q*vec2(1.,.8));
          if(d<d1){d2=d1;d1=d;id=h;toward=q;}else if(d<d2)d2=d;
        }
        float edge=smoothstep(.0,.2,sqrt(d2)-sqrt(d1));
        // Above its middle a scale tucks under the next; below, it stands proud.
        float lip=clamp(toward.y*1.7,-1.,1.);
        vec3 shade=mix(vec3(.8,.82,.84),vec3(1.28,1.08,.9),smoothstep(.2,.95,id.x))*(.86+.3*id.y);
        diffuseColor.rgb*=mix(vec3(1.),shade,sharp);
        barkOpen*=mix(1.,mix(.6,1.,edge),sharp);
        barkMapN.xy+=vec2(-toward.x*.3,-toward.y*.65)*edge*sharp*(.4+.9*id.y);
        barkRough=mix(barkRough,mix(1.,.78,edge*id.y),sharp);
      }
    }
    // A silver birch's foot: rough black bark broken into diamonds, higher on one side.
    if(uBarkLook.y>0.){
      float foot=uBarkLook.y*(1.-smoothstep(.2,1.5,p.y+(barkTone-.5)*1.4));
      if(foot>0.){
        float cells=barkNoise(p*vec3(13.,4.5,13.)+vec3(vBarkSeed,3.))*.65+barkNoise(p*vec3(34.,13.,34.))*.35;
        float black=smoothstep(.45,.6,cells+(foot-.5)*.5-(barkH-.5)*.6)*foot;
        // Black, but the bark's own furrows still show in it.
        float lum=dot(colour.rgb,vec3(.2126,.7152,.0722));
        diffuseColor.rgb=mix(diffuseColor.rgb*(1.-.3*foot),vec3(.016,.014,.012)+lum*vec3(.09,.08,.065)+barkNoise(p*60.)*.012,black);
        barkMapN.xy*=1.+.7*black;barkRough=mix(barkRough,.96,black);
      }
    }
    barkScan=diffuseColor.rgb;
  }
`;

/** After the vertex colour, a snag: weathered silver-brown wood (the bark's scan drawn out long into fibres, split by drying
 * cracks, .22 albedo at most so a torch cannot burn it white), the bark still on over the lower third and up the shaded (+z)
 * side. `flatWood` runs from 1 at the foot to .6 at the top of the bare wood (snags.ts). */
const bareWood = `
  #ifdef BARE_WOOD
  if(vFlatWood>.5){
    vec3 p=vBarkAt.xyz;
    float near=1.-smoothstep(10.,24.,length(vViewPosition)),high=(1.-vFlatWood)/.4;
    float ragged=barkNoise(p*vec3(5.,1.6,5.)+vec3(vBarkSeed,27.))-.5+(barkNoise(p*vec3(17.,6.,17.)+3.)-.5)*.45;
    float shaded=inverseTransformDirection(normalize(vNormal),viewMatrix).z;
    float cover=max(1.-smoothstep(.27,.33,high+ragged*.3),smoothstep(.4,.5,shaded*.55+ragged)*(1.-smoothstep(.62,.7,high+ragged*.25)));
    vec2 st=vMapUv+vBarkSeed,gx=dFdx(vMapUv),gy=dFdy(vMapUv),s1=vec2(2.2,.11),s2=vec2(6.,.42);
    float grain=clamp((dot(textureGrad(map,st*s1,gx*s1,gy*s1).rgb,vec3(1.))+dot(textureGrad(map,st*s2,gx*s2,gy*s2).rgb,vec3(1.)))/.48,.25,1.9);
    // Drying cracks: thin wandering lines up the stem, in lengths.
    // Wandering, or two of them ran the whole stem like seams.
    float line=abs(barkNoise(p*vec3(15.,1.3,15.)+vec3(vBarkSeed,13.)+vec3(barkNoise(p*vec3(2.,3.,2.)+61.)*1.8-.9,0.,0.))-.5);
    float crack=near*(1.-smoothstep(.02,.075,line))*smoothstep(.42,.56,barkNoise(p*vec3(4.,1.5,4.)+vec3(vBarkSeed.yx,41.)));
    float brown=smoothstep(.46,.66,barkNoise(p*vec3(4.,1.2,4.)+vec3(vBarkSeed,33.)));
    // Broad dark streaks up the stem carry the grain to where the fibres are under a pixel.
    float stripe=barkNoise(p*vec3(21.,.55,21.)+vec3(vBarkSeed,51.));
    vec3 wood=mix(vColor.rgb,vColor.rgb*vec3(.96,.72,.52),brown)*(.45+.65*grain)*(.62+.72*stripe);
    // A crack is deep: that is occlusion (and the tilted normal), never a darker colour.
    wood=min(wood,vec3(.22,.2,.17));
    barkOpen*=1.-.8*crack;
    vec3 fibres=vec3(0.,0.,1.);
    #ifdef USE_NORMALMAP
      fibres.xy=(textureGrad(normalMap,st*s1,gx*s1,gy*s1).xy*2.-1.)*vec2(1.5,.2);
    #endif
    barkMapN=mix(fibres+vec3(crack*.8,0.,0.),barkMapN,cover);
    // The wood under the edge of the bark sees less sky.
    barkOpen*=1.-.45*smoothstep(0.,.5,cover)*(1.-step(.5,cover));
    diffuseColor.rgb=mix(wood,barkScan*vec3(1.06,1.,.93),step(.5,cover));
    barkRough=.95;
  }
  #endif
`;

/**
 * After the vertex colour: moss lies on the bark, whatever its own tint. The moss is the floor's own scan, and it
 * takes the bark by height: the furrows and the tops of the roots first, the plates last, full at the contact with the
 * floor and in the lowest 15 cm of the damp side, breaking into separate tufts where it thins out. No soft mask: a tuft is
 * there or it is not, and past where tufts are under a pixel the same share of the surface goes to their mean.
 */
const growth = `
  if(uBarkLook.x>0.){
    vec3 p=vBarkAt.xyz;
    vec3 up=inverseTransformDirection(normalize(vNormal),viewMatrix);
    // North (+z) stays damp: the sun goes round by the south (sky.ts solarDirection).
    float damp=dot(up.xz,vec2(.26,.966))*.5+.5;
    float away=length(vViewPosition);
    float near=1.-smoothstep(9.,18.,away);
    float clump=barkNoise(p*vec3(9.,6.,9.)+2.3);
    float hold=0.;
    if(uBarkLook.x>0.){
      float reach=uBarkLook.x*(.3+1.1*damp*damp);
      float side=smoothstep(.28,.66,damp+(barkNoise(p*vec3(6.,3.,6.)+17.)-.5)*.4);
      float low=1.-clamp((p.y-.15)/max(reach-.15,.1),0.,1.);
      hold=side*(low*low*.75+.75*(1.-smoothstep(.1,.26,p.y)))+smoothstep(.45,.95,up.y)*.4*(1.-smoothstep(.2,.35+reach*.3,p.y));
    }
    // Nothing grows in the mouth of a hollow (tree-parts.ts).
    float bare=1.-smoothstep(.55,.8,vSkyHidden);
    // World gradients before the branches: taken inside one, they would be undefined along its edge.
    vec3 mdx=dFdx(vBarkWorld)/1.5,mdy=dFdy(vBarkWorld)/1.5;
    if(hold>0.){
      // Weighted by the face as it is drawn: the roots are moved to follow the ground, and their old normals smeared the
      // moss down a buttress in long streaks.
      vec3 face=normalize(cross(mdx,mdy)),mw=pow(abs(face),vec3(4.));mw/=mw.x+mw.y+mw.z;mw*=step(vec3(.05),mw);mw/=mw.x+mw.y+mw.z;
      vec3 q=vBarkWorld/1.5,unused,tilt=vec3(0.);
      vec4 scan=vec4(.047,.063,.013,.5);
      #ifdef BARK_MOSS
        scan=mossRead(uMossColor,q,mdx,mdy,mw,unused);
        // The floor's own green (ground-floor.ts), where the ground's cover is on this material.
        #ifdef GROUND_COVER
          scan.rgb=mossTint(scan.rgb,0.);
        #endif
      #endif
      float cover=smoothstep(.1,.9,hold);
      if(near>0.){
        float tuft=barkNoise(p*vec3(15.,12.,15.))*.62+barkNoise(p*41.+7.)*.38;
        float h=hold+((tuft-.5)*1.5+(scan.a-.5)*.45-(barkH-.5)*1.3)*smoothstep(0.,.25,hold);
        cover=mix(cover,smoothstep(.45,.55,h),near);
      }
      barkMossy=cover*bare;
      if(barkMossy>0.){
        float rough=.97;
        #ifdef BARK_MOSS
          rough=mossRead(uMossSurface,q,mdx,mdy,mw,tilt).b;
        #endif
        diffuseColor.rgb=mix(diffuseColor.rgb,scan.rgb,barkMossy);
        barkMapN.xy*=1.-barkMossy;barkTilt=tilt*barkMossy*1.6;
        // Between its own tufts the cushion sees less sky (the occlusion term; the scan's height says where).
        barkRough=mix(barkRough,clamp(rough,.6,1.),barkMossy);barkOpen=mix(barkOpen,clamp(.35+1.1*scan.a,0.,1.),barkMossy);
      }
    }
    // (No lichen spots, no resin: patches made of noise lay on the scan as blotches of paint. The bark is the scan's.)
  }
`;

/** A trunk material's bark, with relief (bark-relief.ts). `perfOn('barkRelief')` is read when the program is built (off: no
 *  relief code at all) and every frame. */
export function varyBark(material: THREE.MeshStandardMaterial, relief: BarkRelief, look: BarkLook = {}) {
  const previous = material.onBeforeCompile;
  // Depth, self-shadow and cavity strength: kept on the material so they can be tuned in a running game.
  const strengths = new THREE.Vector3(relief.depth, relief.shadow ?? .85, relief.cavity ?? 1);
  const growths = new THREE.Vector2(look.moss ?? 0, look.foot ?? 0);
  const scales = { value: look.scales ?? 0 }, bare = !!look.bare, root = !!look.root;
  material.userData.barkRelief = strengths;
  material.userData.barkLook = growths;
  material.userData.barkScales = scales;
  const ground = look.ground;
  const reliefOn = () => perfOn('barkRelief');
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    const on = reliefOn();
    shader.uniforms.uBarkLook = { value: growths };
    shader.uniforms.uBarkScales = scales;
    if (on) {
      shader.uniforms.uBarkHeight = { value: relief.height };
      shader.uniforms.uBarkRelief = { value: strengths };
      shader.uniforms.uBarkOn = { get value() { return perfOn('barkRelief') ? 1 : 0; } };
      shader.uniforms.uBarkLod = { get value() { return perfOn('barkReliefSteps') ? 1 : 0; } };
    }
    if (ground) { shader.uniforms.uMossColor = { value: ground.color }; shader.uniforms.uMossSurface = { value: ground.surface }; }
    shader.vertexShader = (vertexHeader + shader.vertexShader).replace('#include <begin_vertex>', vertexBody).replace('#include <project_vertex>', worldBody);
    if (root) shader.vertexShader = `#define BARK_ROOT\n${shader.vertexShader}`;
    if (bare) shader.vertexShader = `attribute float flatWood;varying float vFlatWood;\n${shader.vertexShader}`.replace(vertexBody, `${vertexBody}\n  vFlatWood=flatWood;`);
    shader.fragmentShader = `${root ? '#define BARK_ROOT\n' : ''}${on ? '#define BARK_RELIEF\n' : ''}${ground ? '#define BARK_MOSS\n' : ''}${textureVariationGLSL}\n${fragmentHeader}${on ? barkReliefGLSL : ''}\n${shader.fragmentShader}`
      .replace('#include <map_fragment>', colourRead)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${bare ? bareWood : ''}${growth}`)
      .replace('#include <roughnessmap_fragment>', THREE.ShaderChunk.roughnessmap_fragment
        .replace('texture2D( roughnessMap, vRoughnessMapUv )', 'vec4(barkRough)'))
      .replace('#include <normal_fragment_maps>', `${THREE.ShaderChunk.normal_fragment_maps
        .replaceAll('texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0', 'barkMapN')}
        normal=normalize(normal+(viewMatrix*vec4(barkTilt,0.)).xyz*.9);`)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n{reflectedLight.indirectDiffuse*=barkOpen;reflectedLight.indirectSpecular*=barkOpen;}');
    // What the model itself shuts out of the sky (the foot's crevices, limbs deep in a crown).
    skyOcclusion(shader);
    if (bare) shader.fragmentShader = `#define BARE_WOOD\nvarying float vFlatWood;\n${shader.fragmentShader}`;
    if (on) shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_fragment_begin>', shadeDirectionalLights(THREE.ShaderChunk.lights_fragment_begin))
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${barkReliefCavity}`);
    useNoiseLattice(shader);
  };
  // The same program for every species (they differ in uniforms only); never the shaders of the depth passes (the shadow
  // maps see the bare trunk).
  material.customProgramCacheKey = () => `silence-bark-v16-${material.vertexColors}${reliefOn() ? '-relief' : ''}${bare ? '-bare' : ''}${root ? '-root' : ''}${ground ? '-moss' : ''}${latticeKey()}`;
}
