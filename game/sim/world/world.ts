/** Shared deterministic geography. Metres, with the original clearing at (0, 0). */
export const WORLD_RADIUS = 600;
export const WORLD_EXTENT = 768;
export const RIVER_EXTENT = WORLD_V2 ? 600 : 470;
import { createSparseGround } from './sparse-ground';
export const TERRAIN_CHUNK = 32;
export const TERRAIN_SEGMENTS = 48;
export const TERRAIN_STEP = TERRAIN_CHUNK / TERRAIN_SEGMENTS;

import { OUTLET_Z, hash, smooth, noise, fbm, pathX, riverX, roadZ, roadFoot, roadLowerBound, warped, rockMask, COURSE, RIVER_BASE, ROAD_BASE, waterHeightAt, channelOffset, channelShape, channelBranch, courseGLSL, type RoadFoot } from './world-noise';
import { roadGradeAt } from './road-grade';
import { roadGap } from './road-geometry';
import { landform } from './world-landform';
import { lairExclusion, lairGround } from './lair';
import { mountainCrest } from './mountain-crest';
import { WORLD_V2 } from './world-flags';
import { broadWaterLevelAt, mouthRound, coastDistance, coastZ, lakeDistance, lakeOutline, LAKE_CENTER, beachWidth, coastalGLSL, mountainFoot } from './coastal-geography';
import { groveHeathAt } from './stands';
import { ROAD } from './road-profile';
import { ROAD_CROSSING, BRIDGE_HALF_SPAN, GROUND_PADS, POI_PLACEMENTS, ROAD_ENDS, SCATTER_PLACEMENTS, HIDE_PLACEMENTS, TRAIL_LINES, MAIN_TRAIL_BOUNDS, FORDS, placeLocal } from './world-layout';
import { caseSite } from '../run/field-cases';
import { FITTINGS } from './field-sites';
export { hash, smooth, noise, pathX, riverX, roadZ, channelOffset };
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
export const pathWidth=(z:number)=>.34+noise(z*.055,43)*.55+noise(z*.23,81)*.14;
export const branchPathWidth=(x:number,z:number)=>.42+noise(x*.075+19,z*.075)*.65+noise(x*.3,z*.3+91)*.16;
export const pathDistance=(x:number,z:number)=>Math.abs(x-pathX(z))/Math.sqrt(1+(pathX(z+.5)-pathX(z-.5))**2);
// The stream descends towards -Z. A continuous 0.39–1.12% grade avoids a
// perfectly level canal without introducing uphill flow or detached pools.
export { waterHeightAt };
export const waterGradeAt=(z:number)=>{
  if(!WORLD_V2)return .0075+(.4/110)*Math.cos((z+35)/110);
  if(z < OUTLET_Z)return 0;
  if(z < -45){const length=-45-OUTLET_Z,t=(z-OUTLET_Z)/length;return 5.8*6*t*(1-t)/length;}
  if(z<=245)return 0;
  let grade=.018+.001*(z-245);
  for(const [a,b,h] of [[310, 319, 2.4], [356, 364, 3.2], [403, 411, 4.5], [451, 458, 6], [500, 508, 9], [546, 558, 12]]){const t=Math.max(0,Math.min(1,(z-a)/(b-a)));grade+=h*6*t*(1-t)/(b-a);}
  return grade;
};
export const riverProfileGLSL=WORLD_V2?`
  float streamHeight(float z){if(z< -45.)return -5.2+5.8*smoothstep(${OUTLET_Z.toFixed(1)},-45.,z);if(z<=245.)return .6;float d=z-245.;return .6+.0005*d*d+.018*d+2.4*smoothstep(310.,319.,z)+3.2*smoothstep(356.,364.,z)+4.5*smoothstep(403.,411.,z)+6.0*smoothstep(451.,458.,z)+9.0*smoothstep(500.,508.,z)+12.0*smoothstep(546.,558.,z);}
  float streamGrade(float z){if(z< ${OUTLET_Z.toFixed(1)})return 0.;if(z< -45.){float len=${(-45-OUTLET_Z).toFixed(1)},t=(z - ${OUTLET_Z.toFixed(1)})/len;return 5.8*6.*t*(1.-t)/len;}if(z<=245.)return 0.;float grade=.018+.001*(z-245.);{float t=clamp((z-310.)/9.,0.,1.);grade+=2.4*6.*t*(1.-t)/9.;}{float t=clamp((z-356.)/8.,0.,1.);grade+=3.2*6.*t*(1.-t)/8.;}{float t=clamp((z-403.)/8.,0.,1.);grade+=4.5*6.*t*(1.-t)/8.;}{float t=clamp((z-451.)/7.,0.,1.);grade+=6.0*6.*t*(1.-t)/7.;}{float t=clamp((z-500.)/8.,0.,1.);grade+=9.0*6.*t*(1.-t)/8.;}{float t=clamp((z-546.)/12.,0.,1.);grade+=12.0*6.*t*(1.-t)/12.;}return grade;}
`:`
  float streamHeight(float z){return -1.17+.0075*(z+35.)+.4*sin((z+35.)/110.);}
  float streamGrade(float z){return .0075+(.4/110.)*cos((z+35.)/110.);}
`;
export const riverPresence=(z:number)=>1-smooth(Math.abs(z),RIVER_EXTENT-52,RIVER_EXTENT-8);
export const trailPresence=(x:number,z:number)=>WORLD_V2? smooth(z,MAIN_TRAIL_BOUNDS.south,MAIN_TRAIL_BOUNDS.south+8)*(1-smooth(z,MAIN_TRAIL_BOUNDS.north-8,MAIN_TRAIL_BOUNDS.north)):1-smooth(Math.hypot(x,z),428,446);
// A plane across each portal cuts the asphalt and its banks off at the
// headwall. An x limit would clip the outside of an inward bend as well.
const mouths=ROAD_ENDS.map(e=>({x:e.x,z:e.z,tx:Math.sin(e.yaw),tz:Math.cos(e.yaw)}));
const roadFootScratch:RoadFoot={x:0,z:0,u:0,across:0};
export function roadDistance(x:number,z:number){
  if(WORLD_V2&&toMouth(x,z)<0){
    // End the distant road texture and surface sounds at the same portals.
    const e=mouths[x>=0?0:1];
    return Math.hypot(x-e.x,z-e.z);
  }
  return roadGap(x,z,24);
}
function toMouth(x:number,z:number){
  const e=mouths[x>=0?0:1];
  return (x-e.x)*e.tx+(z-e.z)*e.tz;
}
export const roadPresence=(x:number,z:number)=>WORLD_V2?smooth(toMouth(x,z),-2.5,.5):trailPresence(x,z);
const mouthGLSL=mouths.map(e=>`vec4(${e.x.toFixed(5)},${e.z.toFixed(5)},${e.tx.toFixed(8)},${e.tz.toFixed(8)})`);
// --- rebuilt world: trails, pads and rock, all sampled from the same data everywhere -------------
const trailCells=new Map<string,number[]>();const trailSegments:number[]=[];
const trailOwner:[number,number][]=[];
if(WORLD_V2)for(const [li,line] of TRAIL_LINES.entries())for(let k=0;k<line.length-1;k++){
  const [x0,z0]=line[k],[x1,z1]=line[k+1],index=trailSegments.length;trailSegments.push(x0,z0,x1,z1);trailOwner.push([li,k]);
  for(let cx=Math.floor((Math.min(x0,x1)-6)/12);cx<=Math.floor((Math.max(x0,x1)+6)/12);cx++)for(let cz=Math.floor((Math.min(z0,z1)-6)/12);cz<=Math.floor((Math.max(z0,z1)+6)/12);cz++){
    const key=`${cx},${cz}`;let bucket=trailCells.get(key);if(!bucket){bucket=[];trailCells.set(key,bucket);}bucket.push(index);
  }
}
let nearestTrailSegment=-1,nearestTrailT=0,junctionSum=0,junctionWeight=0,otherTrail=Infinity;
export function trailDistanceV2(x:number,z:number,junction=false){
  if(junction){junctionSum=0;junctionWeight=0;otherTrail=Infinity;}
  const bucket=trailCells.get(`${Math.floor(x/12)},${Math.floor(z/12)}`);if(!bucket)return Infinity;
  let best=Infinity;
  for(const i of bucket){
    const ax=trailSegments[i],az=trailSegments[i+1],dx=trailSegments[i+2]-ax,dz=trailSegments[i+3]-az,t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)));
    const d=Math.hypot(x-ax-dx*t,z-az-dz*t);
    // Two different lines can cross at different grades. Remember how
    // close the second one is so we can feather the join on both sides.
    if(junction&&d<5.5){
      trailGrade??=buildTrailGrade();
      const [line,k]=trailOwner[i/4],g=trailGrade[line],w=(5.5-d)**2;
      if(best<5.5&&trailOwner[nearestTrailSegment][0]!==line)otherTrail=Math.min(otherTrail,Math.max(d,best));
      junctionSum+=w*mix(g[k],g[k+1],t);junctionWeight+=w;
    }
    if(d<best){best=d;nearestTrailSegment=i/4;nearestTrailT=t;}
  }
  return best;
}
/** The height a footpath has been worn to: its line of ground, smoothed and never steeper than a person will walk. */
let trailGrade:Float32Array[]|undefined;
function buildTrailGrade(){
  return TRAIL_LINES.map(line=>{
    // Where a path meets the road it is graded to the road's own level: the road may stand on an embankment or lie in a cutting.
    const n=line.length,raw=Float32Array.from(line,([x,z])=>{
      const land=landform(x,z,Math.hypot(x,z));
      if(roadLowerBound(x,z)>26)return land;
      const foot=roadFoot(x,z,roadFootScratch),w=(1-smooth(Math.abs(foot.across),ROAD.level+1,26))*roadPresence(x,z);
      return w>0?mix(land,roadGradeAt(foot.u),w):land;
    });
    let out=raw;
    for(let pass=0;pass<4;pass++){const next=out.slice();for(let i=1;i<n-1;i++)next[i]=(out[i-1]+out[i]*2+out[i+1])/4;out=next;}
    const run=(i:number)=>Math.hypot(line[i][0]-line[i-1][0],line[i][1]-line[i-1][1]);
    for(let i=1;i<n;i++){const m=run(i)*.42;out[i]=Math.max(out[i-1]-m,Math.min(out[i-1]+m,out[i]));}
    for(let i=n-1;i>0;i--){const m=run(i)*.42;out[i-1]=Math.max(out[i]-m,Math.min(out[i]+m,out[i-1]));}
    return out;
  });
}
const PADS=[...GROUND_PADS.map(p=>({x:p.x,z:p.z,radius:p.radius,falloff:p.falloff,rise:0,reach:p.radius+p.falloff,level:p.level as number|undefined,small:true,fixed:p.level!==undefined})),
  ...POI_PLACEMENTS.filter(p=>p.pad).map(p=>({x:p.x,z:p.z,radius:p.pad!.radius,falloff:p.pad!.falloff,rise:p.pad!.rise??0,reach:p.pad!.radius+p.pad!.falloff,level:p.pad!.level,small:false,fixed:p.pad!.fixed??false}))];
