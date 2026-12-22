import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { RIVER_EXTENT, waterHeightAt, waterGradeAt, riverProfileGLSL, riverCourseGLSL, channelOffset, surveyHeightAt } from '../../sim/world/world';
import { SKIFF, MOORINGS } from '../../sim/world/field-sites';
import { SURF_RATE, CROSS_SWELL } from '../../sim/world/surf';
import { BRANCHES, BRANCH_NARROW, branchX } from '../../sim/world/world-noise';
import { SUN_ILLUMINANCE } from './sky-model';
import { CLOUD_SHADOW_GLSL, cloudShadowUniforms } from './cloud-map';
import { createSeaStacks } from './sea-stacks';
import { createStrand } from './strand';
import { dryWaterCell, seaCoordinate } from './water-cells';
import { LIGHT_TUNING } from '../../core/light-tuning';
import { onContextLoss } from '../gpu/context-loss';
import { devBuild, perfOn } from '../../core/perf-flags';
import { WORLD_V2 } from '../../sim/world/world-flags';
import { LAKE_CENTER, LAKE_RADII, LAKE_LEVEL, SEA_LEVEL, lakeDistance, coastDistance, coastalGLSL, lakeOutlineGLSL } from '../../sim/world/coastal-geography';

/** Live ripple rings: a footfall each stride, plus the small rings of drops coming back down. */
const RIPPLES=WORLD_V2?12:8;
const WATER_NORMAL_URL='/world/water/water-normal.png',WATER_FOAM_URL='/world/water/water-foam.png';

/** Until the baked textures arrive: a small tile of summed waves, so the first frames are rippled, not glass. Same encoding as the file. */
function fallbackWaterNormal(){
  const size=64,slope=new Float32Array(size*size*3),waves=[[1,2,.9,.3],[3,1,.7,1.9],[2,5,.5,4.1],[6,3,.4,2.7],[4,9,.3,5.2],[11,5,.25,.8]];
  let energy=0;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    let sx=0,sy=0,h=0;
    for(const [kx,ky,a,ph] of waves){const t=(kx*x+ky*y)/size*Math.PI*2+ph,c=Math.cos(t)*a;sx+=c*kx;sy+=c*ky;h+=Math.sin(t)*a;}
    const i=(y*size+x)*3;slope[i]=sx;slope[i+1]=sy;slope[i+2]=h;energy+=sx*sx+sy*sy;
  }
  // The baked tile's RMS slope sits at .28 of full scale; match it so the stand-in is not glass.
  const k=.28*127.5/Math.sqrt(energy/(2*size*size)),data=new Uint8Array(size*size*4);
  for(let i=0;i<size*size;i++){
    data[i*4]=Math.max(0,Math.min(255,127.5+slope[i*3]*k));data[i*4+1]=Math.max(0,Math.min(255,127.5+slope[i*3+1]*k));data[i*4+2]=127.5+slope[i*3+2]*40;data[i*4+3]=255;
  }
  const t=new THREE.DataTexture(data,size,size,THREE.RGBAFormat);configureWaterTexture(t,8);return t;
}
function fallbackWaterFoam(){const t=new THREE.DataTexture(new Uint8Array(4*4),2,2,THREE.RGBAFormat);configureWaterTexture(t,1);return t;}
function configureWaterTexture(t:THREE.Texture,anisotropy:number){
  t.wrapS=t.wrapT=THREE.RepeatWrapping;t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;t.generateMipmaps=true;
  t.anisotropy=anisotropy;t.colorSpace=THREE.NoColorSpace;t.needsUpdate=true;
}

const WATER_GLSL=`
  vec2 waterJump(float n){return fract(sin(vec2(n*12.9898,n*78.233))*43758.5453)*23.;}
  mat2 waterSpin(float n){float a=fract(sin(n*91.7+.3)*4375.85)*6.2832,c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
  // Two copies of a tile, each carried down the channel by the current and faded in and out half a period apart,
  // so that a copy is invisible at the moment it restarts. Normals blend so the amplitude holds at the cross-over.
  // Anti-tiling: each restart puts its copy at a new random offset (and, in world space, a new random turn), and ph shifts
  // the moment of restart from place to place (a smooth noise, metres to tens of metres across). The line where the restart
  // count changes is drawn only by the copy whose weight is zero there, so no seam shows, and at any moment every patch of
  // water shows the tile at its own offset and angle: no repeat lines up across a lake.
  vec2 flowSlope(vec2 ch,float speed,float scale,float stretch,float period,float seed,mat2 rot,float ph){
    float c=uTime/period+seed*.318+ph,pA=fract(c),pB=fract(c+.5),wA=smoothstep(.1,.9,1.-abs(1.-2.*pA)),wB=1.-wA;
    vec2 a=vec2(ch.x,ch.y+speed*pA*period)+waterJump(floor(c)+seed),b=vec2(ch.x,ch.y+speed*pB*period)+waterJump(floor(c+.5)+seed+.37);
    a.y*=stretch;b.y*=stretch;
    vec2 sA=texture2D(tWaterNormal,rot*a*scale).xy*2.-1.,sB=texture2D(tWaterNormal,rot*b*scale).xy*2.-1.;
    vec2 s=(sA*wA+sB*wB)*inversesqrt(wA*wA+wB*wB);
    s=s*rot;s.y*=stretch;return s;
  }
  vec3 flowFoam(vec2 ch,float speed,float scale,float stretch,float period,float seed,float ph){
    float c=uTime/period+seed*.318+ph,pA=fract(c),pB=fract(c+.5),wA=smoothstep(.1,.9,1.-abs(1.-2.*pA)),wB=1.-wA;
    vec2 a=vec2(ch.x,ch.y+speed*pA*period)+waterJump(floor(c)+seed),b=vec2(ch.x,ch.y+speed*pB*period)+waterJump(floor(c+.5)+seed+.37);
    a.y*=stretch;b.y*=stretch;
    return texture2D(tWaterFoam,a*scale).rgb*wA+texture2D(tWaterFoam,b*scale).rgb*wB;
  }
  // The same two crossfaded copies in world space, each carried along a velocity (a flow map): a feature at q is at q + vel*t.
  vec2 flowSlopeW(vec2 p,vec2 vel,float scale,float period,float seed,mat2 rot,float ph){
    float c=uTime/period+seed*.318+ph,pA=fract(c),pB=fract(c+.5),wA=smoothstep(.1,.9,1.-abs(1.-2.*pA)),wB=1.-wA;
    float nA=floor(c)+seed,nB=floor(c+.5)+seed+.37;mat2 rA=rot*waterSpin(nA),rB=rot*waterSpin(nB);
    vec2 a=p-vel*(pA*period)+waterJump(nA),b=p-vel*(pB*period)+waterJump(nB);
    vec2 sA=(texture2D(tWaterNormal,rA*a*scale).xy*2.-1.)*rA,sB=(texture2D(tWaterNormal,rB*b*scale).xy*2.-1.)*rB;
    return (sA*wA+sB*wB)*inversesqrt(wA*wA+wB*wB);
  }
  vec3 flowFoamW(vec2 p,vec2 vel,float scale,float period,float seed,float ph){
    float c=uTime/period+seed*.318+ph,pA=fract(c),pB=fract(c+.5),wA=smoothstep(.1,.9,1.-abs(1.-2.*pA)),wB=1.-wA;
    float nA=floor(c)+seed,nB=floor(c+.5)+seed+.37;
    vec2 a=p-vel*(pA*period)+waterJump(nA),b=p-vel*(pB*period)+waterJump(nB);
    return texture2D(tWaterFoam,waterSpin(nA)*a*scale).rgb*wA+texture2D(tWaterFoam,waterSpin(nB)*b*scale).rgb*wB;
  }`;

// Which way the channel runs on the ground at this pixel, from how the channel coordinates and world position change on screen.
const WATER_FRAME_GLSL=`
        vec2 acrossDir=vec2(1.,0.),alongDir=vec2(0.,1.);
        {
          vec2 dWx=dFdx(vWater.xz),dWy=dFdy(vWater.xz),dCx=dFdx(vChannel),dCy=dFdy(vChannel);
          float det=dCx.x*dCy.y-dCy.x*dCx.y;
          if(abs(det)>1e-12){
            vec2 da=(dWx*dCy.y-dWy*dCx.y)/det,dl=(dWy*dCx.x-dWx*dCy.x)/det;
            float la=length(da),ll=length(dl);
            if(la>1e-5&&ll>1e-5){acrossDir=da/la;alongDir=dl/ll;}
          }
        }`;

// The ripple layers, turned into world-space slopes (bulk in .xy, the finest wrinkles in .zw), in either of two frames:
// channel space (ch: metres across, metres along; the pattern stretched along the current and carried down it), or world space
// with a velocity (a flow map: the pattern carried along vel, unstretched), which is what a lake, the sea and every junction use.
// The periods are short because the current is fast: the pattern slides at most a period's worth before it is crossfaded, and
// across a 1.5 m/s stream whose banks run at half that speed, 1.8 s of drift shears a 4 m wide band by 1.4 m (37%), not more.
const WATER_LAYERS_GLSL=`
  vec4 flowLayers(vec2 ch,float speed,vec2 acrossDir,vec2 alongDir,float farFade,float midFade,float nearFade,float ph){
    vec2 bulk=flowSlope(ch,speed,.17,.6,1.8,0.,mat2(1.,0.,0.,1.),ph)*(.3*farFade),fine=vec2(0.);
    if(uDetail>.5)bulk+=flowSlope(ch,speed*.96,.52,.6,1.4,1.,mat2(.857,.515,-.515,.857),ph*1.37)*(.24*midFade);
    if(uDetail>1.5)fine=flowSlope(ch,speed*1.05,1.6,.6,1.05,2.,mat2(.921,-.391,.391,.921),ph*.71)*(.17*nearFade);
    return vec4(-(acrossDir*bulk.x+alongDir*bulk.y),-(acrossDir*fine.x+alongDir*fine.y));
  }
  // Open water adds a long layer (an 18 m tile, between the others in no whole ratio), which carries the reflection's broad
  // undulation across a lake; the three short ones alone repeated every 5.9 m in a grid that showed at grazing angles.
  vec4 flowLayersW(vec2 p,vec2 vel,float farFade,float midFade,float nearFade,float ph,float large){
    vec2 bulk=flowSlopeW(p,vel,.17,1.8,0.,mat2(1.,0.,0.,1.),ph)*(.3*farFade),fine=vec2(0.);
    if(large>.001)bulk+=flowSlopeW(p,vel*.9,.055,2.7,4.,mat2(.6,.8,-.8,.6),ph*.53)*(.3*large);
    if(uDetail>.5)bulk+=flowSlopeW(p,vel*.96,.52,1.4,1.,mat2(.857,.515,-.515,.857),ph*1.37)*(.24*midFade);
    if(uDetail>1.5)fine=flowSlopeW(p,vel*1.05,1.6,1.05,2.,mat2(.921,-.391,.391,.921),ph*.71)*(.17*nearFade);
    return vec4(-bulk,-fine);
  }`;