const FOOTPRINTS=POI_PLACEMENTS.filter(p=>p.footprint).map(p=>{
  const [x,z]=placeLocal(p,p.footprint!.cx,p.footprint!.cz);
  return {x,z,hx:p.footprint!.hx,hz:p.footprint!.hz,c:Math.cos(p.yaw),s:Math.sin(p.yaw),reach:Math.hypot(p.footprint!.hx,p.footprint!.hz)};
});
const CLEARINGS=POI_PLACEMENTS.filter(p=>p.clearing).map(p=>({x:p.x,z:p.z,r:p.clearing!}));
/** Metres outside the object's real rectangle; negative inside it. Buildings have corners, so the grass must too. */
function footprintDistance(f:typeof FOOTPRINTS[number],x:number,z:number){
  const dx=x-f.x,dz=z-f.z,lx=Math.abs(dx*f.c-dz*f.s)-f.hx,lz=Math.abs(dx*f.s+dz*f.c)-f.hz;
  return Math.hypot(Math.max(lx,0),Math.max(lz,0))+Math.min(Math.max(lx,lz),0);
}
/** The dune grasses can grow through soft exclusion, so also treat the pump and cases as solid ground cover obstructions. */
export function structureClearance(x:number,z:number){
  let d=nearestFootprint(x,z);
  if(d>4||!WORLD_V2)return d;
  for(const item of obstacleCells.get(`${Math.floor(x/16)},${Math.floor(z/16)}`)??[]){
    if(item.equipment)d=Math.min(d,Math.hypot(item.x-x,item.z-z)-item.r);
  }
  return d;
}
function nearestFootprint(x:number,z:number){
  let best=Infinity;
  for(const f of FOOTPRINTS)if(Math.abs(x-f.x)<f.reach+9&&Math.abs(z-f.z)<f.reach+9)best=Math.min(best,footprintDistance(f,x,z));
  return best;
}
const OBSTACLE_RADIUS:Record<string,number>={bench:1.9,wall:2.7,wall_gap:2.7,effigy:1.5,rock_a:6,rock_b:6,rock_c:6,rock_d:6,deerstand:2,pole:.9,drum:.6,crate:.7,tire:.7,roadsign:1.35,canline:4.2,fence:2.8,guardrail:4.6,guardrail_end:4.6,guardrail_endr:4.6,outhouse:1.6,picnic_table:1.8,totem:1.6,wheelbarrow:1.2,firewood:1.5,sawhorse:1.6,pallet:1,chair:.9};
const obstacleCells=new Map<string,{x:number;z:number;r:number;equipment:boolean}[]>();
function indexObstacle({x,z}:{x:number;z:number},r:number,equipment=false){
  const reach=equipment?r+.5:r;
  for(let cx=Math.floor((x-reach)/16);cx<=Math.floor((x+reach)/16);cx++)for(let cz=Math.floor((z-reach)/16);cz<=Math.floor((z+reach)/16);cz++){
    const key=`${cx},${cz}`;let bucket=obstacleCells.get(key);if(!bucket){bucket=[];obstacleCells.set(key,bucket);}bucket.push({x,z,r,equipment});
  }
}
if(WORLD_V2){
  // The fragments at the foot of the mine use the same models as the large
  // outcrops. Their local clearings leave grass between the smaller stones.
  for(const s of SCATTER_PLACEMENTS)indexObstacle(s,s.clearing??OBSTACLE_RADIUS[s.asset]??1);
  // A hide without its model yet is not in the scatter, but the woods keep off it all the same.
  for(const h of HIDE_PLACEMENTS)indexObstacle(h,h.clearing!);
  for(const p of POI_PLACEMENTS){const spot=caseSite(p);if(spot)indexObstacle(spot,.51,true);}
  indexObstacle(FITTINGS.pump,.81,true);
}
/** Trees and plants stay off paths, building pads and rock. */
function exclusionV2(x:number,z:number){
  const width=branchPathWidth(x,z);
  let v=1-smooth(trailDistanceV2(x,z),width*.6,width+.85);
  // Grass grows right up to the walls. Trees only stand back a few metres, so the forest closes around a place.
  const wall=nearestFootprint(x,z);
  if(wall<7)v=Math.max(v,1-smooth(wall,.05,.9),.62*(1-smooth(wall,3,6.5)));
  for(const c of CLEARINGS){const d=Math.hypot(x-c.x,z-c.z);if(d<c.r+2)v=Math.max(v,.62*(1-smooth(d,c.r-2,c.r+2)));}
  for(const o of obstacleCells.get(`${Math.floor(x/16)},${Math.floor(z/16)}`)??[]){const d=Math.hypot(x-o.x,z-o.z);if(d<o.r+.5)v=1;}
  return v;
}
/** South of the mountains' foot and short of the side ranges the land never reaches 44 m (the forest floor tops out near 21 m,
 * dunes and the lake's shore lower), so what only matters above that needs no landform(), which costs 4 us a call. */
const belowMountains=(x:number,z:number)=>WORLD_V2&&z<=mountainFoot(x)-66&&Math.abs(x)<400;
/** `beach` false leaves the sea's shore out: trees keep 18 m off the sand, but turf and heath grow right up to it (ecology.ts). */
export function vegetationExclusion(x:number,z:number,beach=true){
  const presence=trailPresence(x,z);
  const base=Math.max((1-smooth(pathDistance(x,z),pathWidth(z)*.6,pathWidth(z)+.7))*presence,
    (1-smooth(WORLD_V2?mouthRound(channelShape(x,z),x,z):Math.abs(x-riverX(z)),4.1,6.8))*riverPresence(z),
    WORLD_V2?(1-smooth(roadDistance(x,z),ROAD.clearFrom,ROAD.clearTo))*smooth(toMouth(x,z)+ROAD.half,-2.5,.5):(1-smooth(Math.abs(z-roadZ(x)),1.25,2.65))*roadPresence(x,z));
  return WORLD_V2?Math.max(base,lairExclusion(x,z),exclusionV2(x,z),1-smooth(lakeOutline(x,z),3,13),beach?1-smooth(coastDistance(x,z),beachWidth(x,z),beachWidth(x,z)+18):0,belowMountains(x,z)?0:smooth(landform(x,z),90,138)):base;
}
/** The rendered ground: [worn earth 0..1, exposed rock 0..1]. */
export function groundMasks(x:number,z:number):[number,number]{
  const width=branchPathWidth(x,z), edge=(noise(x*1.4,z*1.4)-.5)*.22;
  let worn=(1-smooth(trailDistanceV2(x,z)+edge,width*.25,width+.4))*(.8+.18*noise(x*.24,z*.24));
  // Bare, trodden ground right against whatever people kept walking around, broken up so it has no outline.
  const wall=nearestFootprint(x,z);
  if(wall<4)worn=Math.max(worn,(1-smooth(wall,.2,3.4))*(.25+.75*noise(x*.42+5,z*.42)));
  const [u,v]=warped(x,z);
  let rock=rockMask(u,v);
  if(MINE&&Math.abs(x-MINE.x)<10&&Math.abs(z-MINE.z)<10){
    // Crushed stone under the sleepers, feathering out beyond the buffer stop.
    // Paint the existing gravel layer so footsteps and rail heights stay flush.
    const dx=x-MINE.x,dz=z-MINE.z,c=Math.cos(MINE.yaw),s=Math.sin(MINE.yaw);
    const across=dx*c-dz*s,end=Math.max(0,Math.abs(dx*s+dz*c-1)-6.53);
    const bed=1-smooth(Math.hypot(across,end)+edge*1.72,.8,1.94);
    rock=Math.max(rock,bed);
    worn=Math.max(worn,bed*.78);
  }
  return [worn,rock];
}
// The mine is driven into a hillside: a horseshoe of ground rises around its yard and runs on behind the rock.
const MINE=POI_PLACEMENTS.find(p=>p.id==='mine');
function mineHill(x:number,z:number){
  if(!MINE)return 0;
  const dx=x-MINE.x,dz=z-MINE.z;
  if(Math.abs(dx)>58||Math.abs(dz)>58)return 0;
  const c=Math.cos(MINE.yaw),s=Math.sin(MINE.yaw),lx=dx*c-dz*s,lz=dx*s+dz*c;
  const reach=1-smooth(Math.hypot(lx,lz+16),23,42);
  if(reach<=0)return 0;
  // The original cut rose 6.8 m in fewer than three terrain cells. Give the bank a
  // broad, irregular shoulder. Only the exposed rock meshes form vertical faces.
  const side=Math.abs(lx),toe=1.1+4.4*smooth(side,3,14)+.73*Math.sin(lx*.49)+.41*Math.sin(.31*lx-.48*lz);
  const back=toe-lz;
  if(back<=0)return 0;
  const dip=Math.sin(lx*.27+lz*.18);
  const shoulder=(5.65+1.06*dip+.47*Math.sin(.71*lx-.25*lz))*(1-smooth(side,5,18))*smooth(back,0,8.85+1.35*dip);
  // Local -z leads into the hill. Keep clear of the existing floor, including the
  // vertices either side of the rails. The infill starts behind the collapse.
  const corridor=(1-smooth(side,3.05,5.9))*smooth(lz,-13.9,-8.8);
  return reach*(shoulder+8.45*smooth(back,1.25,30))*(1-corridor)*smooth(Math.abs(x-pathX(z)),8,34);
}
let groundPadWeight=0,groundTrailWeight=0;
function shapedGround(x:number,z:number,radius:number,road:number,path:number,detail:number,mainOff:number){
  let h=mountainCrest(x,z,landform(x,z,radius)),roadGrade=0,roadHold=0,roadAcross=99;
  // A narrow gully can cut a steep lip across the main trail. Round the
  // forest floor across a stride before laying the junctions and shoulders.
  if(mainOff<3 && z>MAIN_TRAIL_BOUNDS.south && z<MAIN_TRAIL_BOUNDS.north){
    const mean=(landform(x-1.5,z)+landform(x+1.5,z)+landform(x,z-1.5)+landform(x,z+1.5))*.25;
    h=mix(h,mean,.65*(1-smooth(mainOff,1.3,3))*trailPresence(x,z));
  }
  // The road is cut and filled to its own designed grade (road-grade.ts), level across the carriageway and shoulder. Beyond the
  // shoulder the bank rises or falls no steeper than a bank is allowed to, and rounds off into the land where it meets it: a cutting
  // through a hillside, a low embankment across a hollow. The grade is the one at the nearest point of the centre line.
  if(roadLowerBound(x,z)<ROAD.bank){
    const foot=roadFoot(x,z,roadFootScratch),across=Math.abs(foot.across);
    roadAcross=across;
    if(across<ROAD.bank){
      const grade=roadGradeAt(foot.u),presence=roadPresence(x,z),d=across-ROAD.level-1.2;
      let bank=grade;
      if(d>0){
        // The last stretch before a mouth is a rock cutting: the banks steepen towards it, where the tunnel's own wings take over.
        const approach=toMouth(foot.x,foot.z);
        const rise=h-grade,slope=rise>0?mix(2.6,ROAD.cutSlope,smooth(approach,4,44)):ROAD.fillSlope,limit=slope*(d-1.8*(1-Math.exp(-d/1.8))),a=Math.abs(rise),k=1.4,t=Math.max(k-Math.abs(a-limit),0)/k;
        // The soft minimum can dip below zero. Restoring the sign there made a 70 cm step wherever the land crossed grade.
        bank=grade+Math.sign(rise)*Math.max(0,Math.min(a,limit)-t*t*k*.25);
      }
      h=mix(h,bank,presence);
      roadGrade=grade;roadHold=(1-smooth(across,ROAD.level-.4,ROAD.level+.8))*presence;
    }
  }
  // The mine path can meet the loop across a steep contour. Blend both
  // grades through that junction instead of switching in a single vertex.
  const foothill=smooth(z,330,350);
  const trailOff=trailDistanceV2(x,z,true);
  groundTrailWeight=0;
  if(trailOff<5.5&&nearestTrailSegment>=0){
    trailGrade??=buildTrailGrade();
    const [line,k]=trailOwner[nearestTrailSegment],g=trailGrade[line];
    const level=mix(g[k],g[k+1],nearestTrailT),blend=smooth(trailOff,1.2,5.5);
    const grade=junctionWeight>0?mix(level,junctionSum/junctionWeight,Math.max(foothill,path*smooth(trailOff,.8,2),1-smooth(otherTrail,1.3,5.5))):level;
    groundTrailWeight=1-blend;
    h=mix(grade,h,blend);
  }
  const trail=1-smooth(trailOff,.7,3.2);
  h+=detail*(1-Math.max(path,road,trail)*.72)-Math.max(path,trail)*.09;
  let padWeight=0,smallPad=0,buildingPad=0,fixedPad=0;
  groundPadWeight=0;
  for(const p of PADS){
    // Most vertices are outside every pad. Reject them before paying for the distance, bearing and edge noise.
    const dx=x-p.x,dz=z-p.z,reach=p.reach*1.2;
    if(Math.abs(dx)>reach||Math.abs(dz)>reach)continue;
    const d=Math.hypot(dx,dz);if(d>reach)continue;
    const wobble=1+(noise(Math.atan2(dz,dx)*2.2+p.x,p.z*.1)-.5)*.3;
    if(p.level===undefined)p.level=landform(p.x,p.z,Math.hypot(p.x,p.z))+p.rise;
    const w=1-smooth(d,p.radius,p.radius+p.falloff*wobble);
    // A raised site stands back from the road: its rise fades out towards the carriageway instead of ending in a wall.
    const toRoad=p.rise&&roadAcross<16?smooth(roadAcross,ROAD.level+2,16):1;
    h=mix(h,p.level-p.rise*(1-toRoad),w);padWeight=Math.max(padWeight,w);if(p.small)smallPad=Math.max(smallPad,w);else buildingPad=Math.max(buildingPad,w);
    if((p as {fixed?:boolean}).fixed)fixedPad=Math.max(fixedPad,w);
    // A raised site must look like ground that was always high: broken slopes, never a turned dome.
    if(p.rise)h+=fbm(x*.042+p.x,z*.042-p.z,3)*4.2*Math.sin(Math.PI*w)*toRoad;
  }
  // Levelling is only true under the building; a few metres out the old lumpy floor comes back.
  groundPadWeight=buildingPad;
  const wall=padWeight>0?nearestFootprint(x,z):Infinity;
  if(padWeight>0)h+=((noise(x*.15+3,z*.15-8)-.5)*1.25+(noise(x*.41,z*.41+5)-.5)*.42+detail)*padWeight*smooth(wall,.8,5)*(1-smallPad);
  // The road keeps its own grade through everything levelled or graded beside it (a building's pad, a path joining it):
  // the carriageway never tilts. Only the bridge approaches, which are set to the deck's level, overrule it.
  if(roadHold>0)h=mix(h,roadGrade,roadHold*(1-fixedPad));
  // A pad can undo the cutting, squeezing a whole hillside into the 1.2 m verge (2.6 m of rise at the relay on seed 2).
  // Round the foot of the bank and ease back to the same cut and fill slopes, leaving foundations and bridge approaches alone.
  if(roadAcross<ROAD.ease+4&&buildingPad>0&&fixedPad<.5){
    const d=Math.max(0,roadAcross-ROAD.level+.4),run=d*d/(d+.8);
    const bank=Math.min(roadGrade+ROAD.cutSlope*run,Math.max(roadGrade-ROAD.fillSlope*run,h));
    const weight=smooth(buildingPad,0,.15)*(1-smooth(fixedPad,0,.5))*smooth(wall,.95,1.8);
    h=mix(h,bank,weight*(1-smooth(roadAcross,ROAD.ease,ROAD.ease+4)));
  }
  // Added after the levelling: the yard stays flat and the hillside stands up behind it.
  h+=mineHill(x,z);
  return h;
}