/**
 * The rebuilt world's water, one shader for the river, its side channels, the lake and the sea. Every quantity that differs
 * between them (speed and direction of the current, roughness, colour, foam, swell) is a continuous function of position, so
 * where two surfaces meet (a river mouth, a side channel rejoining the stream) both draw the same thing on the line between
 * them and nothing marks it.
 */
const waterV2Main=(branchCount:number)=>`
      void main(){
        ${WATER_FRAME_GLSL}
        vec2 screen=gl_FragCoord.xy/uResolution,p=vWater.xz;
        float lakeEdge=lakeOutline(p),coastEdge=coastDistance(p);
        // Which way is inland, from how the coast's distance changes between neighbouring pixels (it is smooth, so a 2x2 quad's
        // difference is its gradient; two more evaluations of the coast cost the sea 1 ms a frame). Taken before any discard.
        vec2 dpx=dFdx(p),dpy=dFdy(p);float dcx=dFdx(coastEdge),dcy=dFdy(coastEdge),dpd=dpx.x*dpy.y-dpx.y*dpy.x;
        vec2 inland=abs(dpd)>1e-9?vec2(dcx*dpy.y-dpx.y*dcy,dpx.x*dcy-dcx*dpy.x)/dpd:vec2(0.,1.);
        float thickness=max(0.,viewDepth(screen)-vViewDepth);
        // Metres of water under the surface to the ground seen through this pixel (across the surface, which tilts down a
        // stream's steps: measured straight down, water above the eye on a cascade had no depth and vanished), and along the
        // view ray. Points on one ray scale with view depth, so the ground lies thickness/vViewDepth of vEye further on.
        // The lake and the sea are level: their depth is measured straight down. Their ripple slope comes from the vertices, and on
        // the sea's kilometre-wide triangles far out it is aliased into broad bands; tilted by it, the eye's kilometres-long ray
        // put the bed above the surface there and the water went clear in long slivers along the horizon.
        float level=step(1.5,vRibbon);
        float through=thickness/max(vViewDepth,.001),below=max(dot(vEye,normalize(vec3(-vSlope.x*(1.-level),1.,-vSlope.y*(1.-level)))),0.)*through,path=length(vEye)*through;
        // Metres across the bed to the waterline: the depth over how fast it grows from pixel to pixel. A flat sandy shallow
        // and a steep bank then get the same narrow fringe of froth, where a band of depth alone covered the whole flat.
        float bedSlope=max((abs(dFdx(below))+abs(dFdy(below)))/max(length(dpx)+length(dpy),1e-4),.04),shoreDist=below/bedSlope;
        // Surface intersection is determined by the real depth-buffer shoreline.
        if(thickness<.001)discard;
        #ifdef WATER_PROBE
        // The sea's pixel count (createRiver, watch): about one visible pixel in a thousand passes, on a fixed screen pattern.
        if(fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))>.001)discard;
        gl_FragColor=vec4(0.);return;
        #endif
        float river=step(vRibbon,1.5),isLake=step(1.5,vRibbon)*(1.-step(2.5,vRibbon)),isSea=step(2.5,vRibbon);
        // Who draws which pixel. The river owns its channel (the mouth-rounded channel mask) down to the shoreline; the lake and
        // the sea own everything past it, and a little beyond their outlines outside the channel, so a bank that dips under
        // their level is still covered. A pixel goes to exactly one surface: they never double-draw or z-fight.
        float inChannel=0.;
        if(river>.5||isLake>.5&&lakeEdge>0.||isSea>.5&&coastEdge>3.)inChannel=step(mouthRound(streamOffset(p),p),3.5)*step(abs(p.y),${(RIVER_EXTENT-52).toFixed(1)});
        // Where two surfaces meet each reaches 0.6 m past the line and the depth test settles the band between them: on the line
        // both draw the same colour, so whichever is nearer by a hair shows the same thing, and no pixel is left to neither.
        if(river>.5&&(lakeEdge<-.6||coastEdge<2.4||inChannel<.5))discard;
        if(isLake>.5&&(coastEdge<0.||lakeEdge>0.&&(inChannel>.5||lakeEdge>4.)))discard;
        if(isSea>.5&&coastEdge>3.&&(inChannel>.5||coastEdge>12.))discard;
        // Near its mouth the river becomes the water it runs into: 1 at the shoreline, fading out 50 m upstream.
        float mouthSea=river*(1.-smoothstep(3.,50.,coastEdge)),mouthLake=river*(1.-smoothstep(0.,50.,lakeEdge)),mouth=max(mouthSea,mouthLake);
        float broad=max(1.-river,mouth),ocean=max(isSea,mouthSea),seaShare=ocean/max(broad,.001);
        // The current. Speed follows the bed's grade (Manning: v grows as the square root of the slope), from 0.45 m/s in the
        // level reaches by the lake to 1.4 m/s at a 1% grade, 2.1 m/s at 3% and 3 m/s down the cascades, fastest mid-stream and
        // at about half that by the banks. It runs down the channel's own line, worked out here from the course itself, so a side
        // channel and the stream it rejoins agree on it where they meet.
        float vMid=0.,prof=0.,side=0.,cascade=0.;vec2 vel=vec2(0.);
        if(river>.5){
          float sM=(streamCentre(p.y+.6)-streamCentre(p.y-.6))/1.2,dM=abs(p.x-streamCentre(p.y))/sqrt(1.+sM*sM);
          float dB=1e4,rawB=1e4,sB=0.;
          ${branchCount?'branchDistance(p,dB,rawB,sB);':''}
          // A side channel and the stream share their level; the pixel goes to whichever line is nearer (the side channel's
          // distance counted as the ground counts it, BRANCH_NARROW times longer).
          if(vRibbon<.5&&dB<dM-.3)discard;
          if(vRibbon>.5&&dB>dM+.3)discard;
          float grade=abs(streamGrade(p.y));
          vMid=clamp(.45+9.*sqrt(grade),.45,3.);
          // Down the steps of the cascades (grades of 0.15 and more) the stream is white water from bank to bank.
          cascade=smoothstep(.12,.4,grade);
          prof=1.-smoothstep(.4,4.6,dM);
          vel=-normalize(vec2(sM,1.))*vMid*mix(.5,1.,prof);
          if(dB<1e3){
            float wB=smoothstep(-2.,2.,dM-dB),profB=1.-smoothstep(.3,3.,rawB);
            vel=mix(vel,-normalize(vec2(sB,1.))*vMid*.85*mix(.5,1.,profB),wB);prof=mix(prof,profB,wB);
            side=1.-smoothstep(.4,2.4,abs(dM-dB));
          }
        }
        // The lake drifts slowly in the wind; the sea's surface is carried onshore, up the slope of the coast's distance field.
        vec2 onshore=length(inland)>1e-4?normalize(inland):vec2(0.,1.);
        vec2 broadVel=mix(vec2(.07,-.1),onshore*.56,seaShare);
        float shoreWave=3.-coastEdge,breaker=0.,wash=0.,wake=0.,contact=0.;
        vec2 shoreSlope=vec2(0.);
        // The open sea's swell, also as a slope per pixel: the sea's mesh is 26 m a cell along the coast, too coarse for a 40 m
        // swell, which displaced there stood as facets and stood off the river's surface where the two met.
        if(ocean>.001){
          float swell=p.x*.085-p.y*.13+uTime*.82,secondary=p.x*.047+p.y*.11-uTime*.63;
          float swellFade=smoothstep(0.,18.,shoreWave)*(1.-smoothstep(100.,390.,vViewDepth))*ocean;
          shoreSlope=vec2(.085,-.13)*(.52*cos(swell))+vec2(.047,.11)*(.27*cos(secondary));
          shoreSlope*=swellFade;
          // A crest rolls shoreward, breaking over the shelf. The face is steeper than
          // the back. Both the reflected sky and the wash travel with the same crest.
          if(shoreWave<34.&&shoreWave> -12.){
            float crossSea=sin(dot(p,vec2(${CROSS_SWELL.x},${CROSS_SWELL.z}))+uTime*${CROSS_SWELL.rate});
            float split=noise(p*.16+vec2(.13,-.09)*uTime);
            float phase=shoreWave*.71+uTime*${SURF_RATE}+crossSea*${CROSS_SWELL.depth}+split*${CROSS_SWELL.variation};
            float front=sin(phase),rise=cos(phase);
            float shelf=smoothstep(-12.,1.,shoreWave)*(1.-smoothstep(14.,34.,shoreWave))*ocean;
            shoreSlope-=onshore*(.13*rise*(1.+.65*front)*shelf);
            breaker=smoothstep(.55,.995,front-rise*.18)*shelf;
            wash=smoothstep(-.16,.85,front-rise*.77)*shelf;
            float exposure=smoothstep(.13,.74,split*.67+noise(p*.046+uTime*.016)*.48);
            breaker*=exposure;wash*=exposure;
          }
          // The outboard churns where it is mounted. A pair of narrow shoulders
          // fans away from the bow as the boat gains speed and leaves the beach.
          vec2 offset=p-uSkiff.xy;
          if(dot(offset,offset)<16.){
            // The opaque depth reads sky in front of the hull and sees only
            // the dry transom behind it. The hull also shelters adjacent water.
            float beam=.67-.11*smoothstep(.15,1.87,offset.y)-.63*smoothstep(.88,2.44,-offset.y);
            float edge=max(abs(offset.x)-beam,max(offset.y-1.87,-offset.y-2.42));
            edge=min(edge,length(offset-vec2(0.,2.05))-.14);
            contact=1.-smoothstep(0.,.29,edge);
          }
          if(uSkiff.z>0.&&dot(offset,offset)<256.){
            float speed=uSkiff.w,aft=offset.y-2.18;
            float plume=1.-smoothstep(.15,.55+.13*max(0.,aft),abs(offset.x));
            plume*=smoothstep(-.42,.14,aft)*(1.-smoothstep(.4,2.4+speed*8.,aft));
            float wave=offset.y+2.12;
            float bow=1.-smoothstep(.04,.36,abs(abs(offset.x)-.24-wave*.37));
            bow*=smoothstep(.06,1.14,wave)*(1.-smoothstep(2.,11.,wave))*speed;
            wake=clamp(plume+bow,0.,1.)*uSkiff.z;
            shoreSlope+=vec2(sign(offset.x)*bow*.17,sin(aft*13.-uTime*19.)*plume*.25);
          }
        }
        float chSpeed=length(vel);
        vel=mix(vel,broadVel,broad);
        // The river's interior keeps its streaks stretched along the current (channel space); mouths and junctions are drawn
        // in world space, the same on both sides of the line, and blended into the channel's pattern away from it.
        float worldShare=river>.5?max(mouth,side):1.;
        float mid=prof*(1.-broad);
        float nearFade=1.-smoothstep(9.,34.,vViewDepth),midFade=1.-smoothstep(26.,80.,vViewDepth),farFade=1.-smoothstep(50.,150.,vViewDepth);
        vec4 layers=vec4(0.);vec3 fm=vec3(0.);float riff=0.;
        if(worldShare<.999){
          // Restart moments vary along the stream and across it, slowly enough that the current's drift does not shear the pattern.
          float phC=noise(vChannel*vec2(.09,.021)+7.)*1.1;
          layers=flowLayers(vChannel,chSpeed,acrossDir,alongDir,farFade,midFade,nearFade,phC);
          // Foam is carried by the current too, a little slower than the middle of the stream.
          fm=flowFoam(vChannel,chSpeed*.8,.5,.3,2.4,3.,phC);
          // Riffles stand where the bed lifts: fixed in place while the water runs through them.
          riff=texture2D(tWaterFoam,vec2(vChannel.x*.085+.37,vChannel.y*.047)).b;
        }
        if(worldShare>.001){
          // Two independent patterns summed lose amplitude where they cross; dividing by the weights' length keeps it.
          // Restart moments vary over patches 10 to 80 m across.
          float phW=noise(p*.07)*1.6+noise(p*.0131+19.)*1.2;
          vec4 w=flowLayersW(p,vel,farFade,midFade,nearFade,phW,broad*(1.-smoothstep(120.,320.,vViewDepth)));float k=worldShare;
          layers=(layers*(1.-k)+w*k)*inversesqrt((1.-k)*(1.-k)+k*k);
          fm=mix(fm,flowFoamW(p,vel*.8,.5,2.4,3.,phW),k);
          riff=mix(riff,texture2D(tWaterFoam,p*vec2(.085,.047)+.37).b,k);
        }
        // White water: riffles where the bed lifts in a running stream, and over the steep steps of the cascades.
        float running=smoothstep(.5,1.3,vMid);
        float riffle=smoothstep(.5,.84,riff)*(.4+.6*mid)*(1.-broad)*running;
        riffle=max(riffle,smoothstep(.06,.5,abs(vSlope.y))*(1.-broad));
        // A fast stream's surface is broken all over, not only in its riffles: half as rough again down a running middle.
        // Wind lies on open water in patches: glassy calms where the shore reflects whole, and darker rough cat's-paws, drifting
        // with the gusts, tens of metres across. They break up whatever pattern remains and give a wide lake its scale.
        float wind=1.;
        // How much wind there is today (uWind, river.ts update): glassy in still air, broken in a breeze; the sea keeps a swell.
        if(broad>.001){float gust=noise(p*.017+uTime*vec2(.021,.009))*.62+noise(p*.047-uTime*vec2(.012,.03))*.38;wind=mix(1.,mix(.28,1.45,smoothstep(.28,.72,gust))*mix(uWind,max(uWind,.9),ocean),broad);}
        float rough=(.55+.8*riffle+.55*mid*running+.43*ocean)*max(.77*ocean,wind)*mix(.4,1.,smoothstep(0.,.08,below));
        vec2 bulk=layers.xy*rough,fine=layers.zw*rough;
        vec2 detail=bulk+fine,soft=bulk+fine*.3;
        float clumpF=smoothstep(.2,.75,fm.b),pat=max(smoothstep(.2,.9,fm.r)*(.5+.5*clumpF)*.85,fm.g*.9);
        // Rings spread from where the water was broken and are carried downstream.
        float ringFoam=0.,chop=clamp(length(detail)*6.,0.,1.);
        for(int i=0;i<${RIPPLES};i++){
          vec4 r=uRipple[i];if(r.w<=0.)continue;
          // A footfall is a full ring; the few drops that land after it ring a few centimetres wide, and fade with distance.
          float sc=mix(.18,1.,smoothstep(.1,.7,r.w)),age=r.z;
          vec2 d=p-(r.xy+vel*age);
          float l=length(d)+.001,front=(.05+.46*pow(age,.6))*sc,reach=(.03+.045*age)*sc,k=6.283/(.045*sc);
          float env=exp(-pow((l-front)/reach,2.))*exp(-age*(1.5+2.*(1.-sc)))*r.w*(1.-(1.-sc)*smoothstep(5.,18.,vViewDepth));
          vec2 ringSlope=d/l*cos((l-front)*k)*env*.55;detail+=ringSlope;soft+=ringSlope*.7;
          ringFoam+=(exp(-age*4.)*(1.-smoothstep(0.,.1+.22*age,l/sc))*.9+env*.3)*sc;
        }
        detail-=shoreSlope;soft-=shoreSlope*.8;
        vec3 N=normalize(vec3(-vSlope.x+detail.x,1.,-vSlope.y+detail.y));
        float viewAngle=max(dot(normalize(vEye),N),0.);
        float fresnel=.02+.98*pow(1.-viewAngle,5.);
        // The bed's image is bent less where the water is only a film over it.
        vec2 distortion=(vSlope*.5+soft)*.042*(1.+.8*mid*running)*(5./(vViewDepth+5.))*smoothstep(0.,.12,below);
        // Ripples tilt the reflected ray twice as far as the surface. That bends the image by an angle, the same at any distance
        // (only the ripples shrink on screen), and seen at a low angle mostly up and down. It was three times this and grew with
        // distance, and tore the mountains in the lake into noisy shards; real water wobbles a reflection and draws it out
        // downwards. A lake lies calmer than a stream or the sea, so the shore stands nearly whole in it where the wind drops.
        vec2 reflectShift=(vSlope*.4+soft)*vec2(.026,.06)*smoothstep(0.,.03,below)*mix(1.,.6,broad*(1.-ocean));
        // How far the image is drawn out downward: by the ripples' slope (each takes a band of the reflected world, not a point).
        float streak=min(length(soft)*.12,.03)*smoothstep(0.,.03,below);
        vec2 refractUv=clamp(screen+distortion,vec2(.001),vec2(.999));
        if(viewDepth(refractUv)<vViewDepth)refractUv=screen;
        vec3 transmitted=texture2D(tOpaque,refractUv).rgb;
        // Light from the bed: clear mountain water takes red first and keeps green and blue almost alike, so the bed shows through
        // a cool, clean teal (a metre keeps .76/.92/.91 of it in the stream, .74/.91/.90 in the lake) that deepens to the water's
        // own dark blue-green past several metres. Taking blue faster than green (.26/.48 a metre, tried first) turned it olive
        // and murky. Suspended sand in the sea scatters more of all three channels,
        // obscuring the bottom well before the open shelf.
        vec3 absorb=mix(vec3(.28,.085,.095),mix(vec3(.3,.09,.1),vec3(.56,.36,.33),seaShare),broad);
        vec3 absorption=exp(-absorb*min(path+below,24.));
        // Is the sun on the water here? The water knows nothing of the trees' shadows, but the bed under it does: taken as ground
        // of albedo 0.3, the light the bed shows, less the sky's, over the sun's, is how much of the sun gets through. Over deep
        // water, where the bed is lost, a stream is taken as mostly shaded and open water as sunlit. It lights the water's own
        // colour, its foam and its glints, which by the sun's full light glowed in the shade of the wood.
        const vec3 LUM=vec3(.2126,.7152,.0722);
        vec3 sunAt=uSunLight*(max(uSunDirection.y,0.)/3.14159);
        float absL=dot(absorption,LUM),sunVis=clamp((dot(transmitted,LUM)/max(absL,.05)/.3-dot(uSky,LUM))/max(dot(sunAt,LUM),1e-5),0.,1.);
        sunVis=mix(mix(.4,1.,broad),smoothstep(.2,.8,sunVis),smoothstep(.15,.4,absL));
        // A cloud over it (cloud-map.ts) takes the sun from the water's colour, its foam and its glitter, and from the ground seen
        // through it, which the forward pass drew in full sun (the resolve leaves water pixels as they are).
        float overcast=cloudShadow(vWater);
        // Written as what is taken away: exactly 1 with no cloud over it, however dark the night.
        vec3 bedShade=1.-sunAt*(sunVis*(1.-overcast))/max(uSky+sunAt*sunVis,vec3(1e-6));
        transmitted*=bedShade;sunAt*=overcast;
        vec3 light=uSky+sunAt*sunVis;
        vec3 albedo=mix(RIVER_ALBEDO,mix(LAKE_ALBEDO,SEA_ALBEDO,seaShare),broad);
        vec3 underwater=transmitted*absorption+albedo*light*(1.-absorption);
        vec2 reflectUv=clamp(vReflection.xy/vReflection.w+reflectShift,vec2(.001),vec2(.999));
        // Where there is no reflected image (far water) the sky stands in: the haze's colour low down, and a cooler, deeper sky
        // the higher the reflected ray climbs, so ripples still show as they tilt it.
        float rise=reflect(-normalize(vEye),N).y;
        vec3 skyBack=mix(uSky,uSky*vec3(.6,.74,.95),smoothstep(.06,.6,rise));
        vec3 reflection=skyBack;
        float localReflection=uReflectionDetail*(1.-smoothstep(.25,1.2,abs(dot(vec4(vWater,1.),uReflectionPlane))));
        if(localReflection>.001){
          // Five reads down a short vertical band, weighted to the middle: soft streaks, not a mirror, where the water ripples.
          vec3 reflected=texture2D(tDiffuse,reflectUv).rgb*.32;
          reflected+=texture2D(tDiffuse,clamp(reflectUv+vec2(0.,streak*.5),vec2(.001),vec2(.999))).rgb*.22;
          reflected+=texture2D(tDiffuse,clamp(reflectUv-vec2(0.,streak*.5),vec2(.001),vec2(.999))).rgb*.22;
          reflected+=texture2D(tDiffuse,clamp(reflectUv+vec2(0.,streak),vec2(.001),vec2(.999))).rgb*.12;
          reflected+=texture2D(tDiffuse,clamp(reflectUv-vec2(0.,streak),vec2(.001),vec2(.999))).rgb*.12;
          reflection=mix(skyBack,reflectedAtmosphere(reflected,reflectUv,N),localReflection);
        }
        // A broken, moving surface scatters the sky; only near grazing does it approach a reflection.
        // A lake at a grazing angle is mostly its reflection (Fresnel), the sky and the far shore in it; chop takes some of it.
        float seaScatter=ocean*(1.-smoothstep(110.,480.,vViewDepth));
        vec3 result=mix(underwater,reflection,min(fresnel*mix(.75,1.,broad),.96)*(1.-.22*chop)*mix(1.,.61,seaScatter));
        float glint=pow(max(dot(reflect(-uSunDirection,N),normalize(vEye)),0.),180.);
        result+=uSunLight*glint*.04*sunVis*overcast;
        // Where the water thins to nothing over the ground it fades into the ground itself, over the last few centimetres of
        // depth (on a 1:3 bank about 15 cm, on the beach about a metre), so the shoreline is never the pixel staircase where a
        // flat plane cuts the terrain's triangles.
        result=mix(texture2D(tOpaque,screen).rgb*bedShade,result,smoothstep(0.,.045,below));
        // Foam gathers where the water is thinnest (banks, stones), in the riffles, and where something has just broken the surface.
        float shore=(1.-smoothstep(.1,.7,shoreDist))*(1.-smoothstep(.01,.06,below));
        // Scum in pockets along the bank, broken by long gaps: never a drawn line.
        float edgeFoam=shore*smoothstep(.34,.82,pat*(.12+1.2*clumpF))*(.3+.4*smoothstep(0.,.02,below));
        // The water's edge laps: a faint, broken rim of froth that creeps up the bank and back, strongest where the sea's swash
        // runs up a beach. Thin and bright it read as a dashed line drawn along every shore; soft and faint it is only wet froth.
        float lapAt=.15+.35*(.5+.5*sin(uTime*(.9+.6*ocean)+dot(p,vec2(.23,.17))));
        float lap=(1.-smoothstep(lapAt*.15,lapAt,shoreDist))*smoothstep(.002,.012,below)*smoothstep(.45,.9,noise(p*.6+vec2(uTime*.06,uTime*-.04))*.6+pat*.5)*mix(.35,1.,ocean);
        // Wind pushes thin trails of bubbles up the last metre of wet sand.
        // Test the depth at each pixel so the rim also winds round the moorings.
        float runup=(1.-smoothstep(.01,.048+lapAt*.18,below))*ocean;
        float comb=breaker*(.48+.92*pat+.32*clumpF)+wash*(.1+.62*pat)+runup*(.11+pat*1.08)+wake*(.84+pat);
        edgeFoam+=comb*smoothstep(0.,.012,below);
        float riffleFoam=riffle*smoothstep(.45,.95,pat*(.3+.9*clumpF))*.6*smoothstep(.02,.1,below);
        // Flecks and threads of froth ride down the fast middle of a running stream, carried at its speed.
        riffleFoam+=mid*smoothstep(.9,2.,vMid)*smoothstep(.62,.95,pat)*.32*smoothstep(.05,.2,below);
        // Aerated water tumbling down a step: a sheet of froth, streaked and torn by the current, thinning only at its edges.
        // A smooth sheet of it read as snow: torn into streaks and clots by the foam's own pattern, with clear water between.
        riffleFoam=max(riffleFoam,cascade*smoothstep(.22,.7,pat*(.6+.6*clumpF))*(.6+.4*prof)*smoothstep(.02,.1,below));
        float white=clamp((edgeFoam*mix(.55,.92,ocean)+lap*.22+riffleFoam+ringFoam*(.4+.6*pat))*uFoamGain,0.,1.)*(1.-.5*smoothstep(15.,60.,vViewDepth));
        // Foam is a white, rough surface lit like the ground: by the sky, and by the sun where it is open.
        vec3 foamCol=vec3(.62,.66,.65)*(.55+.45*pat)*(light+sunAt*(1.-sunVis)*.56*ocean);
        result=mix(result,foamCol,white*.7)*(1.-.52*contact*(1.-wake));
        gl_FragColor=vec4(result,1.);
      }`;