export interface BiomeWeights {forest:number;grove:number;heath:number;alpine:number;}
const woodShares:[number,number]=[0,0];
/** Derived from the stands (stands.ts), so the ground, the plants, the sounds and the map agree with the trees: a grove is
 * where oak or birch stand, heath where the heath is and, thinly, on the open pine ridges. */
export function biomeAt(x:number,z:number):BiomeWeights {
  const alpine=WORLD_V2?(belowMountains(x,z)?0:smooth(landform(x,z),44,100)):smooth(Math.hypot(x,z),430,540);
  const [oaks,open]=groveHeathAt(x,z,woodShares);
  const grove=oaks*(1-alpine),heath=Math.min(open,1-oaks)*(1-alpine);
  return {forest:Math.max(0,1-grove-heath-alpine),grove,heath,alpine};
}

// The original valley has its own ridges. Sampling those for the island too discarded a full noise pass per vertex.
function classicGround(x:number,z:number,radius:number,road:number,path:number,detail:number) {
  const angle=Math.atan2(z,x);
  const base=2.2+(noise(x*.025,z*.025)-.5)*5.2+(noise(x*.085,z*.085)-.5)*1.15;
  const rolling=(noise(x*.008+9,z*.008-5)-.5)*12*smooth(radius,70,220);
  const ridge=14*Math.exp(-((x-265)**2+(z-200)**2)/23000)+7*Math.exp(-((x+265)**2+(z+255)**2)/14000);
  // The short inner escarpment blocks walking while narrow crests and outer gullies create peaks.
  const wallStart=493+Math.sin(angle*3)*13+Math.sin(angle*7+1)*8+Math.sin(angle*17)*2.7;
  const d=radius-wallStart;
  const foothills=8*smooth(radius,420,wallStart+5);
  const escarpment=34*smooth(d,0,22)*(1-smooth(d,41,102));
  let crest=0,folds=0;
  if(radius>430&&radius<680){
    const angularWarp=(noise(Math.cos(angle)*7+19,Math.sin(angle)*7-11)-.5)*3.1;
    const tooth=Math.pow(1-Math.abs(Math.sin(angle*13+angularWarp)),2.2);
    const secondary=Math.pow(1-Math.abs(Math.sin(angle*23+1.7-angularWarp*.8)),3.1);
    const crestOffset=27+Math.sin(angle*9+angularWarp)*5;
    const width=14+noise(Math.cos(angle)*11,Math.sin(angle)*11)*9;
    crest=(7+20*tooth+10*secondary)*Math.exp(-Math.pow(Math.abs((d-crestOffset)/width),1.18));
    const warp=noise(x*.027,z*.027)*5;
    const crags=Math.pow(1-Math.abs(noise(x*.12+warp,z*.12-warp)-.5)*2,3)*6;
    const gullies=(noise(x*.085+11,z*.085-7)-.5)*5.2;
    folds=(crags+gullies)*smooth(d,1,18)*(1-smooth(d,65,110));
    crest*=smooth(radius,430,450);
  }
  const mountains=escarpment+crest+folds;
  const land=Math.max(-.55,base+rolling+ridge)+detail*(1-Math.max(path,road)*.72)-path*.07;
  return land+foothills+mountains;
}

export function rawHeight(x:number,z:number) {
  const radius=Math.hypot(x,z),presence=trailPresence(x,z);
  const mainOff=pathDistance(x,z),path=(1-smooth(mainOff,pathWidth(z)*.65,pathWidth(z)+.8))*presence;
  const road=WORLD_V2?(1-smooth(roadDistance(x,z),ROAD.half,ROAD.level+1.4))*roadPresence(x,z):(1-smooth(Math.abs(z-roadZ(x)),1.55,2.65))*roadPresence(x,z);
  const detail=(noise(x*.48,z*.48)-.5)*.23+(noise(x*1.25,z*1.25)-.5)*.05;
  const ground=WORLD_V2?shapedGround(x,z,radius,road,path,detail,mainOff):classicGround(x,z,radius,road,path,detail);
  const distance=WORLD_V2?mouthRound(channelShape(x,z),x,z):Math.abs(x-riverX(z)),water=waterHeightAt(z);
  const sideChannel=WORLD_V2?channelBranch:0;
  const width=1.15+noise(z*.055,7)*.55;
  // A ford is a gravel bar across the stream: its bed is raised to a knee's depth where a path crosses.
  let ford=0;if(WORLD_V2)for(const f of FORDS){const d=Math.hypot(x-f.x,z-f.z);if(d<12)ford=Math.max(ford,1-smooth(d,4.5,11.5));}
  const bed0=water-.61+noise(x*.75,z*.75)*.12+Math.sin(z*.23)*.035,bed=ford>0?mix(bed0,Math.max(bed0,water-.3),ford):bed0;
  // A gravel shelf, gentle near bank and long transition into the forest
  // replace the deep V-shaped ditch. Both shores meet the actual water level.
  const shelf=mix(bed,water+.16,smooth(distance,width,3.3+noise(z*.035,24)*.55));
  const lowBank=Math.max(water+.5,Math.min(ground,water+1.65));
  const bank=mix(shelf,lowBank,smooth(distance,3.6,8.8));
  const fromRoad=WORLD_V2?Math.abs(z-roadZ(x)):99,atBridge=WORLD_V2?1-smooth(fromRoad,8,48):0,atAbutment=WORLD_V2?1-smooth(fromRoad,6.5,13):0;
  // A side channel cuts its own valley, wider where it has more hill to get through.
  // At the headwaters the main stream can sit above a hollow. Ease the high bank there too.
  const relief=WORLD_V2?Math.min(z>300?26:52,Math.max(0,ground-water-1.65)*(sideChannel?1.9:1.4)+(sideChannel?0:Math.max(0,water-ground)*.6))*(1-atBridge):0;
  // The wall rises to just under the road, and a concrete abutment holds the last three metres.
  const wallTop=mix(ground,ground-3.2,atAbutment);
  const channel=atAbutment>.001
    ?mix(mix(bank,wallTop,smooth(distance,mix(9,11.8,atBridge),mix(19,14.9,atBridge)+relief)),ground,smooth(distance,14.9,15.7)*atAbutment+(1-atAbutment)*smooth(distance,mix(9,11.8,atBridge),mix(19,14.9,atBridge)+relief))
    :mix(bank,ground,smooth(distance,mix(9,11.8,atBridge),mix(19,14.9,atBridge)+relief));
  let out=mix(ground,channel,riverPresence(z)*(WORLD_V2?1-groundPadWeight:1));
  // On an oblique crossing the river carve can extend past a deck end.
  // Keep the fill level for a terrain cell under the concrete at both ends.
  if(atAbutment>0&&Math.abs(x-ROAD_CROSSING.x)<32){
    const dx=x-ROAD_CROSSING.x,dz=z-ROAD_CROSSING.z;
    const run=Math.abs(dx*Math.cos(ROAD_CROSSING.yaw)-dz*Math.sin(ROAD_CROSSING.yaw));
    out=mix(out,ground,atAbutment*smooth(run,BRIDGE_HALF_SPAN-2,BRIDGE_HALF_SPAN-1));
  }
  // Keep a narrow walking shelf on dry tributary banks. The channel cuts the land after paths are graded, which could
  // leave a return climb over 100% on a gentle path. Taper out before the wet bed, main river, fords and bridge.
  if(WORLD_V2&&groundTrailWeight>0&&ground!==out&&distance>8&&atBridge<1){
    const shelf=groundTrailWeight*(1-atBridge)*smooth(distance,8,16)*smooth(Math.abs(x-riverX(z)),32,52);
    out+=shelf*Math.max(-1.7,Math.min(1.7,ground-out));
  }
  // A cascade can be higher than the path beside it. Leave a dry shelf
  // beyond the bank rather than carrying the cascade's rise across the trail.
  if(WORLD_V2&&z>346&&groundTrailWeight>0&&out>ground){
    out=mix(out,ground,groundTrailWeight*smooth(z,346,359)*smooth(distance,sideChannel?11:8,sideChannel?13:12));
  }
  // Lake and ocean beds remain below their horizontal water plane. River
  // banks must not leave dry ridges across the shared mouth of either basin.
  // The river bed must not end in a step where it reaches the shore: inside the water the land is the basin's own floor, and over
  // the last 20 m before it the bed eases down into that floor.
  if(WORLD_V2){
    const inland=Math.min(coastDistance(x,z)-3,lakeOutline(x,z));
    // Near the shore the river's banks follow the beach or lake shore instead of standing on it: the carve lifts a bank to half a
    // metre over the water, which on a beach that lies lower left a flat shelf ending in a straight cliff at the shoreline.
    // Both the water's outline (mouthRound) and the ground under it now come from the same shore, so the land only ever
    // dips into the channel and never rises above its surroundings.
    out=mix(out,Math.min(out,ground),1-smooth(inland,12,70));
    if(inland<=0)out=Math.min(out,landform(x,z));
    else if(inland<20)out=mix(Math.min(out,landform(x,z)),out,smooth(inland,0,20));
  }
  return WORLD_V2?lairGround(x,z,tunnelGround(x,z,out)):out;
}
// The road tunnels are driven into the foot of the mountain: the ground stands up behind each mouth and runs on up
// the slope, while the bore itself stays at road level. The rock model roofs the bore over and hides the cut.
const TUNNELS=WORLD_V2?ROAD_ENDS:[];
function tunnelGround(x:number,z:number,h:number){
  for(const t of TUNNELS){
    const dx=x-t.x,dz=z-t.z;
    if(dx*dx+dz*dz>70*70)continue;
    // The mouth stands at the level the road was graded up to: the profile runs level for the last 30 m before it.
    const c=Math.cos(t.yaw),s=Math.sin(t.yaw),lx=dx*c-dz*s,lz=dx*s+dz*c,ax=Math.abs(lx);
    // Model-local +z looks down the road into the valley; -z runs into the hill.
    // Level across the mouth and through the bore, so the portal, its wings and the roadway all stand on one floor.
    // The floor widens once it is clear of the wing walls, so the barrier across the road stands level too.
    const narrow=smooth(lz,9,14),inBore=1-smooth(lz,-3.5,-1.5);
    const floor=(1-smooth(ax,mix(mix(10.6,7.8,narrow),4.2,inBore),mix(mix(14.5,13,narrow),9.5,inBore)))*smooth(lz,-12,-10)*(1-smooth(lz,15,27));
    h=mix(h,t.level,floor);
    const front=-2.4+.012*lx*lx+.09*Math.max(ax-6.6,0)**2,back=front-lz;
    if(back<=0)continue;
    const reach=1-smooth(Math.hypot(lx,lz+16),30,62);
    if(reach<=0)continue;
    const bore=(1-smooth(ax,3.3,4.1))*smooth(lz,-11.6,-9.8);
    const want=t.level+(10*(1-smooth(ax,8.5,14))*smooth(back,0,1.6)+8*smooth(back,1,30))*reach;
    h=mix(Math.max(h,mix(h,want,reach)),h,bore);
  }
  return h;
}