// Distance from the nearest side channel in reach at this z (d counted as the ground counts it, raw in metres) and its slope dx/dz.
const branchDistanceGLSL=`
  void branchDistance(vec2 p,inout float d,inout float raw,inout float s){
    float z=p.y;
    ${BRANCHES.map((b,i)=>`if(z>${b.z0.toFixed(3)}&&z<${b.z1.toFixed(3)}){float c=streamBranch${i}(z),q=(streamBranch${i}(z+.6)-streamBranch${i}(z-.6))/1.2,r=abs(p.x-c)/sqrt(1.+q*q),e=r*${BRANCH_NARROW.toFixed(2)}+${b.kind==='tributary'?`smoothstep(.84,1.,(z-(${b.z0.toFixed(3)}))/(${(b.z1-b.z0).toFixed(3)}))*34.`:'0.'};if(e<d){d=e;raw=r;s=q;}}`).join('\n    ')}
  }`;

// Albedo of the water body itself (light scattered back up out of the water column), per kind: a deep, clean blue-green, a
// little bluer at sea. Clear deep water sends back only a few per cent. The fixed tints these replace
// (.035/.105/.095 for the lake) were not lit at all and were as bright as the noon sky's own radiance (fog colour .1): the lake
// read as a tiled pool by day and, when the eye opened up at golden hour (exposure 4.7 to 8.4), glowed mint under a sky three
// times dimmer than it.
const WATER_ALBEDO=`
      const vec3 RIVER_ALBEDO=vec3(.009,.022,.026),LAKE_ALBEDO=vec3(.007,.022,.03),SEA_ALBEDO=vec3(.009,.018,.022);`;