// Only nearby lattice blocks are retained. Collision and rendered terrain use
// exactly the same float32 vertices and triangle diagonal, including negative
// coordinates and chunk seams. No million-vertex world grid is allocated.
// Two stores: the blocks of the terrain tiles currently built round the player (handed over by game/render/world/terrain.ts and held until
// that tile is dropped), and a small LRU for everything else. One LRU used to hold both, and loading the POIs (which sample
// heights all over the island) pushed the blocks round the player out of it; every forest rebuild then recomputed them on the
// main thread, 11-28 ms a block, up to 100 ms in one frame.
const heightBlocks=new Map<string,Float32Array>(),retainedBlocks=new Map<string,Float32Array>();
const scatteredGround=createSparseGround(TERRAIN_CHUNK,TERRAIN_SEGMENTS,rawHeight,key=>retainedBlocks.get(key)??heightBlocks.get(key));
export const surveyHeightAt=scatteredGround.height;
const HEIGHT_CACHE_LIMIT=196;
let lastHeightBlock:Float32Array|undefined,lastHeightBlockX=Infinity,lastHeightBlockZ=Infinity,computedBlocks=0,computeMs=0;
function rememberHeightBlock(ix:number,iz:number,key:string,block:Float32Array) {
  heightBlocks.set(key,block);
  if(heightBlocks.size>HEIGHT_CACHE_LIMIT)heightBlocks.delete(heightBlocks.keys().next().value!);
  lastHeightBlock=block;lastHeightBlockX=ix;lastHeightBlockZ=iz;
}
/** Keeps `block` (or the copy already held) for tile ix,iz until releaseTerrainBlock: the tile is built and in use. */
export function cacheTerrainBlock(ix:number,iz:number,block?:Float32Array) {
  const key=`${ix},${iz}`;
  if(retainedBlocks.has(key))return;
  const held=heightBlocks.get(key)??block??terrainBlock(ix,iz);
  heightBlocks.delete(key);retainedBlocks.set(key,held);
}
/** The tile is no longer built: its block goes back to the LRU. */
export function releaseTerrainBlock(ix:number,iz:number) {
  const key=`${ix},${iz}`,block=retainedBlocks.get(key);
  if(!block)return;
  retainedBlocks.delete(key);rememberHeightBlock(ix,iz,key,block);
}
export function terrainBlock(ix:number,iz:number) {
  // Consecutive slope samples, vertices and plant roots usually share a tile.
  if(ix===lastHeightBlockX&&iz===lastHeightBlockZ&&lastHeightBlock)return lastHeightBlock;
  const key=`${ix},${iz}`;
  let block=retainedBlocks.get(key);
  if(block){lastHeightBlock=block;lastHeightBlockX=ix;lastHeightBlockZ=iz;return block;}
  block=heightBlocks.get(key);
  if(block)heightBlocks.delete(key);
  else{
    const start=typeof performance!=='undefined'?performance.now():0;
    block=new Float32Array((TERRAIN_SEGMENTS+1)**2);
    for(let z=0;z<=TERRAIN_SEGMENTS;z++)for(let x=0;x<=TERRAIN_SEGMENTS;x++)
      block[z*(TERRAIN_SEGMENTS+1)+x]=rawHeight(ix*TERRAIN_CHUNK+x*TERRAIN_STEP,iz*TERRAIN_CHUNK+z*TERRAIN_STEP);
    computedBlocks++;if(start)computeMs+=performance.now()-start;
  }
  rememberHeightBlock(ix,iz,key,block);
  return block;
}
export function heightAt(x:number,z:number) {
  const bx=Math.floor(x/TERRAIN_CHUNK),bz=Math.floor(z/TERRAIN_CHUNK),data=terrainBlock(bx,bz);
  const u=(x-bx*TERRAIN_CHUNK)/TERRAIN_STEP,v=(z-bz*TERRAIN_CHUNK)/TERRAIN_STEP;
  const ix=Math.min(TERRAIN_SEGMENTS-1,Math.floor(u)),iz=Math.min(TERRAIN_SEGMENTS-1,Math.floor(v)),fx=u-ix,fz=v-iz,k=iz*(TERRAIN_SEGMENTS+1)+ix;
  const a=data[k],b=data[k+1],c=data[k+TERRAIN_SEGMENTS+1],d=data[k+TERRAIN_SEGMENTS+2];
  return fx+fz<=1?a+(b-a)*fx+(c-a)*fz:d+(b-d)*(1-fz)+(c-d)*(1-fx);
}
/** Only the rendered wet channel supports the creature; water is not a player collider. */
export function riverSurfaceAt(x:number,z:number):number|undefined {
  if(WORLD_V2){const broad=broadWaterLevelAt(x,z);if(broad!==undefined&&heightAt(x,z)<broad)return broad;}
  if(riverPresence(z)<=0||(WORLD_V2?mouthRound(channelOffset(x,z),x,z):Math.abs(x-riverX(z)))>=8)return undefined;
  const level=waterHeightAt(z);
  return heightAt(x,z)<level?level:undefined;
}
/** The distant 4m mesh uses this same diagonal; near LOD edges blend to it. */
const horizonSamples=new Map<string,number>();
function horizonSample(x:number,z:number){
  const key=`${x},${z}`;let y=horizonSamples.get(key);
  if(y===undefined){y=Math.fround(rawHeight(x,z));horizonSamples.set(key,y);if(horizonSamples.size>8192)horizonSamples.delete(horizonSamples.keys().next().value!);}
  return y;
}
export function horizonHeightAt(x:number,z:number){
  const step=4,x0=Math.floor(x/step)*step,z0=Math.floor(z/step)*step,fx=(x-x0)/step,fz=(z-z0)/step;
  const a=horizonSample(x0,z0),b=horizonSample(x0+step,z0),c=horizonSample(x0,z0+step),d=horizonSample(x0+step,z0+step);
  return fx+fz<=1?a+(b-a)*fx+(c-a)*fz:d+(b-d)*(1-fz)+(c-d)*(1-fx);
}
/** `computed`/`computeMs`: blocks built from scratch on this thread so far (each one is 2,401 height samples). */
export const terrainHeightStats=()=>({blocks:heightBlocks.size,retained:retainedBlocks.size,limit:HEIGHT_CACHE_LIMIT,bytes:(heightBlocks.size+retainedBlocks.size)*(TERRAIN_SEGMENTS+1)**2*4,computed:computedBlocks,computeMs:Math.round(computeMs)});

/** Dry viewpoints for the developer menu, chosen away from placed buildings. */
function coastalDestination(name:string,x:number,z:number,kind:'lake'|'beach'|'alpine') {
  let best=Infinity,at={name,x,z};
  for(let dz=-42;dz<=42;dz+=6)for(let dx=-42;dx<=42;dx+=6){
    const px=x+dx,pz=z+dz,coast=coastDistance(px,pz),lake=lakeDistance(px,pz);
    if(coast<8||lake<4||riverSurfaceAt(px,pz)!==undefined)continue;
    if(kind==='lake'&&lake>24||kind==='beach'&&coast>32||kind==='alpine'&&pz>322)continue;
    if(FOOTPRINTS.some(f=>footprintDistance(f,px,pz)<8)||POI_PLACEMENTS.some(p=>Math.hypot(p.x-px,p.z-pz)<(p.clearing??8)+7))continue;
    const slope=Math.hypot((rawHeight(px+2,pz)-rawHeight(px-2,pz))/4,(rawHeight(px,pz+2)-rawHeight(px,pz-2))/4);
    if(slope>.4)continue;
    const score=Math.hypot(dx,dz)+slope*12;
    if(score<best){best=score;at={name,x:px,z:pz};}
  }
  return at;
}
export const COASTAL_DESTINATIONS=WORLD_V2?[
  coastalDestination('Lake shore',LAKE_CENTER.x-78,100,'lake'),
  coastalDestination('Beach',-180,coastZ(-180)+19,'beach'),
  coastalDestination('Alpine overlook',-90,300,'alpine'),
]:[];