/** A shallow, moving surface with a true opaque-scene refraction pass. */
export function createRiver(scene:THREE.Scene, riverX:(z:number)=>number, heightAt:(x:number,z:number)=>number) {
  const rowStep=.5,rows=RIVER_EXTENT*2/rowStep,columns=WORLD_V2?32:24;
  // Extend under BOTH banks: the terrain's depth, not a visible strip edge, trims the water.
  // uv is (metres across the channel, metres along it), so the current can follow any bend.
  const ribbons=[{centre:riverX,half:WORLD_V2?12:8,from:0,to:rows,kind:0},...(WORLD_V2?BRANCHES:[]).map(b=>({centre:(z:number)=>branchX(b,z),half:6.5,from:Math.ceil((b.z0+RIVER_EXTENT)/rowStep),to:Math.floor((b.z1+RIVER_EXTENT)/rowStep),kind:1}))];
  // Both ends of each branch count toward the row total. Sizing the GPU
  // buffers here avoids growing four JS arrays and copying 1.25M entries.
  const direct=perfOn('waterBuffers'),segments=ribbons.reduce((n,r)=>n+r.to-r.from,0);
  const vertices=(segments+ribbons.length)*(columns+1),indicesCount=segments*columns*6;
  const floats=(count:number)=>direct?new Float32Array(count):[] as number[];
  const positions=floats(vertices*3),uv=floats(vertices*2),ribbonKind=floats(vertices);
  const indices=direct?(vertices>=65535?new Uint32Array(indicesCount):new Uint16Array(indicesCount)):[] as number[];
  const base:number[]=[];
  let vertex=0,offset=0;
  for(const r of ribbons){
    base.push(vertex);
    let along=0,px=r.centre(-RIVER_EXTENT+r.from*rowStep),pz=-RIVER_EXTENT+r.from*rowStep;
    for(let j=r.from;j<=r.to;j++){
      const z=-RIVER_EXTENT+j*rowStep,cx=r.centre(z),s=WORLD_V2?(r.centre(z+.25)-r.centre(z-.25))/.5:0,l=Math.hypot(1,s),nx=1/l,nz=-s/l;
      along+=Math.hypot(cx-px,z-pz);px=cx;pz=z;
      for(let i=0;i<=columns;i++){
        const across=(i/columns-.5)*2*r.half,x=cx+across*nx,wz=z+across*nz;
        positions[3*vertex]=x;positions[3*vertex+1]=-wz;positions[3*vertex+2]=0;
        uv[2*vertex]=WORLD_V2?across:x;uv[2*vertex+1]=WORLD_V2?along:wz;ribbonKind[vertex++]=r.kind;
      }
    }
  }
  // Index by row, whichever ribbon a quad belongs to, so one draw range still covers only what is near the player.
  const rowIndexStart=new Int32Array(rows+2);
  for(let j=0;j<=rows;j++){
    rowIndexStart[j]=offset;
    if(j===rows)break;
    ribbons.forEach((r,n)=>{
      if(j<r.from||j>=r.to)return;
      for(let i=0;i<columns;i++){
        const a=base[n]+(j-r.from)*(columns+1)+i,b=a+columns+1;
        indices[offset++]=a;indices[offset++]=b;indices[offset++]=a+1;
        indices[offset++]=a+1;indices[offset++]=b;indices[offset++]=b+1;
      }
    });
  }
  const geometry=new THREE.BufferGeometry();
  const attribute=(data:typeof positions,n:number)=>Array.isArray(data)?new THREE.Float32BufferAttribute(data,n):new THREE.BufferAttribute(data,n);
  geometry.setAttribute('position',attribute(positions,3));
  geometry.setAttribute('uv',attribute(uv,2));geometry.setAttribute('aRibbon',attribute(ribbonKind,1));
  geometry.setIndex(Array.isArray(indices)?indices:new THREE.BufferAttribute(indices,1));
  // The shader derives the stream normal from its grade and ripples. Computing
  // plane normals for 106,359 vertices cost 19 ms in Node and a 1.2 MiB buffer.
  if(!direct)geometry.computeVertexNormals();
  // Baked tiles arrive after the first frames. Until then, a small procedural tile stands in for the normals and foam is off.
  const waterNormal=WORLD_V2?fallbackWaterNormal():null,waterFoam=WORLD_V2?fallbackWaterFoam():null;
  const stream=new Reflector(geometry,{textureWidth:768,textureHeight:768,clipBias:.004,multisample:0,
    shader:{name:'Shallow flowing water',uniforms:{
      tDiffuse:{value:null},color:{value:new THREE.Color()},textureMatrix:{value:new THREE.Matrix4()},
      tOpaque:{value:null},tOpaqueDepth:{value:null},uResolution:{value:new THREE.Vector2()},uInverseProjection:{value:new THREE.Matrix4()},uWorldToSurface:{value:new THREE.Matrix4()},uReflectionPlane:{value:new THREE.Vector4(0,1,0,-waterHeightAt(0))},
      tReflectionDepth:{value:null},uReflectionInverseProjection:{value:new THREE.Matrix4()},uReflectionCameraWorld:{value:new THREE.Matrix4()},uSunScatterColor:{value:new THREE.Color(1,.81,.52)},
      uTime:{value:0},uDarkness:{value:0},uMist:{value:1},uReflectionDetail:{value:0},uReflectionSteps:{value:6},uSky:{value:new THREE.Color(0x879b98)},uSunDirection:{value:new THREE.Vector3(.3,.55,-.7).normalize()},uRipple:{value:Array.from({length:RIPPLES},()=>new THREE.Vector4(0,0,99,0))},
      ...(WORLD_V2?{tWaterNormal:{value:waterNormal},tWaterFoam:{value:waterFoam},uDetail:{value:2},uFoamGain:{value:0},uWind:{value:1},uSunLight:{value:new THREE.Color(1.5,1.35,1.15)},uSkiff:{value:new THREE.Vector4(0,0,0,0)}}:{}),
    },
    vertexShader:`
      uniform mat4 textureMatrix,uWorldToSurface;uniform float uTime;
      varying vec4 vReflection;varying vec3 vWater,vEye;varying float vViewDepth;varying vec2 vSlope;
      ${WORLD_V2?'attribute float aRibbon;varying vec2 vChannel;varying float vRibbon;':''}
      ${riverProfileGLSL}

      void main(){
        vec3 p=position;
        float x=p.x,z=-p.y;
        ${WORLD_V2?'vChannel=uv;vRibbon=aRibbon;':''}
        float a=z*2.1-x*.65+uTime*1.15;
        float b=z*4.7+x*2.3+uTime*1.9;
        float c=z*8.1-x*3.4+uTime*2.6;
        // The small ripples only tilt the normal in the rebuilt world. Displaced, they were sampled on each surface's own grid
        // (half a metre on the river, six on the lake, twenty on the sea), so where two surfaces met they stood at different
        // heights and the line between them showed as a row of gaps.
        p.z=${WORLD_V2?'0.':'sin(a)*.012+sin(b)*.006+sin(c)*.002'};
        float grade=streamGrade(z),level=streamHeight(z);
        ${WORLD_V2?`if(aRibbon>1.5){grade=0.;level=aRibbon>2.5?${SEA_LEVEL.toFixed(4)}:${LAKE_LEVEL.toFixed(4)};}`:''}
        vSlope=vec2(-.65*cos(a)*.012+2.3*cos(b)*.006-3.4*cos(c)*.002,grade+2.1*cos(a)*.012+4.7*cos(b)*.006+8.1*cos(c)*.002);
        // World-space height follows the channel. The reflector itself tracks
        // its local tangent plane without bending or moving the visible stream.
        vec4 world=vec4(x,level+p.z,z,1.);
        vReflection=textureMatrix*uWorldToSurface*world;
        vWater=world.xyz;vEye=cameraPosition-world.xyz;
        vec4 view=viewMatrix*world;vViewDepth=-view.z;gl_Position=projectionMatrix*view;
      }`,
    fragmentShader:`
      uniform sampler2D tDiffuse,tOpaque,tOpaqueDepth,tReflectionDepth;uniform vec2 uResolution;
      uniform mat4 uInverseProjection,uReflectionInverseProjection,uReflectionCameraWorld;uniform vec4 uReflectionPlane;uniform float uTime,uDarkness,uMist,uReflectionDetail,uReflectionSteps;uniform vec3 uSky,uSunDirection,uSunScatterColor;
      varying vec4 vReflection;varying vec3 vWater,vEye;varying float vViewDepth;varying vec2 vSlope;
      ${WORLD_V2?'varying vec2 vChannel;varying float vRibbon;':''}
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
      ${WORLD_V2?`${riverCourseGLSL}
      ${riverProfileGLSL}
      ${coastalGLSL}
      ${lakeOutlineGLSL}
      uniform vec4 uRipple[${RIPPLES}],uSkiff;uniform sampler2D tWaterNormal,tWaterFoam;uniform float uDetail,uFoamGain,uWind;uniform vec3 uSunLight;
      ${WATER_GLSL}`:''}
      ${CLOUD_SHADOW_GLSL}
      float viewDepth(vec2 uv){float d=texture2D(tOpaqueDepth,uv).x;vec4 p=uInverseProjection*vec4(uv*2.-1.,d*2.-1.,1.);return -p.z/p.w;}
      float fogHash(vec3 p){p=fract(p*.3183099+vec3(.1,.2,.3));p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
      float fogNoise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(fogHash(i),fogHash(i+vec3(1,0,0)),f.x),mix(fogHash(i+vec3(0,1,0)),fogHash(i+vec3(1,1,0)),f.x),f.y),mix(mix(fogHash(i+vec3(0,0,1)),fogHash(i+vec3(1,0,1)),f.x),mix(fogHash(i+vec3(0,1,1)),fogHash(i+vec3(1,1,1)),f.x),f.y),f.z);}
      vec3 reflectedAtmosphere(vec3 color,vec2 uv,vec3 normal){
        float d=texture2D(tReflectionDepth,uv).r;
        vec4 view=uReflectionInverseProjection*vec4(uv*2.-1.,d*2.-1.,1.);
        vec3 ray=reflect(-normalize(vEye),normal);float distanceToHit=180.;
        // Nothing near in the reflection: the far pass's mountains, distant shore or sky. Kilometres of air lie between, as in the
        // main view (atmosphere.ts): the lower the reflected ray, the longer its path and the more of the sky's horizon colour.
        if(d>=.99999)color=mix(color,uSky,(1.-smoothstep(0.,.22,ray.y))*.4);
        if(d<.99999&&abs(view.w)>.00001){
          vec3 hit=(uReflectionCameraWorld*vec4(view.xyz/view.w,1.)).xyz;
          vec3 delta=hit-vWater;distanceToHit=min(length(delta),180.);ray=normalize(delta);
        }
        // Only surface → reflected object is integrated here. The ordinary
        // atmosphere pass already handles the camera → water part of the path.
        // Density, wind and altitude falloff match the main forest atmosphere.
        float stepCount=max(uReflectionSteps,1.),stepLength=distanceToHit/stepCount,opticalDepth=0.;
        float cameraDistance=length(vEye);
        for(int i=0;i<6;i++){
          if(float(i)>=uReflectionSteps)break;
          float along=(float(i)+.5)*stepLength;vec3 p=vWater+ray*along;
          float billow=fogNoise((p+vec3(uTime*.10,0.,uTime*.035))*.085);
          // As the main mist (atmosphere.ts): falling off every 14 m of height, and as thick as the hour, the weather and the open
          // water make it (uMist).
          float heightDensity=exp(-max(p.y-1.5,0.)*.07);
          float density=(.017+billow*.034)*uMist*heightDensity*smoothstep(1.5,16.,cameraDistance+along);
          opticalDepth+=density*stepLength;
        }
        float transmission=exp(-opticalDepth),day=1.-uDarkness;
        vec3 scattering=uSky*mix(.72,1.,uDarkness);
        float forwardScatter=.17+1.12*pow(max(dot(ray,uSunDirection),0.),5.);
        // Diffuse canopy visibility is deliberately modest; the main scene's
        // detailed shafts remain in its existing shadow-aware volume pass.
        scattering+=uSunScatterColor*forwardScatter*.20*day*day;
        return color*transmission+scattering*(1.-transmission);
      }
      ${WORLD_V2?`${WATER_ALBEDO}${WATER_LAYERS_GLSL}${branchDistanceGLSL}${waterV2Main(BRANCHES.length)}`:`
      void main(){
        vec2 screen=gl_FragCoord.xy/uResolution;
        float thickness=max(0.,viewDepth(screen)-vViewDepth);
        // Surface intersection is determined by the real depth-buffer shoreline.
        if(thickness<.001)discard;
        vec2 flow=vWater.xz*vec2(1.3,2.8)+vec2(uTime*.04,uTime*.35);
        float n1=noise(flow),n2=noise(flow*2.7+vec2(8.5,uTime*.4));
        vec2 detail=vec2(n1-.5,n2-.5)*.055;
        vec3 N=normalize(vec3(-vSlope.x+detail.x,1.,-vSlope.y+detail.y));
        float viewAngle=max(dot(normalize(vEye),N),0.);
        float fresnel=.022+.978*pow(1.-viewAngle,5.);
        vec2 distortion=(vSlope+detail)*.018*smoothstep(0.,.28,thickness);
        vec2 refractUv=clamp(screen+distortion,vec2(.001),vec2(.999));
        if(viewDepth(refractUv)<vViewDepth)refractUv=screen;
        float depth=min(thickness,4.);
        float overcast=cloudShadow(vWater);
        vec3 transmitted=texture2D(tOpaque,refractUv).rgb*mix(1.,overcast,.6);
        vec3 absorption=exp(-vec3(.54,.31,.22)*depth);
        vec3 waterTint=vec3(.021,.036,.032)*(1.-uDarkness*.97);
        vec3 underwater=transmitted*absorption+waterTint*(1.-absorption);
        vec2 reflectUv=clamp(vReflection.xy/vReflection.w+distortion*.72,vec2(.001),vec2(.999));
        vec3 reflection=uSky;
        float localReflection=uReflectionDetail*(1.-smoothstep(.25,1.2,abs(dot(vec4(vWater,1.),uReflectionPlane))));
        if(localReflection>.001){
          vec3 reflected=texture2D(tDiffuse,reflectUv).rgb;
          reflection=mix(uSky,reflectedAtmosphere(reflected,reflectUv,N),localReflection);
        }
        vec3 result=mix(underwater,reflection,fresnel);
        float glint=pow(max(dot(reflect(-uSunDirection,N),normalize(vEye)),0.),180.);
        result+=vec3(.55,.64,.60)*glint*.11*(1.-uDarkness)*overcast;
        // Tiny foam pockets occur only in the thin band touching submerged gravel.
        float edge=(1.-smoothstep(.02,.15,thickness))*smoothstep(.0,.02,thickness);
        float foam=step(.72,noise(vWater.xz*17.+vec2(0.,uTime*.4)))*edge*.10;
        result=mix(result,vec3(.18,.21,.19)*(1.-uDarkness*.96),foam);
        gl_FragColor=vec4(result,1.);
      }`}`
    }
  });
  stream.rotation.x=-Math.PI/2;stream.position.y=waterHeightAt(0);stream.layers.set(1);stream.name='River surface';stream.frustumCulled=false;
  // The clouds' shadows, shared by reference (the Reflector clones the uniforms it is given).
  Object.assign((stream.material as THREE.ShaderMaterial).uniforms,cloudShadowUniforms);
  // The reflection pass uses the whole forest (layer0), even though the water is
  // isolated on layer1 so that the opaque depth remains available for refraction.
  const reflectionTarget=stream.getRenderTarget();
  reflectionTarget.depthTexture=new THREE.DepthTexture(reflectionTarget.width,reflectionTarget.height,THREE.UnsignedIntType);
  const material=stream.material as THREE.ShaderMaterial;
  material.uniforms.tReflectionDepth.value=reflectionTarget.depthTexture;
  const reflect=stream.onBeforeRender;
  const reflectionPosition=new THREE.Vector3(),reflectionQuaternion=new THREE.Quaternion(),cameraQuaternion=new THREE.Quaternion(),cameraWorldPosition=new THREE.Vector3();
  const reflectionProjection=new THREE.Matrix4(),reflectionSky=new THREE.Color(),reflectionSun=new THREE.Vector3(),reflectionScatter=new THREE.Color();
  const reflectionPlane=new THREE.Plane(new THREE.Vector3(0,1,0),-waterHeightAt(0));
  let reflectionReady=false,reflectionTime=-Infinity,reflectionDarkness=0,reflectedFlashlight=false;
  const colorChanged=(a:THREE.Color,b:THREE.Color)=>Math.abs(a.r-b.r)+Math.abs(a.g-b.g)+Math.abs(a.b-b.b)>.002;
  // Reflections are deliberately allowed to reuse one texture for a short
  // interval when the camera is still. Waves continue animating in the water
  // shader, while the expensive reflected forest render is not repeated at
  // display refresh rate for a static view.
  const reflectionInterval=.032,reflectionMoveEpsilon=.015,reflectionTurnLimit=Math.cos(.0025*.5);
  // While the camera only walks (a few centimetres a frame) the reflection is redrawn at most every REFLECTION_WALK seconds: the
  // water reprojects the last one through the camera it was drawn from (uReflectionCameraWorld), so the parallax a frame of
  // walking leaves is under a pixel of a rippled reflection. A turn past REFLECTION_TURN redraws at once, so no edge of the water
  // ever samples outside the last reflection's view. Redrawn every frame it cost about 2.4 ms by the lake (both passes).
  const REFLECTION_WALK=1/40,reflectionTurnNow=Math.cos(.0175*.5);
  // Two passes into the one reflection target. First the far world (layer 3: the island seen from afar, the far range and the
  // sky) out to the main camera's far plane; then, with only the depth cleared, the near world (layer 0: the ground round the
  // player, trees, props) out to REFLECTION_NEAR, drawn over it. One pass at 240 m left the lake's far shore and every mountain
  // out of the lake; one pass out to 20 km would draw the whole island's forest twice.
  const REFLECTION_NEAR=320,FAR_LAYER=3;
  // The mist over water and its shores, as a share of the wood's (mist-cover.ts: .08 over water, .28 on open land).
  const MIST_OVER_WATER=.2;
  let skyObjects:THREE.Object3D[]|undefined;
  // Has any water reached the screen? The sea's box is in view from everywhere on the island and a river is 'near' at 55 m, so the
  // reflection (the far world, then 2.4 M triangles of the near one) was drawn on every second frame in a forest with no water
  // in sight: 3.7 ms of a 31 ms frame at 2560 x 1440 (work/fable). The water's own shader discards what the land hides, so an
  // occlusion query round each water body's draw answers exactly that, a frame or two late, for the river, the lake and the sea
  // apart: the open sea shows at the horizon through any gap in the wood, but only water within about a metre of the reflection's
  // plane takes the reflection (localReflection in the shader), so the sea counts only where the plane is the sea's or lies at
  // its level (`seaMatters`, see update). And a query only says whether any pixel was drawn: for the sea, whose far water takes the
  // reflection too and shows as a few pixels between the trunks from 200 m inland, the count is taken on a stand-in drawn with the
  // same shader that keeps one visible pixel in a thousand (WATER_PROBE), so the sea counts from a couple of thousand pixels up
  // (a twentieth of a percent of the picture) and a glimpse of it does not. While no water that matters has been drawn for
  // REFLECTION_UNSEEN the reflection is left out; standing at the water (`atWater`) there always is one, so turning round on a
  // shore never meets a lake without its reflection. But with none of the water on screen, or a glimpse of the lake between the
  // trunks (counted as the sea is, by the thousandth pixel: from the clearing 130 m off it was 500 draws and 6 ms of the page's
  // thread on every fourth frame for a few pixels), it is only kept from going stale: redrawn once the view has turned 6 degrees or
  // moved 80 cm since, or after half a second. It carries its own projection, so what the first frames of a turn show is in place.
  // Once the bank hides the water the old two-second tail meant dozens of
  // extra full forest draws. Keep a short grace for gaps between trees.
  const REFLECTION_UNSEEN=perfOn('reflectionTail')?350:2000,REFLECTION_IDLE=.5,idleTurn=Math.cos(6*Math.PI/180*.5),idleMove=.8;
  let atWater=true,seaMatters=true;
  const watch=(()=>{
    // Bodies: 0 the river, 1 the lake, 2 the sea, 3 the lake by its thousandth pixel (more than a glimpse of it).
    const pending:{query:WebGLQuery,body:number}[]=[],spare:WebGLQuery[]=[],seenAt=[-1,-1,-1,-1];let active:{query:WebGLQuery,body:number}|null=null;
    const context=(renderer:THREE.WebGLRenderer)=>renderer.getContext() as WebGL2RenderingContext;
    return {
      /** Reads the answers that have arrived (in order: a later one is never ready before an earlier one). */
      poll(renderer:THREE.WebGLRenderer){
        const gl=context(renderer);if(seenAt[0]<0)seenAt.fill(performance.now());
        while(pending.length&&gl.getQueryParameter(pending[0].query,gl.QUERY_RESULT_AVAILABLE)){
          const {query,body}=pending.shift()!;if(gl.getQueryParameter(query,gl.QUERY_RESULT))seenAt[body]=performance.now();spare.push(query);
        }
      },
      /** Queries belong to the context they were made in: after a loss they are forgotten, never read or deleted. */
      forget(){pending.length=spare.length=0;active=null;},
      begin(renderer:THREE.WebGLRenderer,body:number){
        // A stalled driver must not pile queries up: with thirty unanswered (ten frames of all three bodies; in play they are
        // answered within two or three) the water counts as seen and nothing more is asked.
        if(active||body<0)return;if(pending.length>=30){seenAt.fill(performance.now());return;}
        const gl=context(renderer),query=spare.pop()??gl.createQuery();if(!query)return;
        gl.beginQuery(gl.ANY_SAMPLES_PASSED,query);active={query,body};
      },
      end(renderer:THREE.WebGLRenderer){if(!active)return;context(renderer).endQuery(WebGL2RenderingContext.ANY_SAMPLES_PASSED);pending.push(active);active=null;},
      /** Milliseconds since each body (river, lake, sea) was last seen. */
      ages(){const now=performance.now();return seenAt.map(t=>Math.round(now-t));},
      /** Milliseconds since water that takes the reflection was last known to be on screen (0 before the first answer). */
      unseen(){if(seenAt[0]<0)return 0;return performance.now()-Math.max(seenAt[0],seenAt[1],seaMatters?seenAt[2]:-Infinity);},
      /** The same for more than a glimpse of it. */
      glimpsed(){if(seenAt[0]<0)return 0;return performance.now()-Math.max(seenAt[0],seenAt[3],seaMatters?seenAt[2]:-Infinity);},
      dispose(renderer?:THREE.WebGLRenderer){if(!renderer)return;const gl=context(renderer);for(const query of [...pending.map(p=>p.query),...spare])gl.deleteQuery(query);pending.length=spare.length=0;},
    };
  })();
  let watchRenderer:THREE.WebGLRenderer|undefined,offContextLoss:(()=>void)|undefined;
  // The river learns its renderer from its first draw, so it listens from then on.
  const watching=(renderer:THREE.WebGLRenderer)=>{watchRenderer=renderer;offContextLoss??=onContextLoss(renderer,{lost:()=>watch.forget()});};
  // Dev: __SILENCE__.perf.scene().userData.waterSeen() says why the reflection is or is not being drawn.
  if(devBuild)scene.userData.waterSeen=()=>({atWater,seaMatters,unseenMs:Math.round(watch.unseen()),sinceSeenMs:watch.ages()});
  const reflectWater:typeof stream.onBeforeRender=function(this:THREE.Object3D,renderer,world,camera,geo,mat,group){
    if(devBuild&&world.userData.profileSkipReflection)return;
    const {uniforms}=material;
    if(uniforms.uReflectionDetail.value<.001){reflectionReady=false;return;}
    // No water on screen for a while and none at hand: nothing to reflect into (the shader's sky fallback covers the frame or two
    // before the reflection is back once some is seen again).
    if(perfOn('reflectionSeen')&&!atWater&&watch.unseen()>REFLECTION_UNSEEN&&!(devBuild&&world.userData.profileForceReflection)){reflectionReady=false;uniforms.uReflectionDetail.value=0;return;}
    cameraWorldPosition.setFromMatrixPosition(camera.matrixWorld);
    // Reflector itself skips a surface that faces away from the camera. Keep
    // the cache invalid in that case, and force the water shader to use its
    // sky fallback rather than displaying a stale reflected frame.
    if(reflectionPlane.distanceToPoint(cameraWorldPosition)<0){reflectionReady=false;uniforms.uReflectionDetail.value=0;return;}
    camera.getWorldQuaternion(cameraQuaternion);
    const time=uniforms.uTime.value as number,darkness=uniforms.uDarkness.value as number;
    const flashlight=!!world.userData.flashlight;
    const turnDot=Math.abs(cameraQuaternion.dot(reflectionQuaternion)),turnedNow=turnDot<reflectionTurnNow;
    const cameraChanged=cameraWorldPosition.distanceToSquared(reflectionPosition)>reflectionMoveEpsilon**2||turnDot<reflectionTurnLimit;
    const lightingChanged=Math.abs(darkness-reflectionDarkness)>.002||flashlight!==reflectedFlashlight||colorChanged(uniforms.uSky.value,reflectionSky)||colorChanged(uniforms.uSunScatterColor.value,reflectionScatter)||reflectionSun.distanceToSquared(uniforms.uSunDirection.value)>1e-6;
    if(reflectionReady&&time>=reflectionTime&&time-reflectionTime<reflectionInterval&&!cameraChanged&&!lightingChanged&&!(devBuild&&world.userData.profileForceReflection))return;
    if(perfOn('reflectionWalk')&&reflectionReady&&time>=reflectionTime&&time-reflectionTime<REFLECTION_WALK&&!turnedNow&&!lightingChanged&&!(devBuild&&world.userData.profileForceReflection))return;
    if(perfOn('reflectionIdle')&&reflectionReady&&time>=reflectionTime&&time-reflectionTime<REFLECTION_IDLE&&watch.glimpsed()>REFLECTION_UNSEEN&&turnDot>idleTurn
      &&cameraWorldPosition.distanceToSquared(reflectionPosition)<idleMove**2&&flashlight===reflectedFlashlight&&!(devBuild&&world.userData.profileForceReflection))return;
    const background=world.background;world.background=world.userData.skyColor ?? background;
    const sourceCamera=camera as THREE.PerspectiveCamera;
    const sourceFar=sourceCamera.far,virtual=stream.camera,clearColour=renderer.autoClearColor,autoClear=renderer.autoClear;
    skyObjects??=['HDR sky with drifting clouds','Resolved stellar points'].map(name=>world.getObjectByName(name)).filter((o):o is THREE.Object3D=>!!o);
    const skyShown=skyObjects.map(o=>o.visible);
    const wasVisible=stream.visible;
    try{
      // The far world and the sky, at the main camera's own far plane, without the ground under the sea (terrain.ts reflectionClip).
      virtual.layers.set(FAR_LAYER);
      const clip=world.userData.reflectionClip as {value:number}|undefined;if(clip)clip.value=SEA_LEVEL+.05;
      reflect.call(this,renderer,world,camera,geo,mat,group);
      if(clip)clip.value=-1e9;
      // The near world over it: depth cleared, colour kept, the sky left out (it would cover the far pass from its far depth).
      // The water pass runs with autoClear off, which makes the Reflector clear everything itself; with autoClear on and the
      // colour's clear off, only the depth is cleared.
      if(sourceFar>REFLECTION_NEAR){sourceCamera.far=REFLECTION_NEAR;sourceCamera.updateProjectionMatrix();}
      virtual.layers.set(0);for(const o of skyObjects)o.visible=false;
      renderer.autoClear=true;renderer.autoClearColor=false;stream.visible=wasVisible;
      reflect.call(this,renderer,world,camera,geo,mat,group);
    }finally{
      renderer.autoClear=autoClear;renderer.autoClearColor=clearColour;stream.visible=wasVisible;
      const clipAfter=world.userData.reflectionClip as {value:number}|undefined;if(clipAfter)clipAfter.value=-1e9;
      skyObjects.forEach((o,i)=>{o.visible=skyShown[i];});
      if(sourceFar>REFLECTION_NEAR){sourceCamera.far=sourceFar;sourceCamera.updateProjectionMatrix();}
      world.background=background;
    }
    // Reflector changes its projection for oblique water clipping. Invert the
    // final projection, not the player's unmodified camera matrix.
    uniforms.uReflectionInverseProjection.value.copy(stream.camera.projectionMatrix).invert();
    uniforms.uReflectionCameraWorld.value.copy(stream.camera.matrixWorld);
    reflectionPosition.copy(cameraWorldPosition);reflectionQuaternion.copy(cameraQuaternion);reflectionProjection.copy(camera.projectionMatrix);
    reflectionSky.copy(uniforms.uSky.value);reflectionScatter.copy(uniforms.uSunScatterColor.value);reflectionSun.copy(uniforms.uSunDirection.value);
    reflectionTime=time;reflectionDarkness=darkness;reflectedFlashlight=flashlight;reflectionReady=true;
  };
  // Every water body: the reflection first (it draws the world, and must not be counted), then the count of its own pixels.
  /** A water body's hook: the reflection, then the count of its pixels as `body` (-1: not counted here). */
  const watched=(body:number):typeof stream.onBeforeRender=>(renderer,world,camera,_geo,_mat,group)=>{watching(renderer);watch.poll(renderer);reflectWater.call(stream,renderer,world,camera,geometry,material,group);watch.begin(renderer,body);};
  stream.onBeforeRender=watched(0);stream.onAfterRender=renderer=>watch.end(renderer);
  scene.add(stream);
  // Broad bodies reuse this material and its one reflection target. Their actual
  // shoreline comes from the same geographic mask and opaque depth as terrain.
  function broadSurface(name:string,kind:number,x0:number,x1:number,z0:number,z1:number,nx:number,nz:number){
    const p:number[]=[],u:number[]=[],k:number[]=[],idx:number[]=[];
    // Out to 16 km: the camera now sees the far mountains (far-range.ts), and an edge of the sea at 4 km showed under them.
    const trim=perfOn('coastCull');
    for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){
      let x=THREE.MathUtils.lerp(x0,x1,i/nx),z=THREE.MathUtils.lerp(z0,z1,j/nz);
      if(kind===3){
        // Spend the same vertex budget on the walkable coastline; the distant
        // horizon needs very few vertices. Shore masks are still per fragment.
        x=seaCoordinate(i/nx);z=seaCoordinate(j/nz);
      }
      p.push(x,-z,0);u.push(x,z);k.push(kind);
    }
    for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
      const a=j*(nx+1)+i,b=a+nx+1;
      if(trim&&dryWaterCell(kind===3,u[a*2],u[a*2+1],u[(b+1)*2],u[(b+1)*2+1]))continue;
      idx.push(a,b,a+1,a+1,b,b+1);
    }
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(u,2));g.setAttribute('aRibbon',new THREE.Float32BufferAttribute(k,1));g.setIndex(idx);
    const mesh=new THREE.Mesh(g,material);mesh.rotation.x=-Math.PI/2;mesh.layers.set(1);mesh.frustumCulled=false;mesh.name=name;
    mesh.onBeforeRender=watched(kind===2?1:-1);mesh.onAfterRender=renderer=>watch.end(renderer);
    scene.add(mesh);return mesh;
  }
  const lake=WORLD_V2?broadSurface('Lake — connected alpine watershed',2,LAKE_CENTER.x-LAKE_RADII.x*1.4,LAKE_CENTER.x+LAKE_RADII.x*1.4,LAKE_CENTER.z-LAKE_RADII.z*1.4,LAKE_CENTER.z+LAKE_RADII.z*1.4,52,72):null;
  const sea=WORLD_V2?broadSurface('Open sea — coastal horizon',3,-16000,16000,-16000,16000,80,100):null;
  const stacks=WORLD_V2?createSeaStacks(scene):null;
  const strand=WORLD_V2?createStrand(scene,SKIFF,MOORINGS,perfOn('sparseSurvey')?surveyHeightAt:heightAt):null;
  // The sea's stand-in for the pixel count: the sea's own mesh and shader, cut short after the test against the land (see watch).
  const seaProbe=sea?new THREE.Mesh(sea.geometry,new THREE.ShaderMaterial({name:'Sea pixel count',uniforms:material.uniforms,vertexShader:material.vertexShader,fragmentShader:material.fragmentShader,
    defines:{...material.defines,WATER_PROBE:1},glslVersion:material.glslVersion,side:material.side,colorWrite:false,depthWrite:false,depthTest:false})):null;
  let lastSeaCheck=-Infinity;
  if(seaProbe){
    seaProbe.rotation.x=-Math.PI/2;seaProbe.layers.set(1);seaProbe.frustumCulled=false;seaProbe.name='Sea pixel count';
    seaProbe.onBeforeRender=renderer=>{watching(renderer);watch.poll(renderer);watch.begin(renderer,2);};
    seaProbe.onAfterRender=renderer=>{watch.end(renderer);lastSeaCheck=performance.now();};
    scene.add(seaProbe);
  }
  // The lake's own count, with the same material.
  const lakeProbe=lake&&seaProbe&&perfOn('reflectionIdle')?new THREE.Mesh(lake.geometry,seaProbe.material):null;
  let lastLakeCheck=-Infinity;
  if(lakeProbe){
    lakeProbe.rotation.copy(lake!.rotation);lakeProbe.position.copy(lake!.position);lakeProbe.layers.set(1);lakeProbe.frustumCulled=false;lakeProbe.name='Lake pixel count';
    lakeProbe.onBeforeRender=renderer=>{watching(renderer);watch.poll(renderer);watch.begin(renderer,3);};
    lakeProbe.onAfterRender=renderer=>{watch.end(renderer);lastLakeCheck=performance.now();};
    scene.add(lakeProbe);
  }
  const lakeBounds=new THREE.Box3(new THREE.Vector3(LAKE_CENTER.x-LAKE_RADII.x*1.4,LAKE_LEVEL-.2,LAKE_CENTER.z-LAKE_RADII.z*1.4),new THREE.Vector3(LAKE_CENTER.x+LAKE_RADII.x*1.4,LAKE_LEVEL+.2,LAKE_CENTER.z+LAKE_RADII.z*1.4));
  const seaBounds=new THREE.Box3(new THREE.Vector3(-16000,SEA_LEVEL-.3,-16000),new THREE.Vector3(16000,SEA_LEVEL+.3,16000));
  let lakeNearby=false,seaNearby=false;
  const frustum=new THREE.Frustum(),viewProjection=new THREE.Matrix4();
  const bounds:THREE.Box3[]=[];
  for(let z=-RIVER_EXTENT;z<RIVER_EXTENT;z+=20){
    const xs=[riverX(z),riverX(z+10),riverX(z+20)];
    if(WORLD_V2)for(const b of BRANCHES)if(z+20>=b.z0&&z<=b.z1)xs.push(branchX(b,Math.max(b.z0,z)),branchX(b,Math.min(b.z1,z+10)),branchX(b,Math.min(b.z1,z+20)));
    bounds.push(new THREE.Box3(new THREE.Vector3(Math.min(...xs)-(WORLD_V2?12:8),waterHeightAt(z)-.05,z-(WORLD_V2?6:0)),new THREE.Vector3(Math.max(...xs)+(WORLD_V2?12:8),waterHeightAt(z+20)+.05,z+20+(WORLD_V2?6:0))));
  }
  let nearby=true,rippleCursor=0,lastRipple=0,disposed=false,foamGain=0;
  const ripples=material.uniforms.uRipple.value as THREE.Vector4[];
  const ring=(x:number,z:number,strength:number)=>{ripples[rippleCursor].set(x,z,0,strength);rippleCursor=(rippleCursor+1)%RIPPLES;};
  // The baked tiles load in the background. Until each arrives its stand-in is bound, and the foam fades in once the real one is.
  const loadedTextures:THREE.Texture[]=[];
  if(WORLD_V2){
    const loader=new THREE.TextureLoader();
    const bake=(url:string,uniform:'tWaterNormal'|'tWaterFoam')=>loader.load(url,texture=>{
      if(disposed){texture.dispose();return;}
      configureWaterTexture(texture,Math.min(16,scene.userData.maxAnisotropy??16,scene.userData.graphicsAnisotropy??16));loadedTextures.push(texture);
      (material.uniforms[uniform].value as THREE.Texture|null)?.dispose();material.uniforms[uniform].value=texture;
      if(uniform==='tWaterFoam')foamGain=Math.max(foamGain,.001);
    },undefined,()=>{/* keep the stand-in */});
    bake(WATER_NORMAL_URL,'tWaterNormal');bake(WATER_FOAM_URL,'tWaterFoam');
    // Droplets coming back down ring the surface through this, so the spray module needs no reference to the river.
    scene.userData.waterRing=ring;
  }
  return {
    /** Rings spread from where the water was broken. */
    splash(x:number,z:number,strength:number){ring(x,z,strength);},
    /** `renderer`: allocates a resized reflection now. The water's shader reads its depth before the next reflection is drawn, and three.js
     *  would then give that depth its lasting storage at the old size: every draw into the reflection failed from there on. */
    setQuality(requested=768,detail=2,renderer?:THREE.WebGLRenderer){const size=Math.min(requested,1024);const target=stream.getRenderTarget();if(target.width!==size){target.setSize(size,size);renderer?.initRenderTarget(target);reflectionReady=false;}material.uniforms.uReflectionSteps.value=6;if(WORLD_V2){material.uniforms.uDetail.value=Math.min(detail,2);const af=Math.min(16,scene.userData.maxAnisotropy??16,scene.userData.graphicsAnisotropy??16);for(const key of ['tWaterNormal','tWaterFoam']){const texture=material.uniforms[key].value as THREE.Texture;if(texture.anisotropy!==af){texture.anisotropy=af;texture.needsUpdate=true;}}}},
    bind(color:THREE.Texture,depth:THREE.DepthTexture,resolution:THREE.Vector2,projection:THREE.Matrix4){
      material.uniforms.tOpaque.value=color;material.uniforms.tOpaqueDepth.value=depth;
      material.uniforms.uResolution.value=resolution;material.uniforms.uInverseProjection.value=projection;
    },
    update(time:number,player:THREE.Vector3,darkness:number){
      const lakeNear=WORLD_V2?Math.max(0,lakeDistance(player.x,player.z)):Infinity,seaNear=WORLD_V2?Math.max(0,coastDistance(player.x,player.z)):Infinity;
      const distance=WORLD_V2?channelOffset(player.x,player.z):Math.abs(player.x-riverX(player.z));
      // Reflect the body that matters most from here. A lake or the sea mirrors the land round it from across its whole width
      // (out to 320 m and 260 m away), not only within a few steps of its edge; a river only close by (55 m), and the river's
      // tilted plane wins only when the player stands by it rather than by the lake or the sea.
      const lakeWeight=WORLD_V2?1-THREE.MathUtils.smoothstep(lakeNear,150,320):0,seaWeight=WORLD_V2?1-THREE.MathUtils.smoothstep(seaNear,120,260):0;
      const riverWeight=1-THREE.MathUtils.smoothstep(distance,23,55);
      const nearLake=lakeWeight>0&&lakeWeight>=riverWeight&&lakeWeight>=seaWeight,nearSea=!nearLake&&seaWeight>0&&seaWeight>=riverWeight;
      const grade=nearSea||nearLake?0:waterGradeAt(player.z),intercept=nearSea?SEA_LEVEL:nearLake?LAKE_LEVEL:waterHeightAt(player.z)-grade*player.z;
      stream.rotation.x=-Math.PI/2-Math.atan(grade);stream.position.y=intercept;stream.updateMatrixWorld(true);
      material.uniforms.uWorldToSurface.value.copy(stream.matrixWorld).invert();
      reflectionPlane.normal.set(0,1,-grade).normalize();reflectionPlane.constant=-intercept/Math.sqrt(1+grade*grade);
      material.uniforms.uReflectionPlane.value.set(reflectionPlane.normal.x,reflectionPlane.normal.y,reflectionPlane.normal.z,reflectionPlane.constant);
      material.uniforms.uTime.value=time;material.uniforms.uDarkness.value=darkness;
      strand?.update(player);
      if(WORLD_V2){
        const boat=scene.userData.skiffPosition as THREE.Vector3|undefined;
        material.uniforms.uSkiff.value.set(boat?.x??0,boat?.z??0,boat&&scene.userData.skiffRunning?1:0,THREE.MathUtils.smoothstep(scene.userData.skiffSpeed??0,.1,3));
      }
      if(WORLD_V2&&foamGain>0)material.uniforms.uFoamGain.value=foamGain=Math.min(1,foamGain+Math.min(.1,Math.max(0,time-lastRipple))/1.4);
      for(const r of ripples){r.z+=Math.max(0,time-lastRipple);if(r.z>2.4)r.w=0;}lastRipple=time;
      if(scene.userData.fogColor)material.uniforms.uSky.value.copy(scene.userData.fogColor);
      if(scene.userData.sunScatterColor)material.uniforms.uSunScatterColor.value.copy(scene.userData.sunScatterColor);
      if(scene.userData.sunDirection)material.uniforms.uSunDirection.value.copy(scene.userData.sunDirection);
      // The sun's light at the ground, which lights the water's own colour and its foam (the sky's is uSky).
      if(WORLD_V2&&scene.userData.sunScatterColor)(material.uniforms.uSunLight.value as THREE.Color).copy(scene.userData.sunScatterColor).multiplyScalar(SUN_ILLUMINANCE*LIGHT_TUNING.sun);
      nearby=distance<110&&Math.abs(player.z)<RIVER_EXTENT+110;lakeNearby=lakeNear<450;seaNearby=seaNear<1000;
      // Within thirty metres of any water its reflection is kept whether or not the water is in view (see `watch`).
      atWater=distance<30||lakeNear<30||seaNear<30;
      seaMatters=nearSea||Math.abs((nearLake?LAKE_LEVEL:waterHeightAt(player.z))-SEA_LEVEL)<2;
      material.uniforms.uReflectionDetail.value=Math.max(lakeWeight,seaWeight,riverWeight);
      // The mist the reflected light crosses: the hour's and the weather's (sky.ts), as thin as it lies over water (mist-cover.ts).
      if(WORLD_V2)material.uniforms.uMist.value=((scene.userData.fogDensity as number|undefined)??1)*MIST_OVER_WATER;
      // The wind over open water. Mountain air is still at night and in the early morning (mist forms in it, and a lake goes
      // glassy and mirrors the land), stirs once the sun is well up and blows hardest under a high sun. Where the mist's
      // weather is thick (sim/world/weather.ts) the air is stiller still. 0.15 is a glassy calm, 1.1 a fresh breeze.
      if(WORLD_V2){
        const sunUp=Math.max(0,(scene.userData.solarElevation as number|undefined)??0),afternoon=THREE.MathUtils.smoothstep(sunUp,.3,.8);
        const weather=(scene.userData.mistWeather as number|undefined)??1;
        material.uniforms.uWind.value=THREE.MathUtils.clamp(.18+.9*afternoon-(weather-1)*.35,.15,1.1);
      }
      // Keep a long continuous stream without submitting its entire kilometre
      // to either rasterisation or the reflection pass on every frame.
      const first=Math.min(rows,Math.max(0,Math.floor((player.z-135+RIVER_EXTENT)/rowStep)));
      const last=Math.max(0,Math.min(rows,Math.ceil((player.z+135+RIVER_EXTENT)/rowStep)));
      geometry.setDrawRange(rowIndexStart[first],Math.max(0,rowIndexStart[last]-rowIndexStart[first]));
    },
    prepare(camera:THREE.PerspectiveCamera){
      camera.updateMatrixWorld();
      if(reflectionReady&&!reflectionProjection.equals(camera.projectionMatrix)){
        // Sprint eases FOV every frame. The saved reflection carries its own
        // projection, so sub-pixel changes can use the normal walk cadence.
        const old=reflectionProjection.elements,next=camera.projectionMatrix.elements;
        if(!perfOn('reflectionFov')||Math.abs(old[0]-next[0])>.001||Math.abs(old[5]-next[5])>.001||old[10]!==next[10]||old[14]!==next[14])reflectionReady=false;
      }
      viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);frustum.setFromProjectionMatrix(viewProjection);
      stream.visible=nearby&&bounds.some(box=>frustum.intersectsBox(box)&&Math.abs((box.min.z+box.max.z)*.5-camera.position.z)<115);
      if(lake)lake.visible=lakeNearby&&frustum.intersectsBox(lakeBounds);
      if(sea)sea.visible=seaNearby&&frustum.intersectsBox(seaBounds);
      if(lakeProbe)lakeProbe.visible=!!lake?.visible&&performance.now()-lastLakeCheck>=120;
      if(seaProbe){
        // Beside the shore the reflection is mandatory. Inland it often belongs to
        // a lake or stream. Keep a recent answer for crossing those boundaries
        // without redrawing the entire sea probe each frame to get it.
        seaProbe.visible=!!sea?.visible&&perfOn('reflectionSeen')&&(!perfOn('coastCull')||(!atWater&&seaMatters)||performance.now()-lastSeaCheck>=200);
      }
    },
    get visible(){return stream.visible||!!lake?.visible||!!sea?.visible;},
    /** Draws the reflection before the water pass does, with the renderer set as that pass will draw. Drawn from inside the pass (a
     * water body's onBeforeRender, which still finds it fresh) it was a render inside a render, and three.js keeps a separate light
     * state per nesting depth: each material both pictures share was looked up again on every switch between them (312 materials
     * on each of the reflection's frames, 22 lookups a frame at the cabin, seed 7741). */
    reflect(renderer:THREE.WebGLRenderer,camera:THREE.Camera){
      if(!perfOn('flatReflection')||!this.visible)return;
      watchRenderer=renderer;watch.poll(renderer);reflectWater.call(stream,renderer,scene,camera,geometry,material,undefined as unknown as THREE.Group);
    },
    get reflectionPlane(){return reflectionPlane;},
    dispose(){
      disposed=true;offContextLoss?.();watch.dispose(watchRenderer);scene.remove(stream);stream.dispose();geometry.dispose();
      stacks?.dispose();
      strand?.dispose();
      for(const body of [lake,sea])if(body){scene.remove(body);body.geometry.dispose();}
      if(lakeProbe)scene.remove(lakeProbe);
      if(seaProbe){scene.remove(seaProbe);(seaProbe.material as THREE.Material).dispose();}
      if(WORLD_V2){waterNormal?.dispose();waterFoam?.dispose();for(const t of loadedTextures)t.dispose();if(scene.userData.waterRing===ring)delete scene.userData.waterRing;}
    }
  };
}