export const WORLD_DESTINATIONS = [
  {name:'Forest trail',x:0,z:7},
  {name:'Stream footbridge',x:riverX(-35)-9,z:-35},
  {name:'Birch hollow',x:-175,z:160},
  {name:'Windblown heath',x:265,z:200},
  {name:'Southern clearing',x:-265,z:-255},
  {name:'Ruined enclosure',x:176,z:-214},
  {name:'Old boundary fence',x:-224,z:170},
  {name:'Mountain foothills',x:-465,z:65},
  ...COASTAL_DESTINATIONS,
] as const;

/** Shader geography matches CPU vegetation, physics and river placement. */
export const riverCourseGLSL = WORLD_V2?`${courseGLSL}
  float streamCentre(float z){return streamXGen(z);}`:`float streamCentre(float z){return ${RIVER_BASE.toFixed(5)}+sin(z*.027+(${COURSE[3].toFixed(5)}))*10.+sin(z*.071+(${COURSE[4].toFixed(5)}))*2.+sin(z*.008+(${COURSE[5].toFixed(5)}))*18.;}`;
export const worldGeographyGLSL = `
  ${riverProfileGLSL}
  ${WORLD_V2?coastalGLSL:''}
  float worldHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
  float worldNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(worldHash(i),worldHash(i+vec2(1.,0.)),f.x),mix(worldHash(i+vec2(0.,1.)),worldHash(i+vec2(1.)),f.x),f.y);}
  ${WORLD_V2?courseGLSL:''}
  float trailX(float z){${WORLD_V2?'return trailXGen(z);':`return sin(z*.31+(${COURSE[1].toFixed(5)}))*.65+sin(z*.117+(${COURSE[2].toFixed(5)}))*1.4+sin(z*.021+(${COURSE[0].toFixed(5)}))*18.+sin(z*.069+(${COURSE[1].toFixed(5)}))*6.+sin(z*.15+(${COURSE[2].toFixed(5)}))*1.8;`}}
  float trailWidth(float z){return .34+worldNoise(vec2(z*.055,43.))*.55+worldNoise(vec2(z*.23,81.))*.14;}
  float trailDistance(vec2 p){float d=trailX(p.y+.5)-trailX(p.y-.5);return abs(p.x-trailX(p.y))/sqrt(1.+d*d);}
  float streamX(float z){${WORLD_V2?'return streamXGen(z);':`return ${RIVER_BASE.toFixed(5)}+sin(z*.027+(${COURSE[3].toFixed(5)}))*10.+sin(z*.071+(${COURSE[4].toFixed(5)}))*2.+sin(z*.008+(${COURSE[5].toFixed(5)}))*18.;`}}
  ${WORLD_V2?'':'float streamOffset(vec2 p){return abs(p.x-streamX(p.y));}'}
  float streamPresence(float z){return 1.-smoothstep(${RIVER_EXTENT-52}.,${RIVER_EXTENT-8}.,abs(z));}
  float roadCenter(float x){${WORLD_V2?'return roadZGen(x);':`return ${ROAD_BASE.toFixed(5)}+sin(x*.013+(${COURSE[6].toFixed(5)}))*29.+sin(x*.041+(${COURSE[7].toFixed(5)}))*6.2+sin(x*.087+(${COURSE[8].toFixed(5)}))*1.3;`}}
  float trailPresence(vec2 p){${WORLD_V2?`return smoothstep(${MAIN_TRAIL_BOUNDS.south.toFixed(8)},${(MAIN_TRAIL_BOUNDS.south+8).toFixed(8)},p.y)*(1.-smoothstep(${(MAIN_TRAIL_BOUNDS.north-8).toFixed(8)},${MAIN_TRAIL_BOUNDS.north.toFixed(8)},p.y));`:'return 1.-smoothstep(428.,446.,length(p));'}}
  float roadPresence(vec2 p){${WORLD_V2?`vec4 e=p.x>=0.?${mouthGLSL[0]}:${mouthGLSL[1]};return smoothstep(-2.5,.5,dot(p-e.xy,e.zw));`:'return trailPresence(p);'}}
`;
