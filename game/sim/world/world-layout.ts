/**
 * Generates where everything stands, from the world seed. Deterministic and free of three.js,
 * because the terrain worker runs it too and multiplayer clients must all arrive at one world.
 *
 * Places are chosen for reasons, not scattered: the cabin near the start and beside the trail, the
 * relay on the highest ground, the logging yard off the road in thick timber, the camp by water,
 * the mine where the land climbs. Footpaths are then routed across the real slopes to each door.
 */
import { WORLD_SEED, channelOffset, sideChannelOffset, hash, noise, pathX, riverX, roadZ, roadFoot, rockMask, treeDensity, warped, type RoadFoot } from './world-noise';
import { landform, landSlope } from './world-landform';
import { waterHeightAt } from './world-noise';
import worldAssets from '../../data/world-assets.json';
import { lakeDistance, coastDistance, beachWidth, coastZ, mountainFoot, LAKE_CENTER } from './coastal-geography';
import { roadGradeAt, roadPortals } from './road-grade';
import { ROAD } from './road-profile';
import { roadGap, roadBeside, roadFrameAt, roadArc, roadUAtArc, faceRoadYaw } from './road-geometry';
import { WORLD_V2 } from './world-flags';
import { takeLayout, type LayoutPacket } from './layout-transfer';
import { placeHides, hideSite, type HideSite } from './hide-sites';
import { placeWayside } from './wayside-sites';
import { skiffSpot } from './coastal-geography';
import { cabinBikeBay } from '../player/bicycle';
import { caseSite } from '../run/field-cases';

export type PoiPad = { radius: number; falloff: number; rise?: number; fixed?: boolean; level?: number };
export type PoiFootprint = { cx: number; cz: number; hx: number; hz: number };
export type GroundFit = 'tilt' | 'level' | 'run';
export type PoiPlacement = {
  id: string; asset: string; x: number; z: number; yaw: number;
  pad?: PoiPad; footprint?: PoiFootprint; entrance?: [number, number]; clearing?: number; draw?: number; fit?: GroundFit;
  scale?: number;
  /** Stands at this height, not on the ground: a bridge deck. */
  y?: number;
};
/** A patch of ground levelled for something, with no object of its own. */
export type GroundPad = { x: number; z: number; radius: number; falloff: number; level?: number };

/** Model-local to world, the same transform three.js applies for rotation.y = yaw. */
export function placeLocal(p: { x: number; z: number; yaw: number }, lx: number, lz: number): [number, number] {
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
  return [p.x + lx * c + lz * s, p.z + lz * c - lx * s];
}
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const r = (i: number) => hash(WORLD_SEED * .0173 + i * 3.7, i * 1.3 + WORLD_SEED * .0091);
// The inhabited forest follows dry land; it no longer occupies a circular basin.
const dryLand = (x:number,z:number,margin=12) => !WORLD_V2 || (lakeDistance(x,z)>margin && coastDistance(x,z)>margin);
const buildable = (x:number,z:number,margin=18) => WORLD_V2 ? dryLand(x,z,margin) && landSlope(x,z,5)<.65 && Math.abs(x)<440 && z<410 : Math.hypot(x,z)<415;
export const SPAWN = { x: pathX(12), z: 12 };
/** The walked trail ends at the dry beach and below the mountain face. */
export const MAIN_TRAIL_BOUNDS = (() => {
  if(!WORLD_V2)return {south:-430,north:430};
  let south=-340;
  for(let i=0;i<8;i++)south=coastZ(pathX(south))+14;
  return {south,north:332};
})();
const offPath = (x: number, z: number) => Math.abs(x - pathX(z));
/** Metres from the road's centre line, across it. Never the distance in z: on the mountain legs the road runs nearly along z. */
const offRoad = (x: number, z: number) => roadGap(x, z);
const footScratch: RoadFoot = { x: 0, z: 0, u: 0, across: 0 };
// Keep paths off the guardrails. The front of a roadside building and the
// nearest routing cell both need to be outside this zone.
const BRIDGE_EXCLUSION = 40;
const offRiver = (x: number, z: number) => channelOffset(x, z);
const smoothCarve = (v: number, a: number, b: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const offMainStream = (x: number, z: number) => Math.abs(x - riverX(z)) / Math.hypot(1, (riverX(z + .6) - riverX(z - .6)) / 1.2);

/** Best-scoring buildable spot on a coarse grid. A site needs level ground and must not crowd another. */
function bestSite(score: (x: number, z: number, last: boolean) => number, taken: { x: number; z: number }[], apart: number, seedIndex: number) {
  let best = -Infinity, at = { x: 0, z: 0 }, reserve = -Infinity;
  for (let attempt = 0; attempt < 3 && best === -Infinity; attempt++) {
    const spacing = apart * Math.pow(.72, attempt);
    for (let gx = -40; gx <= 40; gx++) for (let gz = -40; gz <= 40; gz++) {
      const x = gx * 11 + (hash(gx + seedIndex, gz) - .5) * 8, z = gz * 11 + (hash(gz - seedIndex, gx + 3) - .5) * 8;
      if (WORLD_V2 && (dist({ x, z }, ROAD_CROSSING) < BRIDGE_EXCLUSION + 17 || coastDistance(x,z) < beachWidth(x,z) + 22)) continue;
      if (!buildable(x,z,26) || offRiver(x, z) < 30 || sideChannelOffset(x, z) < 42 || offRoad(x, z) < 16 || offPath(x, z) < 12) continue;
      if (taken.some(t => dist(t, { x, z }) < spacing)) continue;
      // Rejected sites must stay out of the running when the seed adds
      // jitter. Otherwise a crowded quarter can put its fold on the far coast.
      const s = score(x, z, attempt === 2) + hash(gx * 2.1 + seedIndex, gz * 1.7) * .4;
      if (s > best) { best = s; at = { x, z }; }
      else if (attempt === 2 && best === -Infinity) {
        // If a preferred terrain class is entirely absent, use a buildable
        // clearing near camp instead of placing the building at the origin.
        const fallback = -landSlope(x, z, 6) - dist({ x, z }, SPAWN) / 300;
        if (fallback > reserve) { reserve = fallback; at = { x, z }; }
      }
    }
  }
  return at;
}
/** Nearest point on the road or main trail: the side of a place people would have approached from. */
function nearestRoute(x: number, z: number): [number, number] {
  let best = Infinity, out: [number, number] = [x, z];
  for (let d = -60; d <= 60; d += 3) {
    const pz = z + d, px = pathX(pz);
    const a = Math.hypot(px - x, pz - z);
    if (a < best && (WORLD_V2 ? dryLand(px,pz,5) && pz>=MAIN_TRAIL_BOUNDS.south && pz<=MAIN_TRAIL_BOUNDS.north : Math.hypot(px,pz)<430)) { best = a; out = [px, pz]; }
  }
  // The road: its true nearest point, wherever along it that is.
  const foot = roadFoot(x, z, footScratch);
  if (Math.abs(foot.across) < best) out = [foot.x, foot.z];
  return out;
}
/** Yaw that turns a model-local "front" direction to face a world point. */
function facing(from: { x: number; z: number }, to: [number, number], frontX: number, frontZ: number) {
  return Math.atan2(to[0] - from.x, to[1] - from.z) - Math.atan2(frontX, frontZ);
}

/**
 * Where the road goes into the mountain at each end of the valley: a tunnel mouth, shut by a rockfall. `yaw` turns the
 * portal's front (local +z) back down the road, into the valley.
 */
export const ROAD_ENDS = WORLD_V2 ? roadPortals().map(({side, u, x, z, level}) => {
  const f = roadFrameAt(u);
  return { side, u, x, z, yaw: Math.atan2(-side * f.tx, -side * f.tz), level };
}) : [1, -1].map(side => {
  let x = side * 400;
  while (Math.abs(x) < 520 && Math.hypot(x, roadZ(x)) < 466) x += side * .5;
  const z = roadZ(x), inX = x - side * 10;
  return { side, u: x, x, z, yaw: Math.atan2(inX - x, roadZ(inX) - z), level: 0 };
});

/** The actual centre line, west to east, sampled by road distance. Include
 * both end points so the ink on the map always touches both tunnel mouths. */
export function roadLine(step = 4, inset = 0): [number, number][] {
  const line: [number, number][] = [];
  if (!WORLD_V2 || step <= 0) return line;
  const [east, west] = ROAD_ENDS, start = roadArc(west.u) + inset, end = roadArc(east.u) - inset;
  if (end < start) return line;
  const n = Math.max(1, Math.ceil((end - start) / step));
  for (let i = 0; i <= n; i++) {
    const p = !inset && i === 0 ? west : !inset && i === n ? east : roadFrameAt(roadUAtArc(start + (end - start) * i / n));
    line.push([p.x, p.z]);
  }
  return line;
}

const STOP_OFFSET = 10;

function generate() {
  const taken: { x: number; z: number }[] = [SPAWN];
  const claim = (s: { x: number; z: number }) => { taken.push(s); return s; };
  const flat = (x: number, z: number) => 1 - Math.min(1, landSlope(x, z, 6) * 5);
  const pois: PoiPlacement[] = [];

  // Where the trail leaves the road. The notice board goes here, so the cabin must not.
  let cross = -83;
  for (let z = -140; z < -20; z += 1) if (Math.abs(z - roadZ(pathX(z))) < Math.abs(cross - roadZ(pathX(cross)))) cross = z;
  // Put the board on the far verge as seen from the cabin. The red tool case
  // and the map face hikers as they come up the trail and cross the road.
  const verge = WORLD_V2 ? -7 : 7;
  const boardSide=r(5)>.5?1:-1;
  let bx=pathX(cross)+boardSide*18;
  // Following the road normal can point back into the curved trail. Keep the
  // whole board beyond the junction.
  for(let i=0;i<8;i++){
    const m=roadZ(bx+.5)-roadZ(bx-.5), l=Math.hypot(1,m), x=bx-m/l*verge, z=roadZ(bx)+verge/l;
    if(offPath(x,z)>6.5)break;
    bx+=boardSide*4;
  }
  const roadSlope = (roadZ(bx + .5) - roadZ(bx - .5));
  const roadLength = Math.hypot(1, roadSlope);
  const board = { x: bx - roadSlope / roadLength * verge, z: roadZ(bx) + verge / roadLength };
  const boardYaw = (verge < 0 ? 0 : Math.PI) - Math.atan2(roadSlope, 1);
  // The cabin: the first shelter you reach, a short way off the trail, near the start.
  let cabin = { x: 0, z: 0 }, cabinScore = -Infinity;
  for (let pz = -75; pz <= 60; pz += 4) for (const side of [-1, 1]) for (const out of [13, 17, 22]) {
    const x = pathX(pz) + side * out, z = pz;
    if (WORLD_V2 && ((x - board.x) * Math.sin(boardYaw) + (z - board.z) * Math.cos(boardYaw) <= 0 || z < roadZ(x))) continue;
    if (!buildable(x,z,18) || offRiver(x, z) < 17 || offRoad(x, z) < 17 || Math.hypot(x - board.x, z - board.z) < 30) continue;
    const away = Math.hypot(x - SPAWN.x, z - SPAWN.z);
    const s = flat(x, z) * 2 - Math.abs(away - 42) / 40 - (WORLD_V2 ? Math.max(0, dist({x,z},board) - 65) * .026 : 0) + r(pz + 90 + side) * .5;
    if (s > cabinScore) { cabinScore = s; cabin = { x, z }; }
  }
  claim(cabin);
  const cabinPlace: PoiPlacement = { id: 'cabin', asset: 'cabin', ...cabin, yaw: facing(cabin, [pathX(cabin.z), cabin.z], 0, 1), pad: { radius: 7, falloff: 10 }, footprint: { cx: 0, cz: 1.55, hx: 4.4, hz: 4.4 }, entrance: [-.7, 6.2] };
  pois.push(cabinPlace);

  claim(board);
  pois.push({ id: 'trailhead-board', asset: 'noticeboard', ...board, yaw: boardYaw, pad: { radius: 2.2, falloff: 4 }, footprint: { cx: 0, cz: 0, hx: 1.5, hz: .35 }, entrance: [0, 1.5] });

  // Give the road a few short excursions from the cabin. Prefer nearer sites
  // within each terrain class so a distant flat clearing cannot win by a hair.
  const detour = (x: number, z: number, radius: number) => WORLD_V2 ? Math.max(0, Math.hypot(x - cabin.x, z - cabin.z) - radius) * .018 : 0;
  // The relay needs high ground and a way back to the road.
  const relay = claim(bestSite((x, z) => {
    const away = Math.hypot(x - SPAWN.x, z - SPAWN.z);
    return away < 120 || away > 340 || (WORLD_V2&&z>285) ? -Infinity : landform(x, z) * .2 - detour(x,z,190) - landSlope(x, z, 8) - Math.max(0, offRoad(x, z) - 90) * .01;
  }, taken, 150, 11));
  const toRelay = nearestRoute(relay.x, relay.z);
  const relayYaw = facing(relay, toRelay, .39, .92) + .4;
  const relayPart = (dx: number, dz: number): [number, number] => placeLocal({ ...relay, yaw: relayYaw - .4 }, dx, dz);
  const [hx, hz] = relayPart(10, -6), [gx, gz] = relayPart(8.5, -1);
  pois.push({ id: 'relay-mast', asset: 'mast', ...relay, yaw: relayYaw, pad: { radius: 17, falloff: 26 }, footprint: { cx: 0, cz: 0, hx: 1.7, hz: 1.7 }, clearing: 17, draw: 420 });
  pois.push({ id: 'relay-hut', asset: 'hut', x: hx, z: hz, yaw: relayYaw, footprint: { cx: 0, cz: .35, hx: 2.5, hz: 2.2 }, entrance: [-.9, 3.4] });
  pois.push({ id: 'relay-generator', asset: 'generator', x: gx, z: gz, yaw: relayYaw + 1.2, footprint: { cx: 0, cz: 0, hx: 1.15, hz: .55 } });

  // The fire tower commands the far bank.
  const lookout = claim(bestSite((x, z) => {
    const away = Math.hypot(x - SPAWN.x, z - SPAWN.z);
    return x < riverX(z) + 20 || (WORLD_V2 && offRoad(x, z) < 21) || away < 130 || away > 360 ? -Infinity : landform(x, z) * .22 - detour(x,z,255) - landSlope(x, z, 8);
  }, taken, 170, 23));
  pois.push({ id: 'lookout', asset: 'lookout', ...lookout, yaw: facing(lookout, nearestRoute(lookout.x, lookout.z), -.12, -.99), pad: { radius: 7, falloff: 20, rise: 3 }, footprint: { cx: 0, cz: 0, hx: 2.8, hz: 2.8 }, entrance: [-.48, -5.4], clearing: 15, draw: 420 });

  // Logging needed a truck: just off the road, on level ground, in thick timber.
  const yard = claim(bestSite((x, z) => {
    const d = offRoad(x, z), away = Math.hypot(x - SPAWN.x, z - SPAWN.z);
    return d < 26 || d > 58 || away < 80 ? -Infinity : flat(x, z) * 2 + treeDensity(x, z) - detour(x,z,178);
  }, taken, 120, 37));
  pois.push({ id: 'logging-camp', asset: 'logstack', ...yard, yaw: facing(yard, nearestRoute(yard.x, yard.z), 0, 1), pad: { radius: 16, falloff: 18, fixed:true }, footprint: { cx: 0, cz: 0, hx: 10.2, hz: 10.6 }, entrance: [-.2, 11.4] });

  // Hunters camp near water, away from the road.
  const camp = claim(bestSite((x, z) => {
    const w = offRiver(x, z);
    return w < 30 || w > 58 || offRoad(x, z) < 70 || (WORLD_V2 && coastDistance(x,z) < beachWidth(x,z) + 32) ? -Infinity : flat(x, z) * 2 - treeDensity(x, z) * .5 - detour(x,z,235);
  }, taken, 130, 53));
  pois.push({ id: 'hunter-camp', asset: 'camp', ...camp, yaw: facing(camp, [riverX(camp.z), camp.z], -.45, .89), pad: { radius: 6.5, falloff: 10 }, footprint: { cx: -.3, cz: -.6, hx: 4.5, hz: 3.9 }, entrance: [-1.9, 6.4] });

  // The chapel served whoever lived along the road: a clearing some way back from it.
  const chapel = claim(bestSite((x, z) => {
    const d = offRoad(x, z), away = Math.hypot(x - SPAWN.x, z - SPAWN.z);
    return d < 28 || d > 80 || away < 150 ? -Infinity : flat(x, z) * 2 - treeDensity(x, z) * .4 - detour(x,z,245);
  }, taken, 170, 67));
  pois.push({ id: 'chapel', asset: 'chapel', ...chapel, yaw: facing(chapel, nearestRoute(chapel.x, chapel.z), 0, 1), pad: { radius: 17, falloff: 12 }, footprint: { cx: -4.8, cz: 0, hx: 8.2, hz: 7.2 }, entrance: [0, 7.2] });

  // The mine goes where the land climbs, its mouth looking back down the slope.
  const mountainMine=()=>{
    let best=-Infinity,site={x:-210,z:385};
    for(let x=-310;x<=-80;x+=7)for(let z=340;z<=435;z+=7){
      const h=landform(x,z),slope=landSlope(x,z,14);
      if(coastDistance(x,z)<110||offRiver(x,z)<35||offRoad(x,z)<70||h<22||h>65||slope>1.35||taken.some(p=>dist(p,{x,z})<60))continue;
      const score=-Math.abs(h-32)*.06-Math.abs(slope-.5)*3-Math.abs(x+128)*.007;
      if(score>best){best=score;site={x,z};}
    }
    return site;
  };
  const mine = claim(WORLD_V2?mountainMine():bestSite((x,z)=>{
    const away=Math.hypot(x,z);
    return away<190||away>400||offPath(x,z)<62?-Infinity:Math.min(landSlope(x,z,14)*6,1.6)+landform(x,z)*.05;
  },taken,150,79));
  const up = [landform(mine.x + 12, mine.z) - landform(mine.x - 12, mine.z), landform(mine.x, mine.z + 12) - landform(mine.x, mine.z - 12)];
  const mineYaw = Math.atan2(-up[0], -up[1]);
  const mineSite = { ...mine, yaw: mineYaw };
  pois.push({ id: 'mine', asset: 'mine', ...mineSite, pad: { radius: 15, falloff: 32, fixed:true, rise: WORLD_V2 ? -Math.max(0,Math.min(12,landform(mine.x,mine.z)-landform(mine.x+Math.sin(mineYaw)*18,mine.z+Math.cos(mineYaw)*18))) : 0 }, footprint: { cx: 0, cz: .5, hx: 2.3, hz: 8.0 }, entrance: [0, 9.6] });
  pois.push({ id: 'mine-rock', asset: 'minerock', ...mineSite, clearing: 20 });

  // ---- The second generation of places. Every route now ends at something, and the empty quarters have a reason
  // to be walked into. Each is sited on ground that is already nearly level, so little has to be flattened for it.
  /** The flattest spot beside the trail or the road near a point along it, and the point on the route it faces. */
  const beside = (kind: 'path' | 'road', at: number, span: number, outs: number[], apart: number, index: number) => {
    let best = -Infinity, spot = { x: 0, z: 0 }, toward: [number, number] = [0, 0];
    for (let d = -span; d <= span; d += 3) for (const side of [-1, 1]) for (const out of outs) {
      const along = at + d;
      const beside = kind === 'road' ? roadBeside(along, side * out) : undefined;
      const x = beside ? beside.x : pathX(along) + side * out, z = beside ? beside.z : along;
      if (!buildable(x,z,18) || (WORLD_V2 && coastDistance(x,z) < beachWidth(x,z) + 19) || offRiver(x, z) < 22 || sideChannelOffset(x, z) < 30 || (kind === 'path' ? offRoad(x, z) < 22 : offPath(x, z) < 22)) continue;
      if (taken.some(t => dist(t, { x, z }) < apart)) continue;
      const s = flat(x, z) * 2 - landSlope(x, z, 3) * 4 - Math.abs(d) / span * .5 + hash(along * .31 + index, side * 7.7 + out) * .3;
      if (s > best) { best = s; spot = { x, z }; toward = beside ? [beside.frame.x, beside.frame.z] : [pathX(along), along]; }
    }
    if(best===-Infinity){
      spot=bestSite((x,z)=>-Math.hypot(x-(kind==='path'?pathX(at):at),z-(kind==='path'?at:roadZ(at))),taken,apart,index+200);
      toward=nearestRoute(spot.x,spot.z);
    }
    return { spot: claim(spot), toward };
  };
  /** The flattest spot in a box of the map, away from the routes: something to be found, not passed. */
  const within = (x0: number, x1: number, z0: number, z1: number, index: number) => claim(bestSite((x, z, last) => {
    const outside = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
    if (outside && !last) return -Infinity;
    return flat(x, z) * 2 - landSlope(x, z, 4) * 4 - outside;
  }, taken, 60, index));

  // A well where the trail climbs north of the cabin: the first thing you find by simply walking on.
  const well = beside('path', WORLD_V2 ? 99 : 128, 22, [8, 10.5], 45, 1);
  pois.push({ id: 'well', asset: 'well', ...well.spot, yaw: facing(well.spot, well.toward, 0, 1), pad: { radius: 2.2, falloff: 4 }, footprint: { cx: 0, cz: 0, hx: 1.35, hz: 1.35 }, entrance: [0, 2.0] });
  // A homestead that burned, south along the trail.
  const ruin = beside('path', WORLD_V2 ? -155 : -236, 22, [15, 19], 47, 2);
  pois.push({ id: 'ruin', asset: 'ruin', ...ruin.spot, yaw: facing(ruin.spot, ruin.toward, .15, 1), pad: { radius: 6.2, falloff: 8 }, footprint: { cx: 0, cz: 0, hx: 4.9, hz: 3.5 }, entrance: [.9, 4.3], clearing: 8 });
  // The trail's south end: the pump house on the old water main.
  const pump = beside('path', WORLD_V2 ? MAIN_TRAIL_BOUNDS.south+40 : -416, 20, [8.5, 11, 16], 40, 3);
  pois.push({ id: 'pumphouse', asset: 'pumphouse', ...pump.spot, yaw: facing(pump.spot, pump.toward, .2, 1), pad: { radius: 4.2, falloff: 6 }, footprint: { cx: .3, cz: .35, hx: 2.9, hz: 2.5 }, entrance: [.55, 3.3], clearing: 6 });
  // Its north end: the trail runs straight into a ring of stones somebody still tends.
  const shrine = beside('path', WORLD_V2 ? 267 : 421, 20, [8, 12], 35, 7).spot;
  pois.push({ id: 'shrine', asset: 'shrine', ...shrine, yaw: facing(shrine, [pathX(shrine.z-12), shrine.z-12], 0, 1), pad: { radius: 6.6, falloff: 9 }, footprint: { cx: 0, cz: 0, hx: 3.9, hz: 3.9 }, entrance: [0, 9.5], clearing: 7 });
  // The north-west had nothing in it: a burial plot in the birches, and the water tower beyond.
  const graves = within(-174, -83, 87, 190, 91);
  pois.push({ id: 'graves', asset: 'graves', ...graves, yaw: facing(graves, nearestRoute(graves.x, graves.z), 0, 1), pad: { radius: 4.8, falloff: 7 }, footprint: { cx: 0, cz: 0, hx: 3.5, hz: 2.7 }, entrance: [0, 6.2], clearing: 6 });
  // The water tower stands by the road west of the trailhead, where the logging trucks filled up: seen from a long way off.
  const towerAt = beside('road', WORLD_V2 ? -85 : -128, 27, [13, 16], 40, 4), tower = towerAt.spot;
  pois.push({ id: 'watertower', asset: 'watertower', ...tower, yaw: facing(tower, towerAt.toward, .9, .4), pad: { radius: 3.8, falloff: 6 }, footprint: { cx: 0, cz: 0, hx: 2.5, hz: 2.5 }, entrance: [3.5, 1.4], clearing: 7, draw: 420 });
  // South-east, below the road: an old stone fold, and what has been put up in the middle of it.
  const fold = within(92, 207, -201, -125, 103);
  pois.push({ id: 'fold', asset: 'effigy', ...fold, yaw: facing(fold, nearestRoute(fold.x, fold.z), 0, 1), pad: { radius: 2, falloff: 4 }, footprint: { cx: 0, cz: 0, hx: 1, hz: 1 }, entrance: [0, 10.5], clearing: 10 });

  // Further out in the same quarter, a hunter's high seat nobody has climbed in years: the far point of the south-east loop.
  const hide = within(222, 321, -215, -123, 109);
  pois.push({ id: 'hide', asset: 'deerstand', ...hide, yaw: facing(hide, [fold.x, fold.z], 0, 1), pad: { radius: 1.9, falloff: 3 }, footprint: { cx: 0, cz: 0, hx: 1.3, hz: 1.3 }, entrance: [0, 3.2], clearing: 4 });

  // The road goes into the mountain at both ends. Each mouth is shut by a fall; the barrier stands a little way back
  // from it, and on the east side the bus used to turn round here.
  for (const end of ROAD_ENDS) {
    const name = end.side > 0 ? 'east' : 'west';
    claim({ x: end.x, z: end.z });
    pois.push({ id: `tunnel-${name}`, asset: 'tunnel', x: end.x, z: end.z, yaw: end.yaw, footprint: { cx: 0, cz: -1, hx: 9.6, hz: 9.4 }, clearing: 19, draw: 240 });
    pois.push({ id: `tunnel-rock-${name}`, asset: 'tunnelrock', x: end.x, z: end.z, yaw: end.yaw, clearing: 24, draw: 240 });
    const [gx, gz] = placeLocal(end, 0, 12);
    pois.push({ id: `gate-${name}`, asset: 'gate', x: gx, z: gz, yaw: end.yaw, footprint: { cx: 0, cz: 0, hx: 6.4, hz: .5 }, clearing: 8 });
    if (end.side > 0) {
      // A hundred metres of road before the mouth, ten metres off it, across the road and not along z.
      const u=roadUAtArc(roadArc(end.u)-100*end.side), at=roadBeside(u,STOP_OFFSET);
      const [bx,bz]=WORLD_V2?[at.x,at.z]:placeLocal(end,9.2,44);
      const stop = claim({ x: bx, z: bz });
      pois.push({ id: 'busstop', asset: 'busstop', ...stop, yaw: facing(stop, WORLD_V2?[at.frame.x,at.frame.z]:placeLocal(end, 0, 44), 0, 1), pad: { radius: 4, falloff: 10, level: WORLD_V2 ? roadGradeAt(u) : undefined }, footprint: { cx: 0, cz: .1, hx: 2.2, hz: 1.4 }, entrance: [0, 3.1], clearing: 5 });
    }
  }
  return pois;
}

/** Half the length of the bridge deck, and how far from the deck's middle its crash rails stand (the beam's face, towards the road). */
export const BRIDGE_HALF_SPAN = 16.2, BRIDGE_RAIL = 4.2;
/** Where the road meets the stream, and the level its bridge has to carry it across at. */
export const ROAD_CROSSING = (() => {
  let x = 39, gap = Infinity;
  for (let px = -60; px < 200; px += .25) { const d = Math.abs(px - riverX(roadZ(px))); if (d < gap) { gap = d; x = px; } }
  // The deck is straight and the road bends a little: lay the deck along the chord between the road's centre at the two ends of
  // the bridge's rail, so the road, the deck and both rails meet on one line instead of the deck standing half a metre to one side.
  const reach = BRIDGE_HALF_SPAN + 2.9, za = roadZ(x - reach), zb = roadZ(x + reach);
  const z = (za + zb) / 2, yaw = -Math.atan2(zb - za, 2 * reach);
  const ground = (landform(x - 27, roadZ(x - 27)) + landform(x + 27, roadZ(x + 27))) / 2;
  return { x, z, yaw, level: Math.max(waterHeightAt(z) + 3.6, ground) };
})();

const shared = takeLayout(WORLD_SEED);
const levelled: GroundPad[] = shared?.ground ?? [];
export const POI_PLACEMENTS: PoiPlacement[] = shared?.places ?? generate();
if (!shared) {
  POI_PLACEMENTS.push({ id: 'road-bridge', asset: 'roadbridge', x: ROAD_CROSSING.x, z: ROAD_CROSSING.z, yaw: ROAD_CROSSING.yaw, y: ROAD_CROSSING.level, clearing: 28, draw: 300 });
  for (const side of [-1, 1]) levelled.push({ x: ROAD_CROSSING.x + side * 24, z: roadZ(ROAD_CROSSING.x + side * 24), radius: 10, falloff: 16, level: ROAD_CROSSING.level });
}
/** Patches of ground levelled for something: the bridge approaches, then each small building. */
export const GROUND_PADS = levelled;
const poi = (id: string) => POI_PLACEMENTS.find(p => p.id === id)!;
const entranceOf = (id: string) => { const p = poi(id); return placeLocal(p, p.entrance![0], p.entrance![1]); };

// Pick the clearing after the other landmarks, before trail routing and scatter. The
// service path then has a real grade and a clear approach to the lit edge of the pad.
export const LANDING_PAD = shared?.pad ?? locateLandingPad();
if (!shared) POI_PLACEMENTS.push({ id: 'landing-pad', asset: 'helipad', ...LANDING_PAD, pad: { radius: 9, falloff: 13 },
  footprint: { cx: 0, cz: 0, hx: 6.4, hz: 6.4 }, entrance: [0, 7.7], clearing: 13, draw: 500 });

// These props are installed when the run starts. Reserve their real positions
// while laying trails, before the renderer adds their solid colliders.
export const SITE_OFFSETS = {
  generator: [10.2, 3.4], padCrate: [9.2, -3.6], cabinBoard: [-5.7, 4.6],
} as const;

// ---- footpaths ---------------------------------------------------------------------------------
/**
 * What each footpath is. The `loop` is the waymarked hiking trail round the island, one closed circuit. A `spur` runs from a place's
 * door to the nearest route; an `onward` path leaves a place by another way, so that a long spur does not leave it a dead end; a
 * `link` runs door to door; a `cross` path joins two routes through country that had none. Every line of every kind has both ends on
 * something walked (a door, the road, the main trail, a bridge end, another path), except the loop, which has none: it closes.
 */
export type TrailKind = 'loop' | 'spur' | 'onward' | 'link' | 'cross';
export interface TrailMeta { kind: TrailKind; from?: string; to?: string }
/** A shallow place where a path wades the stream, with the direction the path takes across it. */
export interface Ford { id: string; x: number; z: number; dx: number; dz: number; line: number }
/** Where a path leaves a route (the road, the main trail, the loop, another path): a waymark stands beside each. */
export interface Junction { x: number; z: number; dx: number; dz: number; lines: number[]; on: 'road' | 'trail' | 'path' | 'loop' | 'bridge' }
/** Paths between places, so that a walk closes into a loop and does not end in the trees. */
const LINKS: [string, string][] = [['shrine', 'graves'], ['pumphouse', 'chapel'], ['fold', 'relay-hut'], ['lookout', 'mine'], ['hide', 'busstop']];
const CELL = 7, HALF = 84, SIZE = HALF * 2 + 1;
const cellOf = (v: number) => Math.round(v / CELL) + HALF;
const key = (i: number, j: number) => j * SIZE + i;
const cellAt = (c: number): [number, number] => { const j = Math.floor(c / SIZE), i = c - j * SIZE; return [(i - HALF) * CELL, (j - HALF) * CELL]; };

/**
 * How far a point is inland of the sand: metres beyond the beach's inner edge (the beach is where the shore is nearer than `beachWidth`), or from
 * the lake's edge if that is nearer. A footpath's centre line keeps at least {@link SAND_MARGIN} of it: trails stay on the green.
 */
export const SAND_MARGIN = 4;
export const inlandOfSand = (x: number, z: number) => Math.min(coastDistance(x, z) - beachWidth(x, z), lakeDistance(x, z) - 1);

/** Where the stream is waded: one crossing near its mouth and one by its headwaters, north of the lake. */
const FORD_SITES = (() => {
  let zs = -300;
  for (let k = 0; k < 6; k++) zs = coastZ(riverX(zs)) + 80 + 20 * r(131);
  const zn = 326 + 16 * r(133);
  return [{ x: riverX(zs), z: zs }, { x: riverX(zn), z: zn }];
})();
const nearFord = (x: number, z: number) => FORD_SITES.some(f => Math.abs(z - f.z) <= 8 && Math.abs(x - f.x) <= 26);

const DOORS: [number, number][] = POI_PLACEMENTS.filter(p => p.entrance).map(p => placeLocal(p, p.entrance![0], p.entrance![1]));

/** A path begins exactly on the road, the trail, a bridge end or another path, not merely near one. */
function snapToRoute(at: [number, number], lines: [number, number][][]): [number, number] {
  let best = Infinity, out = at;
  const consider = (x: number, z: number) => { if(!dryLand(x,z,7))return; const d = Math.hypot(x - at[0], z - at[1]); if (d < best) { best = d; out = [x, z]; } };
  for (let d = -9; d <= 9; d += .25) {
    const z=at[1]+d;
    if(z>=MAIN_TRAIL_BOUNDS.south&&z<=MAIN_TRAIL_BOUNDS.north)consider(pathX(z),z);
  }
  { const foot = roadFoot(at[0], at[1], footScratch); consider(foot.x, foot.z); }
  consider(riverX(-35) + 12, -35); consider(riverX(-35) - 12, -35);
  for (const line of lines) for (const q of line) consider(q[0], q[1]);
  return out;
}

class Heap {
  private a: [number, number][] = [];
  get length() { return this.a.length; }
  push(item: [number, number]) {
    const a = this.a; a.push(item);
    for (let n = a.length - 1; n > 0;) { const up = (n - 1) >> 1; if (a[up][0] <= a[n][0]) break; [a[up], a[n]] = [a[n], a[up]]; n = up; }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop()!;
    if (a.length) {
      a[0] = last;
      for (let n = 0; ;) {
        const x = n * 2 + 1, y = x + 1; let least = n;
        if (x < a.length && a[x][0] < a[least][0]) least = x;
        if (y < a.length && a[y][0] < a[least][0]) least = y;
        if (least === n) break;
        [a[least], a[n]] = [a[n], a[least]]; n = least;
      }
    }
    return top;
  }
}

/** Where each path leaves a route, and where the loop crosses the road. */
function findJunctions(lines: [number, number][][], meta: TrailMeta[]): Junction[] {
  const doors = POI_PLACEMENTS.filter(p => p.entrance).map(p => placeLocal(p, p.entrance![0], p.entrance![1]));
  const atDoor = (q: [number, number]) => doors.some(d => Math.hypot(d[0] - q[0], d[1] - q[1]) < 1.6);
  const bridgeEnds: [number, number][] = [[riverX(-35) - 12, -35], [riverX(-35) + 12, -35]];
  const out: Junction[] = [];
  const add = (j: Junction) => { const same = out.find(o => Math.hypot(o.x - j.x, o.z - j.z) < 5 && o.on === j.on); if (same) { same.lines.push(...j.lines); } else out.push(j); };
  lines.forEach((line, t) => {
    if (meta[t].kind === 'loop') return;
    for (const end of [0, line.length - 1]) {
      const q = line[end], other = line[end === 0 ? 1 : line.length - 2];
      if (atDoor(q)) continue;
      const dx = other[0] - q[0], dz = other[1] - q[1], l = Math.hypot(dx, dz) || 1;
      let on: Junction['on'] = 'path';
      if (roadGap(q[0], q[1]) < 3.4) on = 'road';
      else if (bridgeEnds.some(b => Math.hypot(b[0] - q[0], b[1] - q[1]) < 2)) on = 'bridge';
      else if (q[1] >= MAIN_TRAIL_BOUNDS.south && q[1] <= MAIN_TRAIL_BOUNDS.north && Math.abs(q[0] - pathX(q[1])) < 1.8) on = 'trail';
      else lines.forEach((m, u) => { if (u !== t && meta[u].kind === 'loop' && m.some(v => Math.hypot(v[0] - q[0], v[1] - q[1]) < 3.5)) on = 'loop'; });
      add({ x: q[0], z: q[1], dx: dx / l, dz: dz / l, lines: [t], on });
    }
  });
  const loop = meta.findIndex(m => m.kind === 'loop');
  if (loop >= 0) {
    const l = lines[loop], across = (q: [number, number]) => roadFoot(q[0], q[1], footScratch).across;
    let previous = across(l[0]);
    for (let i = 1; i < l.length; i++) {
      const a = across(l[i]);
      if (previous * a < 0 && Math.abs(previous) < 14 && Math.abs(a) < 14) {
        const f = Math.abs(previous) / (Math.abs(previous) + Math.abs(a)), x = l[i - 1][0] + (l[i][0] - l[i - 1][0]) * f, z = l[i - 1][1] + (l[i][1] - l[i - 1][1]) * f, d = Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]) || 1;
        out.push({ x, z, dx: (l[i][0] - l[i - 1][0]) / d, dz: (l[i][1] - l[i - 1][1]) / d, lines: [loop], on: 'road' });
      }
      previous = a;
    }
  }
  return out;
}

/** The largest area with no path near it, measured when the cross paths are laid: how far from any path, and where. */
const HOLE: { before: number; at: [number, number] } = { before: 0, at: [0, 0] };
const ONWARD_FAILED: string[] = [];
/** Places that used to be dead ends: each gets a second path on to the loop or another path. */
const END_OF_PATH = new Set(['hunter-camp', 'lookout', 'hide', 'fold', 'pumphouse', 'mine', 'shrine', 'graves', 'chapel']);

/** Routes paths across the real ground: they prefer contours, stay out of the water, and join a route that already exists. */
function routePaths() {
  const network = new Set<number>(), blocked = new Uint8Array(SIZE * SIZE), wet = new Uint8Array(SIZE * SIZE), height = new Float32Array(SIZE * SIZE);
  // Ground a hiking path may take: dry, gentle, below the mountains' own scarp. `coast` is how far the shore is.
  const gentle = new Uint8Array(SIZE * SIZE), coast = new Float32Array(SIZE * SIZE), padded = new Uint8Array(SIZE * SIZE), mouths = new Uint8Array(SIZE * SIZE), loose = new Uint8Array(SIZE * SIZE), roadNear = new Uint8Array(SIZE * SIZE);
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
    const x = (i - HALF) * CELL, z = (j - HALF) * CELL, k = key(i, j);
    const off = offRiver(x, z), ground = landform(x, z), bank = waterHeightAt(z) + 1.2, relief = Math.max(0, ground - bank) * 1.4;
    height[k] = off < 19 + relief ? bank + (ground - bank) * smoothCarve(off, 9, 19 + relief) : ground;
    // The stream is not crossed anywhere but at its two fords.
    // No trail on the sand: cells within a few metres of the beach (or the lake's edge) are closed, except round a door, which stands where it stands.
    const sandy = inlandOfSand(x, z) < SAND_MARGIN + 5 && !DOORS.some(d => Math.hypot(d[0] - x, d[1] - z) < 16);
    if (Math.abs(x) > 580 || z > 440 || !dryLand(x, z, 10) || sandy || (offMainStream(x, z) < 10 && !nearFord(x, z))) blocked[k] = 1;
    wet[k] = off < 7 ? 1 : 0;
  }
  // What only the hiking searches read (the slope probes, how far the shore and the road are) is worked out the first time a search
  // asks about a cell: the searches reach a fraction of the grid, and the probes alone were most of the router's time (37 samples of
  // the land a cell, every cell, measured in Node). The same expressions at the same points: the paths come out the same.
  const UNSET = 2;
  gentle.fill(UNSET); loose.fill(UNSET); roadNear.fill(UNSET); coast.fill(NaN);
  const cellXZ = (k: number) => { const j = Math.floor(k / SIZE), i = k - j * SIZE; return [(i - HALF) * CELL, (j - HALF) * CELL] as const; };
  // Rock shelves step the ground by metres in a few paces: a hiking path keeps off them.
  const looseAt = (k: number) => {
    if (loose[k] === UNSET) { const [x, z] = cellXZ(k); loose[k] = landSlope(x, z, 5) < .75 && landSlope(x, z, 2) < .8 && z < mountainFoot(x) + 60 ? 1 : 0; }
    return loose[k];
  };
  const gentleAt = (k: number) => {
    if (gentle[k] === UNSET) {
      const [x, z] = cellXZ(k), [wu, wv] = warped(x, z);
      gentle[k] = landSlope(x, z, 5) < .5 && landSlope(x, z, 2) < .55 && landSlope(x, z, 1) < .6 && landSlope(x + 3, z, 1) < .7 && landSlope(x - 3, z, 1) < .7 && landSlope(x, z + 3, 1) < .7 && landSlope(x, z - 3, 1) < .7 && rockMask(wu, wv) < .5 && z < mountainFoot(x) + 30 ? 1 : 0;
    }
    return gentle[k];
  };
  // Read back from the Float32Array, as the eager grid was: the same rounding.
  const coastAt = (k: number) => { if (coast[k] !== coast[k]) { const [x, z] = cellXZ(k); coast[k] = coastDistance(x, z); } return coast[k]; };
  const roadNearAt = (k: number) => { if (roadNear[k] === UNSET) { const [x, z] = cellXZ(k); roadNear[k] = roadGap(x, z, 14) < 9 ? 1 : 0; } return roadNear[k]; };
  for (const p of POI_PLACEMENTS) {
    if (!p.footprint) continue;
    const [fx, fz] = placeLocal(p, p.footprint.cx, p.footprint.cz), reach = Math.hypot(p.footprint.hx + 5.5, p.footprint.hz + 5.5);
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    for (let j = cellOf(fz - reach); j <= cellOf(fz + reach); j++) for (let i = cellOf(fx - reach); i <= cellOf(fx + reach); i++) {
      if (i < 0 || j < 0 || i >= SIZE || j >= SIZE) continue;
      const dx = (i - HALF) * CELL - fx, dz = (j - HALF) * CELL - fz;
      // A loop path passing a place keeps clear of it by a couple of metres more than the path to its own door does.
      const keep = p.id === 'fold' ? 5.5 : p.id === 'graves' ? 5 : p.id === 'pumphouse' || p.id === 'busstop' ? 4.2 :
        ['lookout', 'relay-hut', 'chapel', 'relay-generator', 'shrine', 'hide'].includes(p.id) ? 3.2 : 1;
      if (Math.abs(dx * c - dz * s) < p.footprint.hx + keep && Math.abs(dx * s + dz * c) < p.footprint.hz + keep) blocked[key(i, j)] = 1;
      // A hiking path, which has no door to reach, keeps a good stone's throw from every building, however small.
      if (Math.abs(dx * c - dz * s) < p.footprint.hx + 5.5 && Math.abs(dx * s + dz * c) < p.footprint.hz + 5.5) padded[key(i, j)] = 1;
    }
  }
  for (const [x, z] of [placeLocal(LANDING_PAD, ...SITE_OFFSETS.generator), placeLocal(LANDING_PAD, ...SITE_OFFSETS.padCrate),
    placeLocal(poi('cabin'), ...SITE_OFFSETS.cabinBoard)]) {
    for (let j = cellOf(z) - 1; j <= cellOf(z) + 1; j++) for (let i = cellOf(x) - 1; i <= cellOf(x) + 1; i++) {
      if (Math.hypot((i - HALF) * CELL - x, (j - HALF) * CELL - z) < 5.5) blocked[key(i, j)] = 1;
    }
  }
  // The hillside and rock behind the mine are a wall: its path has to come up the yard, to the front.
  {
    const m = poi('mine'), c = Math.cos(m.yaw), s = Math.sin(m.yaw);
    for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
      const dx = (i - HALF) * CELL - m.x, dz = (j - HALF) * CELL - m.z, lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (lz < 7 && Math.hypot(lx, lz) < 30 && Math.abs(lx) > 2.5 || lz < 3 && Math.hypot(lx, lz) < 30) blocked[key(i, j)] = 1;
    }
  }
  // A path from the mine can now meet the road from the side of a cutting.
  // Join below its steep banks and gate. The hiking loop stays further out.
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) for (const e of ROAD_ENDS) {
    const d = Math.hypot((i - HALF) * CELL - e.x, (j - HALF) * CELL - e.z);
    if (d < 115) mouths[key(i, j)] = 1;
    if (d < 48) blocked[key(i, j)] = 1;
  }
  // Nothing runs under or beside the road bridge: its abutments and rails are no place for a footpath.
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) if (Math.hypot((i - HALF) * CELL - ROAD_CROSSING.x, (j - HALF) * CELL - ROAD_CROSSING.z) < BRIDGE_EXCLUSION) blocked[key(i, j)] = 1;
  const mark = (x: number, z: number) => { const i = cellOf(x), j = cellOf(z); if (i >= 0 && j >= 0 && i < SIZE && j < SIZE && !blocked[key(i, j)]) network.add(key(i, j)); };
  for (let z = MAIN_TRAIL_BOUNDS.south; z <= MAIN_TRAIL_BOUNDS.north; z += 3) mark(pathX(z), z);
  for (const [x, z] of roadLine(2)) mark(x, z);
  mark(riverX(-35) + 12, -35); mark(riverX(-35) - 12, -35);

  const lines: [number, number][][] = [], meta: TrailMeta[] = [];
  const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  interface Search { goal: (c: number) => boolean; discount?: boolean; hiking?: boolean; avoid?: Set<number>; beachy?: boolean }
  // Some worlds are rougher than others: if no hiking circuit can be made on strictly gentle ground, the circuit is made on ground that is
  // merely walkable (a path that goes where it can, which is what a real trail does).
  let relaxed = false;
  /** Dijkstra outward from a cell until the goal test is met. A hiking path also stays on gentle ground, inland of the beach. */
  function search(start: number, o: Search): number[] | undefined {
    const best = new Float32Array(SIZE * SIZE).fill(Infinity), prev = new Int32Array(SIZE * SIZE).fill(-1), heap = new Heap();
    heap.push([0, start]); best[start] = 0;
    let end = -1;
    while (heap.length) {
      const [d, c] = heap.pop();
      if (d > best[c]) continue;
      if (c !== start && o.goal(c)) { end = c; break; }
      const j = Math.floor(c / SIZE), i = c - j * SIZE;
      for (const [di, dj] of NEIGHBOURS) {
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= SIZE || nj >= SIZE) continue;
        const n = key(ni, nj);
        if (blocked[n] && n !== start && !o.goal(n)) continue;
        if (o.avoid?.has(n) || (o.hiking && (!(relaxed ? looseAt(n) : gentleAt(n)) || (!relaxed && padded[n]) || mouths[n]) && !o.goal(n))) continue;
        const run = Math.hypot(di, dj) * CELL, slope = Math.abs(height[n] - height[c]) / run;
        // People go round wet hollows and thickets: this is what stops a path being a ruled line.
        // A side stream can be waded, but nobody does it without a reason.
        let cost = run * (1 + 42 * slope * slope + noise(ni * .22 + WORLD_SEED, nj * .22) ** 2 * 3.2 + wet[n] * 9) * (o.discount && network.has(n) ? .35 : 1);
        // The hiking trail keeps its distance from the water: never nearer than 40 m to the sea if it can help it.
        if (o.hiking) { const shore = coastAt(n); cost *= 1 + Math.max(0, 40 - shore) * (o.beachy ? .02 : .16) + Math.max(0, shore - 115) * .004 + (roadNearAt(n) ? 2.5 : 0); }
        if (d + cost < best[n]) { best[n] = d + cost; prev[n] = c; heap.push([best[n], n]); }
      }
    }
    if (end < 0) return undefined;
    const chain: number[] = [];
    for (let c = end; c !== -1; c = prev[c]) chain.push(c);
    return chain;
  }
  /** Rounded by corner cutting, so a grid never shows through in the walked line; and a little lateral wander so it is never ruled. */
  function finish(cells: [number, number][], opts: { closed?: boolean; keep?: (x: number, z: number) => boolean } = {}) {
    let line = cells;
    for (let pass = 0; pass < 2; pass++) {
      const next: [number, number][] = [line[0]];
      for (let i = 0; i < line.length - 1; i++) {
        const [ax, az] = line[i], [bx, bz] = line[i + 1];
        const a:[number,number]=[ax*.75+bx*.25,az*.75+bz*.25], b:[number,number]=[ax*.25+bx*.75,az*.25+bz*.75];
        next.push(dryLand(a[0],a[1],7)&&inlandOfSand(a[0],a[1])>=SAND_MARGIN?a:[ax,az],dryLand(b[0],b[1],7)&&inlandOfSand(b[0],b[1])>=SAND_MARGIN?b:[bx,bz]);
      }
      next.push(line[line.length - 1]);
      line = next;
    }
    const distance = [0];
    for (let i = 1; i < line.length; i++) distance.push(distance[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
    const total = distance[distance.length - 1], phase = lines.length;
    return line.map(([x, z], i) => {
      if (!i || i === line.length - 1) return [x, z] as [number, number];
      const [ax, az] = line[i - 1], [bx, bz] = line[i + 1], length = Math.hypot(bx - ax, bz - az) || 1;
      const taper = opts.closed ? 1 : Math.min(1, distance[i] / 9, (total - distance[i]) / 9);
      const offset = taper * (Math.sin(distance[i] * .21 + phase * 1.7) * 1.15 + Math.sin(distance[i] * .47 + phase) * .32) * (opts.keep?.(x, z) ? 0 : 1);
      const nx = x - (bz - az) / length * offset, nz = z + (bx - ax) / length * offset;
      const ci = cellOf(nx), cj = cellOf(nz);
      return (ci >= 0 && cj >= 0 && ci < SIZE && cj < SIZE && !blocked[key(ci, cj)] && inlandOfSand(nx, nz) >= SAND_MARGIN ? [nx, nz] : [x, z]) as [number, number];
    });
  }
  const free = (x: number, z: number, rings = 9): number => {
    // The nearest cell a hiking path may stand on, or -1.
    for (let ring = 0; ring < rings; ring++) for (let dj = -ring; dj <= ring; dj++) for (let di = -ring; di <= ring; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== ring) continue;
      const i = cellOf(x) + di, j = cellOf(z) + dj;
      if (i >= 0 && j >= 0 && i < SIZE && j < SIZE && !blocked[key(i, j)] && (relaxed ? looseAt(key(i, j)) : gentleAt(key(i, j))) && (relaxed || !padded[key(i, j)]) && !mouths[key(i, j)]) return key(i, j);
    }
    return -1;
  };

  // ---- the hiking trail: a ring of seeded waypoints, routed leg by leg with the same cost model as every other path ----
  const buildLoop = () => {
    const rr = (k: number) => r(140 + k);
    // A ring of rays from the middle of the island, anticlockwise from due south. On each the waypoint stands where the shore is `inland`
    // away (the beach itself for two of them), or where the mountains' foot is reached first.
    const centre = { x: 0, z: 100 }, STEPS = 32;
    // The ring stays on the green: no waypoint is set on the sand (the owner's rule), so none is beach.
    const beaches = new Set<number>();
    const pts: [number, number][] = [];
    for (let k = 0; k < STEPS; k++) {
      const angle = -Math.PI / 2 + (k + (rr(k + 80) - .5) * .5) / STEPS * Math.PI * 2, dx = Math.cos(angle), dz = Math.sin(angle);
      const d = beaches.has(k) ? 12 + 10 * rr(k + 50) : 45 + 62 * rr(k), reach = 12 + 26 * rr(k + 20);
      let last: [number, number] = [centre.x, centre.z];
      for (let t = 0; t < 900; t += 3) {
        const x = centre.x + dx * t, z = centre.z + dz * t;
        if (coastDistance(x, z) < d || z > mountainFoot(x) + reach) break;
        last = [x, z];
      }
      pts.push(last);
    }
    // A ray that ends on a cliff, a rock shelf or a hilltop with no gentle way up is dropped: the legs either side join up on the gentle
    // ground between. Every leg is a hiking leg; none is routed over ground a walker would refuse.
    const snap = () => pts.map(([x, z], i) => ({ cell: free(x, z, 5), beach: beaches.has(i) })).filter(w => w.cell >= 0);
    let snapped = snap();
    const leg = (a: number, b: number, beachy: boolean) => search(a, { goal: c => c === b, hiking: true, beachy });
    // Walk the waypoints in order from one of them, dropping any that cannot be reached on gentle ground. If the first start leaves the
    // circuit short (it began on an island of walkable ground, say) another waypoint is tried as the start, and the longest circuit wins.
    const assemble = (from: number) => {
      const order = [...snapped.slice(from), ...snapped.slice(0, from)];
      const cells: number[] = [], taken: { cell: number; beach: boolean; legEnd: number }[] = [];
      for (const w of order) {
        const last = taken[taken.length - 1];
        if (!last) { taken.push({ ...w, legEnd: 0 }); cells.push(w.cell); continue; }
        if (last.cell === w.cell) continue;
        const chain = leg(last.cell, w.cell, last.beach || w.beach);
        if (!chain) continue;
        chain.reverse(); cells.push(...chain.slice(1)); taken.push({ ...w, legEnd: cells.length });
      }
      // Close the circuit; if the way home from the last waypoint is not gentle, drop it and try the one before.
      let closed = false;
      for (let tries = 0; tries < 4 && taken.length > 3; tries++) {
        const last = taken[taken.length - 1], first = taken[0], chain = leg(last.cell, first.cell, last.beach || first.beach);
        if (chain) { chain.reverse(); cells.push(...chain.slice(1)); closed = true; break; }
        taken.pop(); cells.length = taken[taken.length - 1].legEnd || cells.length;
      }
      return { cells, taken, closed };
    };
    // Loop erasure: where the path goes out to a waypoint and comes back the same way, or runs back alongside itself, the detour is cut
    // (the start of the circuit itself is never cut away).
    const erase = (all: number[]) => {
      const out: number[] = [], at = new Map<number, number>();
      for (const c of all.slice(0, -1)) {
        const k = at.get(c);
        if (k !== undefined && k >= 1) { while (out.length > k + 1) at.delete(out.pop()!); continue; }
        const ci = c % SIZE, cj = Math.floor(c / SIZE);
        let cut = Infinity;
        for (const [di, dj] of NEIGHBOURS) { const e = at.get(key(ci + di, cj + dj)); if (e !== undefined && e >= 6 && e < out.length - 9) cut = Math.min(cut, e); }
        if (cut < Infinity) while (out.length > cut + 1) at.delete(out.pop()!);
        out.push(c); at.set(c, out.length - 1);
      }
      return out;
    };
    // The circuit that follows the ring best is the one that keeps near most of the ring's rays.
    const coverage = (made: number[]) => { const at = made.map(cellAt); let n = 0; for (const [x, z] of pts) if (at.some(q => Math.hypot(q[0] - x, q[1] - z) < 75)) n++; return n; };
    const attempt = (from: number) => { const made = assemble(from), out = made.closed ? erase(made.cells) : []; return { ...made, out, score: out.length > 8 ? coverage(out) * 10000 + out.length : 0 }; };
    let best = attempt(0);
    // A start on an island of walkable ground, or a ring that folds back on itself, leaves the circuit short: try other starts.
    for (let from = 6; from < snapped.length && best.score < pts.length * 10000 * .9; from += 6) { const other = attempt(from); if (other.score > best.score) best = other; }
    if (best.score < pts.length * 10000 * .5) {
      relaxed = true; snapped = snap();
      for (let from = 0; from < snapped.length && best.score < pts.length * 10000 * .9; from += 6) { const other = attempt(from); if (other.score > best.score) best = other; }
    }
    const out = best.out;
    if (out.length) out.push(out[0]);
    return out;
  };
  // A cliff between two gentle-looking cells is found by walking the circuit: any stretch steeper than a person climbs closes its cells to
  // the hiking path and the circuit is laid again.
  const steepCells = (cells: number[]) => {
    const bad = new Set<number>(), grade = (x: number, z: number) => Math.hypot(landform(x + .35, z) - landform(x - .35, z), landform(x, z + .35) - landform(x, z - .35)) / .7;
    for (let k = 0; k + 1 < cells.length; k++) {
      const [ax, az] = cellAt(cells[k]), [bx, bz] = cellAt(cells[k + 1]), n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az)));
      for (let t = 0; t <= n; t++) if (grade(ax + (bx - ax) * t / n, az + (bz - az) * t / n) > .9) { bad.add(cells[k]); bad.add(cells[k + 1]); break; }
    }
    return bad;
  };
  let loopLine = buildLoop();
  for (let round = 0; round < 4; round++) {
    const bad = steepCells(loopLine);
    if (!bad.size) break;
    bad.forEach(c => { gentle[c] = 0; loose[c] = 0; });
    const again = buildLoop();
    if (again.length > 8) loopLine = again; else break;
  }
  if (loopLine.length > 8) {
    for (const c of loopLine) network.add(c);
    const pts = loopLine.map(cellAt);
    // Round the seam: the line starts and ends on the same cell. Wander is damped at the fords so the crossing stays where it is shallow.
    const closed = finish(pts, { closed: true, keep: (x, z) => FORD_SITES.some(f => Math.abs(z - f.z) < 14 && Math.abs(x - f.x) < 32) });
    closed[closed.length - 1] = closed[0];
    lines.push(closed); meta.push({ kind: 'loop' });
  }

  // ---- the paths to every place ----
  type Job = { from: string; to?: string; kind: TrailKind };
  const jobs: Job[] = [...['cabin', 'trailhead-board', 'logging-camp', 'relay-hut', 'hunter-camp', 'lookout', 'chapel', 'mine', 'well', 'ruin', 'pumphouse', 'shrine', 'graves', 'watertower', 'fold', 'busstop'].map(from => ({ from, kind: 'spur' as TrailKind })), { from: 'hide', to: 'fold', kind: 'link' as TrailKind }, ...LINKS.map(([from, to]) => ({ from, to, kind: 'link' as TrailKind }))];
  jobs.push({ from: 'landing-pad', kind: 'spur' });
  // A path approaches the open side of a doorway/board, rather than taking the shortest route through the back of the object.
  const apron:Record<string,[number,number]>={'trailhead-board':[0,4.5],'relay-hut':[-.9,6.4],'graves':[0,12.2],'pumphouse':[.55,7.2],'chapel':[0,12.5],'watertower':[6.5,2.6],'shrine':[0,12.5],'lookout':[-.9,-10.5],'hide':[0,7]};
  // A cross path may arrive from behind the shelter. Join it to the road
  // centre, leaving the short walk to the open front clear of through traffic.
  if (WORLD_V2) {
    apron.busstop = [0, STOP_OFFSET];
    // Leave room to turn in front of the bucket. An onward path can come
    // from behind the well and otherwise skim a post on its last diagonal.
    apron.well = [0, 4];
  }
  const approachOf = (id: string): [number, number] => apron[id] ? placeLocal(poi(id), ...apron[id]) : entranceOf(id);
  const doorCells = new Map<string, Set<number>>();
  const emit = (chainCells: number[], meta1: TrailMeta, fromDoor: string | undefined, toDoor: string | undefined) => {
    for (const c of chainCells) network.add(c);
    if (fromDoor) { const set = doorCells.get(fromDoor) ?? new Set<number>(); chainCells.forEach(c => set.add(c)); doorCells.set(fromDoor, set); }
    const cells: [number, number][] = chainCells.map(cellAt);
    const tail = cells.length - 1;
    // Each end is a door, or it joins a route that is already there.
    if (fromDoor) { const [ex, ez] = entranceOf(fromDoor), ap = approachOf(fromDoor); cells[tail] = [ap[0], ap[1]]; if (apron[fromDoor]) cells.push([ex, ez]); }
    else cells[tail] = snapToRoute(cells[tail], lines);
    if (toDoor) { cells[0] = approachOf(toDoor); if (apron[toDoor]) cells.unshift(entranceOf(toDoor)); } else cells[0] = snapToRoute(cells[0], lines);
    // The generator stands beside the left wall. A diagonal from the rear
    // corner to the apron otherwise cuts through it after corner smoothing.
    if (fromDoor === 'relay-hut' || toDoor === 'relay-hut') {
      const hut = poi('relay-hut'), atHead = toDoor === hut.id;
      const [x, z] = cells[atHead ? 2 : cells.length - 3];
      const dx = x - hut.x, dz = z - hut.z, c = Math.cos(hut.yaw), s = Math.sin(hut.yaw);
      if (dx * c - dz * s < -3 && dx * s + dz * c < 5.5) {
        cells.splice(atHead ? 2 : cells.length - 2, 0, placeLocal(hut, -6.2, 7));
      }
    }
    lines.push(finish(cells)); meta.push(meta1);
  };
  for (const { from: id, to, kind } of jobs) {
    const approach = approachOf(id), start = key(cellOf(approach[0]), cellOf(approach[1]));
    // A link runs door to door and may follow paths that already exist; only its new ground becomes a path.
    const target = to ? approachOf(to) : undefined, goal = target ? key(cellOf(target[0]), cellOf(target[1])) : -1;
    const chain = search(start, to ? { goal: c => c === goal, discount: true } : { goal: c => network.has(c) });
    if (!chain) continue;
    // A spur is the whole chain. A link is cut into the stretches that are not already a path, each with a foot on one.
    const runs: number[][] = [];
    if (!to) runs.push(chain);
    else {
      let run: number[] = [];
      chain.forEach((c, k) => {
        const walked = network.has(c) && k !== 0 && k !== chain.length - 1;
        if (!walked) { if (!run.length && k > 0) run.push(chain[k - 1]); run.push(c); }
        else if (run.length) { run.push(c); runs.push(run); run = []; }
      });
      if (run.length) runs.push(run);
    }
    for (const run of runs) {
      // A stretch of two or three cells is the door's own cell meeting a path that is already there, not a new path.
      if (run.length < (to ? 4 : 2)) continue;
      if (to && !run.includes(goal) && !run.includes(start)) {
        // The relay line often shares a short stretch of road at the hut, and a
        // piece of the loop at the fold. Discarding the entire middle section
        // left no way from the ridge to the radio except back across the river.
        // Keep it only when each end lands squarely on an existing route.
        if (to !== 'relay-hut' || run.length < 5) continue;
        const joined = (c: number) => {
          const at = cellAt(c), other = snapToRoute(at, lines);
          return Math.hypot(at[0] - other[0], at[1] - other[1]) <= 7;
        };
        if (!joined(run[0]) || !joined(run.at(-1)!)) continue;
      }
      // Every line runs from the route it joins to a door, when it has a door at either end.
      if (to && run[0] === goal && run[run.length - 1] !== start) {
        // Only the destination end survived the shared stretch. Reversing the
        // run changes which door owns its tail, including its approach.
        emit(run.reverse(), { kind, from: to, to: id }, to, undefined);
        continue;
      }
      const atStart = run[run.length - 1] === start, atGoal = run[0] === goal;
      emit(run, { kind, from: id, to }, atStart ? id : undefined, to && atGoal ? to : undefined);
    }
  }
  // Doors a long way from anything else are not left as dead ends: a second path leaves each of them by another way, on to the loop or
  // to any other path.
  const entrances = POI_PLACEMENTS.filter(p => p.entrance && !p.id.startsWith('tunnel')).map(p => p.id);
  const lengthOf = (l: [number, number][]) => l.reduce((n, q, i) => i ? n + Math.hypot(q[0] - l[i - 1][0], q[1] - l[i - 1][1]) : 0, 0);
  const doorDegree = (id: string) => { const [ex, ez] = entranceOf(id); return lines.filter(l => Math.hypot(l[0][0] - ex, l[0][1] - ez) < 1.5 || Math.hypot(l.at(-1)![0] - ex, l.at(-1)![1] - ez) < 1.5).length; };
  for (const id of entrances) for (let again = 0; again < 2; again++) {
    if (doorDegree(id) >= 2) break;
    const own = lines.findIndex((l, i) => meta[i].kind !== 'loop' && (Math.hypot(l[0][0] - entranceOf(id)[0], l[0][1] - entranceOf(id)[1]) < 1.5 || Math.hypot(l.at(-1)![0] - entranceOf(id)[0], l.at(-1)![1] - entranceOf(id)[1]) < 1.5));
    // A doorstep on a through route is not a dead end, it is beside one. The places that stood at the end of a path are never left so.
    if (!END_OF_PATH.has(id) && own >= 0 && lengthOf(lines[own]) < 30) break;
    const approach = approachOf(id), start = key(cellOf(approach[0]), cellOf(approach[1])), mine = doorCells.get(id) ?? new Set<number>();
    // The second path leaves by another way: it keeps off the first, and joins the network a good way from where the first does.
    let joined: [number, number] = approach, reach = 0;
    for (const c of mine) { const q = cellAt(c), d = Math.hypot(q[0] - approach[0], q[1] - approach[1]); if (d > reach) { reach = d; joined = q; } }
    const sx = start % SIZE, sj = Math.floor(start / SIZE);
    const avoid = new Set<number>();
    for (const c of mine) { const ci = c % SIZE, cj = Math.floor(c / SIZE); if (Math.max(Math.abs(ci - sx), Math.abs(cj - sj)) <= 2) continue; for (const [di, dj] of [[0, 0], ...NEIGHBOURS]) avoid.add(key(ci + di, cj + dj)); }
    const far = (c: number, gap: number) => Math.hypot(cellAt(c)[0] - joined[0], cellAt(c)[1] - joined[1]) > (reach ? gap : 0) && Math.hypot(cellAt(c)[0] - approach[0], cellAt(c)[1] - approach[1]) > 40;
    const chain = search(start, { goal: c => network.has(c) && !avoid.has(c) && far(c, 60), avoid }) ?? search(start, { goal: c => network.has(c) && !mine.has(c) && far(c, 35), avoid: mine });
    if (!chain || chain.length < 4) { ONWARD_FAILED.push(id); break; }
    emit(chain, { kind: 'onward', from: id }, id, undefined);
  }

  // ---- paths across country that had none ----
  const cross = (waypoints: [number, number][], from?: string, to?: string) => {
    // A beach or a steep headland can be wider than the usual search radius.
    // Aim inland if the closest land lies beyond the foot of the mountains.
    const keys = waypoints.map(([x, z]) => {
      const c = free(x, Math.min(z, mountainFoot(x) - 25), 15);
      return c >= 0 ? c : key(cellOf(x), cellOf(z));
    });
    // An isolated knoll can pass the local slope checks but have no
    // walkable way up. Try the foothill below it before crossing the scarp.
    const first = search(keys[0], { goal: c => c === keys[1], hiking: true });
    if (from === 'hole' && !first) {
      const [x, z] = waypoints[1], lower = free(x, Math.min(z, mountainFoot(x) - 100), 15);
      if (lower >= 0) keys[1] = lower;
    }
    const cells: number[] = [];
    for (let k = 0; k + 1 < keys.length; k++) {
      const chain = (k === 0 && first ? first : search(keys[k], { goal: c => c === keys[k + 1], hiking: true })) ?? search(keys[k], { goal: c => c === keys[k + 1] });
      if (!chain) continue;
      chain.reverse(); cells.push(...(cells.length ? chain.slice(1) : chain));
    }
    if (cells.length < 4) return;
    // Both ends meet the network.
    const head = search(cells[0], { goal: c => network.has(c) && !cells.includes(c) }), tail = search(cells[cells.length - 1], { goal: c => network.has(c) && !cells.includes(c) });
    // From one route, across the country, to the other: each end's chain runs from the route to the end of the crossing.
    const whole = [...(head ? head.slice(0, -1) : []), ...cells, ...(tail ? tail.slice(0, -1).reverse() : [])];
    emit(whole, { kind: 'cross', from, to }, undefined, undefined);
  };
  // along the lake's west shore
  {
    const shore: [number, number][] = [];
    for (let z = -5; z <= 215; z += 55) { let x = LAKE_CENTER.x - 170; while (x < LAKE_CENTER.x && lakeDistance(x + 3, z) >= 14) x += 3; shore.push([x, z]); }
    cross(shore, 'lake-west');
  }
  // from the shrine side to the hunters' camp side, by the north ford
  {
    const [sx, sz] = approachOf('shrine'), [hx, hz] = entranceOf('hunter-camp'), start = key(cellOf(sx), cellOf(sz)), goal = key(cellOf(hx), cellOf(hz));
    const chain = search(start, { goal: c => c === goal, discount: true });
    if (chain) {
      const runs: number[][] = []; let run: number[] = [];
      chain.forEach((c, k) => { const walked = network.has(c) && k !== 0 && k !== chain.length - 1; if (!walked) { if (!run.length && k > 0) run.push(chain[k - 1]); run.push(c); } else if (run.length) { run.push(c); runs.push(run); run = []; } });
      if (run.length) runs.push(run);
      for (const piece of runs) if (piece.length >= 4) emit(piece.reverse(), { kind: 'cross', from: 'shrine', to: 'hunter-camp' }, undefined, undefined);
    }
  }
  // the largest areas with no path near them: each gets a path through the middle of it, between the two routes on opposite sides
  for (let again = 0; again < 5; again++) {
    const routes: [number, number][] = [];
    for (const l of lines) for (const q of l) routes.push(q);
    for (let z = MAIN_TRAIL_BOUNDS.south; z <= MAIN_TRAIL_BOUNDS.north; z += 6) routes.push([pathX(z), z]);
    routes.push(...roadLine(6));
    let hole: [number, number] = [0, 0], widest = 0;
    for (let x = -524; x <= 524; x += 14) for (let z = -330; z <= 330; z += 14) {
      if (coastDistance(x, z) < 12 || lakeDistance(x, z) < 8 || z > mountainFoot(x) || landSlope(x, z, 5) > .5) continue;
      let d = Infinity; for (const q of routes) { const e = Math.hypot(q[0] - x, q[1] - z); if (e < d) { d = e; if (d < widest) break; } }
      if (d > widest) { widest = d; hole = [x, z]; }
    }
    if (!again) { HOLE.before = widest; HOLE.at = hole; }
    if (widest < 115) break;
    const near = routes.map(q => ({ q, d: Math.hypot(q[0] - hole[0], q[1] - hole[1]) })).sort((a, b) => a.d - b.d);
    // The second end is on the far side if there is a route there, otherwise simply another stretch of route well away from the first.
    const a = near[0].q, opposite = near.find(n => (n.q[0] - hole[0]) * (a[0] - hole[0]) + (n.q[1] - hole[1]) * (a[1] - hole[1]) < -.4 * n.d * near[0].d && n.d < widest * 2) ?? near.find(n => Math.hypot(n.q[0] - a[0], n.q[1] - a[1]) > 90 && n.d < widest * 2.2);
    if (!opposite) break;
    // At an outer shore both routes may be on the same side of the gap.
    // Draw the crossing in from the cliff instead of walking out and back
    // over the same rock shelf to reach the very last strip of dry ground.
    const inset = Math.min(.38, 65 / widest);
    const via: [number, number] = [hole[0] + (a[0] - hole[0]) * inset, hole[1] + (a[1] - hole[1]) * inset];
    cross([a, via, opposite.q], 'hole');
  }
  // The loop goes last. The routes to the places keep the order they have always had (the playtest bot walks TRAIL_LINES[0] to the cabin
  // and TRAIL_LINES[3] to the relay hut), and the loop is found by LOOP_INDEX.
  { const at = meta.findIndex(m => m.kind === 'loop'); if (at >= 0) { lines.push(...lines.splice(at, 1)); meta.push(...meta.splice(at, 1)); } }
  const junctions = findJunctions(lines, meta);
  return { lines, meta, junctions };
}

/** Each route, from where it joins a road or trail to the door it serves; the first is the hiking loop. */
const ROUTED = shared?.routes ?? routePaths();
export const TRAIL_LINES: [number, number][][] = ROUTED.lines;
export const TRAILS = TRAIL_LINES;
/** What each line of {@link TRAIL_LINES} is. */
export const TRAIL_META: TrailMeta[] = ROUTED.meta;
/** Index in {@link TRAIL_LINES} of the hiking loop, a closed circuit round the island. */
export const LOOP_INDEX = TRAIL_META.findIndex(m => m.kind === 'loop');
/** The places where a path leaves a route: a waymark stands by each. */
export const JUNCTIONS: Junction[] = ROUTED.junctions;
/** The widest stretch of land with no path within reach, when the last cross path was laid: its radius and middle. */
export const PATH_HOLE = shared?.hole ?? HOLE;
/** Places where no second path could be found (empty when every door is on a through route). */
export const ONWARD_FAILED_AT = shared?.failed ?? ONWARD_FAILED;
/** The stream's two fords, with the way the path crosses. */
export const FORDS: Ford[] = shared?.fords ?? FORD_SITES.map((site, k) => {
  let best = { d: Infinity, line: -1, i: 0 };
  TRAIL_LINES.forEach((line, li) => line.forEach((q, i) => { const d = Math.hypot(q[0] - site.x, q[1] - site.z); if (d < best.d) best = { d, line: li, i }; }));
  const line = TRAIL_LINES[best.line] ?? [[site.x, site.z], [site.x + 1, site.z]], a = line[Math.max(0, best.i - 1)], b = line[Math.min(line.length - 1, best.i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const q = line[best.i] ?? [site.x, site.z];
  return { id: k ? 'ford-north' : 'ford-south', x: q[0], z: q[1], dx: (b[0] - a[0]) / l, dz: (b[1] - a[1]) / l, line: best.line };
});
function distanceToTrails(x:number,z:number){
  let d=Infinity;
  for(const line of TRAIL_LINES)for(let i=0;i<line.length-1;i++){
    const [ax,az]=line[i],[bx,bz]=line[i+1],ux=bx-ax,uz=bz-az;
    const t=Math.max(0,Math.min(1,((x-ax)*ux+(z-az)*uz)/(ux*ux+uz*uz||1)));
    d=Math.min(d,Math.hypot(x-ax-ux*t,z-az-uz*t));
  }
  return d;
}

type Item = [asset: string, lx: number, lz: number, yaw?: number, fit?: GroundFit];
/** Each place tells one small story with a handful of objects. Stop there; negative space is the point. */
const CLUSTERS: [string, Item[]][] = [
  ['cabin', [['chair', 1.7, 7.0, 1.2, 'tilt'], ['bucket', 2.7, 6.3, .4, 'tilt'], ['wheelbarrow', 5.7, 1.5, 2.6, 'tilt'], ['shovel', 5.6, -1.9, 1.3, 'tilt'], ['outhouse', -3.4, -18, .15], ['canline', -9.5, -7, 1.1, 'tilt']]],
  ['trailhead-board', [['picnic_table', 9, -2, 0]]],
  ['relay-hut', [['pallet', 3.6, 1.4, .5, 'tilt'], ['crate', 3.7, 1.5, .2, 'tilt'], ['drum', 3.5, -.4, 0], ['drum', 4.25, -.1, 2], ['toolbox', 1.9, 3.1, 1.4, 'tilt']]],
  ['lookout', [['crate', 3.8, -2, .3, 'tilt'], ['chair', -4.2, -3.5, .8, 'tilt']]],
  ['logging-camp', [['sawhorse', 3.8, 3.4, .4], ['stump_axe', -2.4, 2.4, 2], ['firewood', 6.2, 1.2, .4], ['wheelbarrow', -1.4, .2, 1.2, 'tilt'], ['pallet', -.4, -2, .9, 'tilt'], ['drum', 11, 5, .4], ['tire', 11, 8, 0, 'tilt']]],
  ['hunter-camp', [['antler_post', 2.6, 3.4, .5], ['bottles', 3.6, 1.0, 0, 'tilt'], ['chair', 2.9, -2.9, 2.5, 'tilt'], ['firewood', -6.2, 1.8, 1.4], ['canline', -11, -3, .3, 'tilt'], ['canline', 9.5, 7, -.5, 'tilt']]],
  ['chapel', [['totem', 2.6, 9.6, 0], ['totem', -2.8, 9.8, .4], ['bucket', -4.2, 2, .8, 'tilt'], ['shovel', -8.5, 4.6, 2, 'tilt']]],
  ['pumphouse', [['drum', -2.6, 1.2, .3], ['drum', -3.3, .7, 1.4], ['pallet', -2.9, 2.6, .5, 'tilt'], ['wheelbarrow', 3.4, 3.4, 2.2, 'tilt']]],
  ['well', [['bucket', 1.3, 1.4, .6, 'tilt']]],
  ['ruin', [['shovel', 5.6, 2.2, 1.1, 'tilt'], ['bucket', -4.6, 3.2, .3, 'tilt'], ['wheelbarrow', 6.2, -1.4, .8, 'tilt']]],
  ['graves', [['shovel', 2.48, 5.26, -.35, 'tilt']]],
  ['watertower', [['drum', 3.6, -2.4, .2], ['crate', -3.4, 2.6, .7, 'tilt']]],
  ['mine', [['toolbox', 2.4, 1.6, .4, 'tilt'], ['bucket', -2, 3.1, 1.4, 'tilt'], ['wheelbarrow', -5.8, 4.6, 2, 'tilt'], ['shovel', 2.6, 6.2, .8, 'tilt'], ['drum', 4.2, 7.3, .3]]],
];

// Guys reach far beyond the mast footprint. Once the paths are known, turn
// the tripod in place until all three anchors clear the approaches and verge.
if (WORLD_V2 && !shared) {
  const mast = poi('relay-mast'), anchors = worldAssets.mast.colliders.filter(c => c.tag === 'guy anchor');
  const yaw = mast.yaw;
  for (let i = 0; i < 24; i++) {
    const turn = yaw + i * Math.PI / 36;
    if (anchors.every(a => {
      const [x, z] = placeLocal({ ...mast, yaw: turn }, a.x!, a.z!);
      return offRoad(x, z) > ROAD.level + 1.1 && offPath(x, z) > 2.5 && distanceToTrails(x, z) > 1.75;
    })) { mast.yaw = turn; break; }
  }
}

/** The hides scatter() sited, whether or not their models are built yet. */
let hidden: PoiPlacement[] = [];
function scatter(): PoiPlacement[] {
  const out: PoiPlacement[] = [];
  const clearOfPlaces = (x: number, z: number, margin: number) => !POI_PLACEMENTS.some(p => p.pad && Math.hypot(p.x - x, p.z - z) < p.pad.radius + margin);
  // Reserve the boundary wall before placing furniture on the trails that cross it.
  const wallZ = 232, wallX = pathX(wallZ), dx = pathX(wallZ + 3) - pathX(wallZ - 3), len = Math.hypot(dx, 6);
  const wallNX = 6 / len, wallNZ = -dx / len;
  // The river cut and the blended skirts of building pads change the slope after the small pads are levelled.
  // Leave room for the whole base, including where the edge noise widens a skirt by 15%.
  const undisturbed = (x: number, z: number) =>
    (Math.hypot(x - wallX, z - wallZ) > 21 || Math.abs((x - wallX) * wallNZ - (z - wallZ) * wallNX) > 2)
    && !POI_PLACEMENTS.some(p => p.pad && Math.hypot(x - p.x, z - p.z) < p.pad.radius + p.pad.falloff * 1.15 + 2)
    && offRiver(x, z) > Math.max(26, 21 + 1.9 * Math.abs(landform(x, z) - waterHeightAt(z)));
  const benchSite = (x: number, z: number, relief: number) => {
    // A flat bench pad on the side of a cutting can leave a ledge across the trail.
    if (offPath(x, z) < 4 || offRoad(x, z) < 30 || distanceToTrails(x, z) < 2.2 || !undisturbed(x, z)) return false;
    if (Math.hypot(poi('mine').x - x, poi('mine').z - z) < 80 || out.some(o => Math.hypot(o.x - x, o.z - z) < 4)) return false;
    let lo = Infinity, hi = -Infinity;
    for (let a = 0; a < 8; a++) {
      const h = landform(x + Math.cos(a * .785) * 1.2, z + Math.sin(a * .785) * 1.2);
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    return hi - lo <= relief;
  };
  // Follow the same verge through each turn, 5 m from the centre line.
  let n = 0;
  const arcWest = roadArc(ROAD_ENDS[1].u) + 40, arcEast = roadArc(ROAD_ENDS[0].u) - 40;
  for (let s = arcWest; s <= arcEast; s += 34) {
    let x0 = roadUAtArc(s), at = roadBeside(x0, 5), x = at.x, z = at.z;
    // A pole is never set on a footpath that crosses the road: it moves a few metres along.
    for (const o of [3, -3, 6, -6, 9, -9]) if (distanceToTrails(x, z) < 1.4) { x0 = roadUAtArc(s + o); at = roadBeside(x0, 5); x = at.x; z = at.z; }
    if (distanceToTrails(x, z) < 1.4 || offRiver(x, z) < 11 || Math.abs(x0 - ROAD_CROSSING.x) < 50 || !clearOfPlaces(x, z, 4)) continue;
    out.push({ id: `pole-${n++}`, asset: 'pole', x, z, yaw: -Math.atan2(at.frame.tz, at.frame.tx) + (hash(x0, 3) - .5) * .06, draw: 220 });
  }
  // Bedrock breaks the surface only where the soil is really thin, in small groups.
  const CELLR = 70, rocks = ['rock_a', 'rock_b', 'rock_c', 'rock_d'];
  for (let gx = -6; gx <= 6; gx++) for (let gz = -6; gz <= 6; gz++) {
    const cx = (gx + .15 + hash(gx, gz) * .7) * CELLR, cz = (gz + .15 + hash(gz + 7, gx) * .7) * CELLR;
    const [u, v] = warped(cx, cz);
    if (!buildable(cx,cz,14) || rockMask(u, v) < .55) continue;
    const count = 1 + Math.floor(hash(gx * 5, gz * 3) * 3);
    for (let i = 0; i < count; i++) {
      const a = hash(gx + i, gz * 2) * 6.28, d = i ? 9 + hash(gz + i, gx) * 11 : 0, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (offRoad(x, z) < 14 || offRiver(x, z) < 14 || offPath(x, z) < 9 || !clearOfPlaces(x, z, 12)) continue;
      if (TRAIL_LINES.some(l => l.some(q => Math.hypot(q[0] - x, q[1] - z) < 9))) continue;
      if (out.some(o => o.asset.startsWith('rock_') && Math.hypot(o.x - x, o.z - z) < 11)) continue;
      out.push({ id: `rock-${gx}-${gz}-${i}`, asset: rocks[Math.floor(hash(gx + 11, gz - 5 + i) * 4)], x, z, yaw: hash(gx, gz + 31 + i) * 6.28, draw: 170 });
    }
  }
  // Road furniture belongs at the junctions: beside the road, never on it, facing it.
  TRAIL_LINES.forEach((line, t) => {
    const [x, z] = line[0];
    if (offRoad(x, z) < 6) {
      const foot = roadFoot(x, z, footScratch), fx = foot.u, sgn = roadFoot(line[Math.min(5, line.length - 1)][0], line[Math.min(5, line.length - 1)][1], footScratch).across >= 0 ? 1 : -1;
      const side = hash(t, 9) > .5 ? 1 : -1, arc = roadArc(fx);
      const onPath = (a: number, b: number) => distanceToTrails(a, b) < 1.6;
      const pick = (offsets: number[], across: number) => { for (const o of offsets) { const xs = roadUAtArc(arc + o), b = roadBeside(xs, sgn * across); if (!onPath(b.x, b.z) && !out.some(o => Math.hypot(o.x - b.x, o.z - b.z) < 1.8)) return { xs, b }; } return undefined; };
      const signAt = pick([3 * side, -5 * side, 8 * side, -8 * side], 5);
      if (signAt) out.push({ id: `sign-${t}`, asset: 'roadsign', x: signAt.b.x, z: signAt.b.z, yaw: hash(t, 4) * .4 - .2 + faceRoadYaw(signAt.xs, sgn) });
      const boxAt = t % 2 === 0 ? pick([-4.5 * side, 4.5 * side, -9 * side], 5) : undefined;
      if (boxAt) out.push({ id: `mailbox-${t}`, asset: 'mailbox', x: boxAt.b.x, z: boxAt.b.z, yaw: faceRoadYaw(boxAt.xs, sgn) });
    }
    // The hiking loop is furnished as a whole below; every other path by what it is: a cairn only on a long walk.
    if (TRAIL_META[t].kind === 'loop') return;
    let length = 0; for (let i = 1; i < line.length; i++) length += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
    if (length > 150) {
      cairn: for (const at of [.55, .4, .7]) {
        const k = Math.floor(line.length * at), q = line[k], p = line[k + 1] ?? q, ux = p[0] - q[0], uz = p[1] - q[1], ul = Math.hypot(ux, uz) || 1;
        for (const gap of [2, -2]) {
          const x = q[0] - uz / ul * gap, z = q[1] + ux / ul * gap;
          if (landSlope(x, z, .5) >= .12 || offRoad(x, z) <= 26 || offPath(x, z) < 3 || !undisturbed(x, z) || distanceToTrails(x, z) <= 1.4) continue;
          if (out.some(o => Math.hypot(o.x - x, o.z - z) < 1.5)) continue;
          out.push({ id: `cairn-${t}`, asset: 'cairn', x, z, yaw: hash(t, 2) * 6, fit: 'level' });
          break cairn;
        }
      }
    }
    // Somewhere to sit on a long walk, facing the path, on the first level spot past half way.
    if (length > 200) {
      search: for (const at of [.76, .7, .82, .64, .88, .58, .8, .67]) {
        const k = Math.floor(line.length * at), q = line[k], p = line[k + 1] ?? q, ux = p[0] - q[0], uz = p[1] - q[1], ul = Math.hypot(ux, uz) || 1;
        for (const side of [1, -1]) {
          const bx = q[0] + uz / ul * 2.5 * side, bz = q[1] - ux / ul * 2.5 * side;
          if (!benchSite(bx, bz, .16)) continue;
          out.push({ id: `bench-${t}`, asset: 'bench', x: bx, z: bz, yaw: Math.atan2(-uz / ul * side, ux / ul * side) });
          levelled.push({ x: bx, z: bz, radius: 1.5, falloff: 2.5 });
          break search;
        }
      }
    }
    // A hunter's stand overlooks a long path, back in the trees.
    if (length > 170) {
      const q = line[Math.floor(line.length * .35)], p = line[Math.floor(line.length * .35) + 1] ?? q, ux = p[0] - q[0], uz = p[1] - q[1], ul = Math.hypot(ux, uz) || 1;
      const sx = q[0] + uz / ul * 13, sz = q[1] - ux / ul * 13;
      for (let attempt = 0; attempt < 80; attempt++) {
        const angle = attempt * 2.399963, radius = attempt ? 1.4 * Math.sqrt(attempt) : 0;
        const x = sx + Math.cos(angle) * radius, z = sz + Math.sin(angle) * radius;
        if (offRiver(x,z) < 24 || offRoad(x,z) < 16 || offPath(x,z) < 7 || !clearOfPlaces(x,z,12)) continue;
        if (TRAIL_LINES.some(l=>l.some(q=>Math.hypot(q[0]-x,q[1]-z)<8))) continue;
        const samples = Array.from({length: 8}, (_, k) => landform(x + Math.cos(k * Math.PI / 4) * 2, z + Math.sin(k * Math.PI / 4) * 2));
        if (Math.max(...samples) - Math.min(...samples) > .13 || out.some(o=>Math.hypot(o.x-x,o.z-z)<8)) continue;
        out.push({id: `stand-${t}`, asset: 'deerstand', x, z, yaw: Math.atan2(ux, uz) + 1.57});
        break;
      }
    }
  });
  // A waymark beside every junction: where a path leaves the road, the main trail, the loop or another path.
  {
    const roomyAt = (x: number, z: number) => !out.some(o => Math.hypot(o.x - x, o.z - z) < 1.5) && !POI_PLACEMENTS.some(p => { if (!p.footprint) return false; const [fx, fz] = placeLocal(p, p.footprint.cx, p.footprint.cz); return Math.hypot(fx - x, fz - z) < Math.hypot(p.footprint.hx, p.footprint.hz) + 1; });
    const standable = (x: number, z: number, yard = false) => dryLand(x, z, 4) && offRiver(x, z) > 5 && landSlope(x, z, 2) < .5 && roomyAt(x, z) && distanceToTrails(x, z) > 1.3 && offRoad(x, z) > ROAD.level + .9 && (yard || clearOfPlaces(x, z, 1));
    JUNCTIONS.forEach((j, n) => {
      if (j.lines.every(l => TRAIL_META[l].kind === 'loop') && j.on !== 'road') return;
      const spots: [number, number][] = [];
      for (const along of [2.2, 4, 6, -2.2]) for (const side of [1, -1]) spots.push([j.x + j.dx * along - j.dz * 2.3 * side, j.z + j.dz * along + j.dx * 2.3 * side]);
      // Then further off the path and behind the junction: one close by a place (the chapel's) found no room in the first eight.
      for (const along of [3, 5, -3.5, -5]) for (const side of [1, -1]) for (const off of [3.4, 4.6]) spots.push([j.x + j.dx * along - j.dz * off * side, j.z + j.dz * along + j.dx * off * side]);
      // Where the path leaves the road, the post also stands on the verge beside it.
      if (j.on === 'road') { const f = roadFoot(j.x, j.z, footScratch); for (const o of [3, -3, 6, -6]) for (const side of [1, -1]) { const b = roadBeside(roadUAtArc(roadArc(f.u) + o), side * 5.3); spots.push([b.x, b.z]); } }
      const verge = spots.length;
      // A tight junction may have a building on one side and another
      // trail on the other. Look all the way around its outer verge.
      for (let k = 0; k < 24; k++) {
        const a = k * Math.PI / 12;
        spots.push([j.x + 7.5 * Math.cos(a), j.z + 7.5 * Math.sin(a)]);
      }
      for (const [i, [x, z]] of spots.entries()) {
        // A post can stand on the levelled yard itself. Only use that space
        // after checking the verge, and keep the footprint exclusion.
        if (!standable(x, z, i >= verge)) continue;
        out.push({ id: `mark-${n}`, asset: 'trailmarker', x, z, yaw: Math.atan2(j.dx, j.dz) + 1.57, fit: 'level' });
        return;
      }
    });
    // The hiking loop: waymarked all the way round, a cairn where it tops a rise, somewhere to sit now and then.
    const loop = TRAIL_LINES[LOOP_INDEX];
    if (loop) {
      const at: { x: number; z: number; ux: number; uz: number; s: number }[] = [];
      let run = 0, next = 0;
      for (let i = 1; i < loop.length; i++) {
        const dx = loop[i][0] - loop[i - 1][0], dz = loop[i][1] - loop[i - 1][1], l = Math.hypot(dx, dz) || 1;
        run += l;
        if (run >= next) { at.push({ x: loop[i][0], z: loop[i][1], ux: dx / l, uz: dz / l, s: run }); next += 8; }
      }
      const height = at.map(q => landform(q.x, q.z));
      const beside = (q: typeof at[number], gap: number, test: (x: number, z: number) => boolean) => {
        for (const side of [1, -1]) { const x = q.x - q.uz * gap * side, z = q.z + q.ux * gap * side; if (test(x, z)) return { x, z, side }; }
        return undefined;
      };
      // Waymarks about every 240 m.
      let lastMark = -1e9, marks = 0;
      at.forEach(q => { if (q.s - lastMark < 240) return; const spot = beside(q, 2.3, standable); if (!spot) return; lastMark = q.s; out.push({ id: `loopmark-${marks++}`, asset: 'trailmarker', x: spot.x, z: spot.z, yaw: Math.atan2(q.ux, q.uz) + 1.57, fit: 'level' }); });
      // A cairn at each rise the loop tops: the highest point within 60 m either way, standing 0.8 m clear of the lowest of the next 120 m.
      const summits: number[] = [];
      const cairnSite = (x: number, z: number) => landSlope(x, z, .5) < .06 && offRoad(x, z) > 26 && offRiver(x, z) > 30 && undisturbed(x, z) && standable(x, z);
      let cairns = 0, lastCairn = -1e9;
      for (let i = 8; i < at.length - 8; i++) {
        let top = true, low = Infinity;
        for (let k = -5; k <= 5; k++) { if (height[i + k] > height[i]) top = false; }
        for (let k = Math.max(0, i - 15); k <= Math.min(at.length - 1, i + 15); k++) low = Math.min(low, height[k]);
        if (!top || height[i] - low < .8 || at[i].s - lastCairn < 150) continue;
        summits.push(i);
        const spot = beside(at[i], 2.1, cairnSite);
        if (!spot) continue;
        lastCairn = at[i].s; out.push({ id: `cairn-loop-${cairns++}`, asset: 'cairn', x: spot.x, z: spot.z, yaw: hash(i, 2) * 6, fit: 'level' });
      }
      // When both verges are steep at every crest, search the shoulders of the same rises for a flat shelf.
      if (!cairns) {
        summit: for (const offset of [0, -1, 1, -2, 2]) for (const i of summits) {
          if (height[i] - height[i + offset] > .8) continue;
          for (const gap of [3, 4, 5]) {
            const spot = beside(at[i + offset], gap, cairnSite);
            if (!spot) continue;
            out.push({ id: 'cairn-loop-0', asset: 'cairn', x: spot.x, z: spot.z, yaw: hash(i, 2) * 6, fit: 'level' });
            break summit;
          }
        }
      }
      // A bench about every 600 m, on the first level spot beyond.
      let lastBench = -1e9, benches = 0;
      for (const q of at) {
        if (q.s - lastBench < 600) continue;
        const spot = beside(q, 2.5, (x, z) => standable(x, z) && benchSite(x, z, .12));
        if (!spot) continue;
        lastBench = q.s; out.push({ id: `bench-loop-${benches++}`, asset: 'bench', x: spot.x, z: spot.z, yaw: Math.atan2(-q.uz * spot.side, q.ux * spot.side) });
        levelled.push({ x: spot.x, z: spot.z, radius: 1.5, falloff: 2.5 });
      }
    }
    // A line of stepping stones beside each ford, so the crossing can be made dry-shod if you are careful.
    FORDS.forEach((f, n) => {
      // A bend can put the old fixed row of stones on the path or through a sign.
      // Keep the longest clear row on either bank of the walked line.
      let best: PoiPlacement[] = [];
      for (const gap of [2, -2, 2.8, -2.8, 3.6, -3.6]) {
        const row: PoiPlacement[] = [];
        for (let k = -3; k <= 3; k++) {
          const x = f.x + f.dx * k * 1.9 - f.dz * gap, z = f.z + f.dz * k * 1.9 + f.dx * gap;
          if (distanceToTrails(x, z) < 1.5 || !roomyAt(x,z) || offRoad(x,z)<6) continue;
          row.push({ id: `ford-${n}-${k + 3}`, asset: ['rock_a', 'rock_b', 'rock_c', 'rock_d'][(k + 8 + n) % 4], x, z, yaw: hash(n * 9 + k, 53) * 6.28, scale: .09 + hash(n + 3, k + 11) * .04, draw: 170 });
        }
        if (row.length > best.length) best = row;
        if (best.length === 7) break;
      }
      out.push(...best);
    });
  }
  // Crash rail where the road meets the stream, the only place anyone spent money on it. Each run picks up where the
  // bridge's own rail stops, closes in to the road edge, and ends turned down into the ground.
  for (const side of [-1, 1]) for (const dir of [-1, 1]) {
    const PANEL = 7.8, LENGTHS = 2, arc0 = roadArc(ROAD_CROSSING.x);
    // It begins exactly where the bridge's own rail ends (the same beam line, 2.9 m past the deck), then flares a little away from the road as it runs out, as crash rails do.
    const [sx, sz] = placeLocal(ROAD_CROSSING, dir * (BRIDGE_HALF_SPAN + 2.9), side * BRIDGE_RAIL);
    let ax = sx, az = sz;
    for (let m = 0; m < LENGTHS; m++) {
      const edge = BRIDGE_RAIL + .15 * Math.min(1, (m + 1) / 2), next = roadBeside(roadUAtArc(arc0 + dir * (18.9 + PANEL * (m + 1))), side * edge);
      const wantX = next.x - ax, wantZ = next.z - az, length = Math.hypot(wantX, wantZ);
      const ux = wantX / length, uz = wantZ / length, ex = ax + ux * PANEL, ez = az + uz * PANEL;
      let yaw = Math.atan2(-uz, ux), asset = 'guardrail';
      // Local +Z is the road face: (sin, cos) in world x, z.
      const flipped = Math.cos(yaw) * -side < 0;
      if (flipped) yaw += Math.PI;
      if (m === LENGTHS - 1) asset = flipped ? 'guardrail_endr' : 'guardrail_end';
      out.push({ id: `rail-${side}-${dir}-${m}`, asset, x: (ax + ex) / 2, z: (az + ez) / 2, yaw, fit: 'run' });
      ax = ex; az = ez;
    }
  }
  // Broken stone collects at the foot of the bank, never as floating shelves
  // halfway up the cut. Keep the open channel and bridge piers clear.
  for (let i = 0; i < 20; i++) {
    const bank = i % 2 ? 1 : -1, side = (i >> 1) % 2 ? 1 : -1;
    const [, z] = placeLocal(ROAD_CROSSING, 0, side * (12 + Math.floor(i / 4) * 8 + hash(i, 43) * 3));
    const x = riverX(z) + bank * (7.2 + hash(i, 41) * .5);
    if (offRiver(x, z) < 6.8) continue;
    out.push({id: `riprap-${i}`, asset: ['rock_a', 'rock_b', 'rock_c', 'rock_d'][i % 4], x, z,
      yaw: hash(i, 47) * 6.28, scale: .12 + hash(i, 49) * .1, draw: 170});
  }
  // Each object looks for the closest spot that actually works: off the path, on ground it can stand on, not in
  // something else. On another seed the ground differs, so nothing here can be trusted to a fixed coordinate.
  const REACH: Record<string, number> = { outhouse: 1.3, picnic_table: 1.5, canline: 3.8, totem: 1.4, fence: 2.4, wheelbarrow: 1.1, firewood: 1.3, sawhorse: 1.4, pallet: .9, crate: .6, drum: .45, chair: .7, bucket: .3, shovel: .9, bottles: .75, toolbox: .75, tire: .6, stump_axe: .7, antler_post: .6 };
  const standing = new Set(['outhouse', 'picnic_table', 'totem', 'antler_post', 'firewood']);
  const trail=distanceToTrails;
  const uneven = (x: number, z: number, reach: number) => { let lo = Infinity, hi = -Infinity; for (let a = 0; a < 8; a++) { const h = landform(x + Math.cos(a * .785) * reach, z + Math.sin(a * .785) * reach); lo = Math.min(lo, h); hi = Math.max(hi, h); } return hi - lo; };
  const sited: { x: number; z: number; r: number; asset: string }[] = [];
  const usable = (x: number, z: number, asset: string, reach: number, fit: GroundFit | undefined, host: PoiPlacement) => {
    if(!dryLand(x,z,reach+3)||landSlope(x,z,3)>.65)return false;
    if (trail(x, z) < reach + 1.1) return false;
    if(z>=MAIN_TRAIL_BOUNDS.south&&z<=MAIN_TRAIL_BOUNDS.north&&offPath(x,z)<reach+2.6)return false;
    if(host.id==='trailhead-board'){
      if(roadGap(x,z,reach+6.6)<reach+6.6 || Math.hypot(x-host.x,z-host.z)<8.5)return false;
    }
    // A host's footprint can contain open ground, but its posts, graves and walls
    // still occupy space. Test the exported solids before placing loose props.
    const dx = x - host.x, dz = z - host.z, c = Math.cos(host.yaw), n = Math.sin(host.yaw);
    const lx = dx * c - dz * n, lz = dx * n + dz * c;
    const catalog=worldAssets as Record<string,{colliders?:{kind:string; x?:number; z?:number; yaw?:number; halfX?:number; halfZ?:number; ax?:number; az?:number; bx?:number; bz?:number; radius?:number; minY:number}[]}>;
    // The mine's roof and side rock are a separate mesh sharing its transform.
    const solids=[...(catalog[host.asset]?.colliders??[]),...(host.id==='mine'?catalog.minerock?.colliders??[]:[])];
    for (const solid of solids) {
      if (solid.minY > .6) continue;
      let distance: number;
      if (solid.kind === 'box') {
        const co = Math.cos(solid.yaw ?? 0), si = Math.sin(solid.yaw ?? 0), u = lx - solid.x!, v = lz - solid.z!;
        distance = Math.hypot(Math.max(0, Math.abs(u * co - v * si) - solid.halfX!), Math.max(0, Math.abs(u * si + v * co) - solid.halfZ!));
      } else {
        const ux = solid.bx! - solid.ax!, uz = solid.bz! - solid.az!, t = Math.max(0, Math.min(1, ((lx - solid.ax!) * ux + (lz - solid.az!) * uz) / (ux * ux + uz * uz || 1)));
        distance = Math.hypot(lx - solid.ax! - ux * t, lz - solid.az! - uz * t) - solid.radius!;
      }
      if (distance < reach + .08) return false;
    }

    if (sited.some(o => Math.hypot(o.x - x, o.z - z) < o.r + reach + .25 && !(asset === 'crate' && o.asset === 'pallet' && Math.hypot(o.x-x,o.z-z)<.45))) return false;
    if (POI_PLACEMENTS.some(p => { if (p === host || !p.footprint) return false; const [fx, fz] = placeLocal(p, p.footprint.cx, p.footprint.cz); return Math.hypot(fx - x, fz - z) < Math.hypot(p.footprint.hx, p.footprint.hz) + reach; })) return false;
    // Keep loose tools on the level yard, clear of the slope at the edge.
    if (host.id === 'ruin' && asset === 'wheelbarrow' && Math.hypot(lx,lz)>6.5) return false;
    if (host.id === 'relay-hut' && asset === 'drum' && dist({x,z},poi('relay-mast')) > 16) return false;
    // The fixed outcrops flanking the adit extend into both sides of the yard.
    if (host.id === 'mine' && (Math.abs(lx) > 4 && lz < 5 || Math.hypot(lx, lz) + reach > 14)) return false;
    // The ground breaks up again beyond the tent clearing. Keep the whole
    // stack on its levelled side of the bank.
    if (host.id === 'hunter-camp' && asset === 'firewood' && Math.hypot(lx, lz) > 8) return false;
    if (asset === 'outhouse' && (offRoad(x,z) < 14 || offRiver(x,z) < 25 || trail(x,z) < 4 || Math.hypot(x-host.x,z-host.z) < 18)) return false;
    if (standing.has(asset)) return true;       // these get a small levelled patch of their own
    return fit === 'tilt' ? landSlope(x, z, 1.5) < .3 && uneven(x, z, reach) < .4 : uneven(x, z, reach) < .32;
  };
  for (const [id, items] of CLUSTERS) {
    const p = poi(id);
    items.forEach(([asset, lx, lz, yaw, fit], i) => {
      const reach = REACH[asset] ?? .6, [x0, z0] = placeLocal(p, lx, lz);
      let spot: [number, number] | undefined;
      for (let ring = 0; ring <= 8 && !spot; ring++) for (let k = 0; k < (ring ? 10 : 1); k++) {
        const a = k * .628 + ring, d = ring * .8, x = x0 + Math.cos(a) * d, z = z0 + Math.sin(a) * d;
        if (usable(x, z, asset, reach, fit, p)) { spot = [x, z]; break; }
      }
      if (!spot) return;
      sited.push({ x: spot[0], z: spot[1], r: reach, asset });
      if (standing.has(asset)) levelled.push({ x: spot[0], z: spot[1], radius: reach + .5, falloff: 3,
        ...(asset==='picnic_table'?{level:landform(spot[0],spot[1])}:{}) });
      out.push({ id: `${id}:${asset}:${i}`, asset, x: spot[0], z: spot[1], yaw: id==='trailhead-board'?Math.PI-Math.atan2(roadZ(spot[0]+.5)-roadZ(spot[0]-.5),1):p.yaw + (yaw ?? 0), fit });
    });
  }
  // The fold: a ring of dry stone wall round the thing in the middle, open towards the way in, down in two places.
  {
    const f = poi('fold'), R = 7.15, N = 10;
    for (let k = 0; k < N; k++) {
      if (k === 2) continue;   // the gateway, which faces local +z
      const a = (k + .5) / N * Math.PI * 2, [x, z] = placeLocal(f, Math.cos(a) * R, Math.sin(a) * R);
      // A path that comes to the fold is another gateway.
      if (distanceToTrails(x, z) < (landSlope(x, z, 2) > .2 ? 4 : 2.8)) continue;
      out.push({ id: `fold-wall-${k}`, asset: k === 6 || k === 9 ? 'wall_gap' : 'wall', x, z, yaw: f.yaw - (a + Math.PI / 2), fit: 'run' });
    }
  }
  // An old boundary wall crosses the main trail half way up the north leg, with the gap the path has always used.
  {
    for (const side of [-1, 1]) for (let k = 0; k < 4; k++) {
      const d = side * (3.6 + k * 4.42), x = wallX + wallNX * d, z = wallZ + wallNZ * d;
      if (offRiver(x, z) < 12 || !clearOfPlaces(x, z, 3)) break;
      // The wall has a gap for every path that crosses it, not only the main trail's.
      if (offPath(x,z) < 4.5 || distanceToTrails(x, z) < 2.9 || lakeDistance(x,z) < 34 || offRiver(x,z) < 32 || landSlope(x,z,3) > .16) continue;
      out.push({ id: `boundary-${side}-${k}`, asset: (k === 1 && side < 0) || (k === 3 && side > 0) ? 'wall_gap' : 'wall', x, z, yaw: Math.atan2(-wallNZ, wallNX), fit: 'run' });
    }
    // The same on the south leg: a bench where the trail tops the rise before the pump house.
    const zb = WORLD_V2 ? poi('pumphouse').z+30 : -332, bx = pathX(zb) + 2.4, bdx = pathX(zb + 2) - pathX(zb - 2);
    if (offRiver(bx, zb) > 36 && distanceToTrails(bx,zb) > 2.2 && clearOfPlaces(bx,zb,10) && landSlope(bx, zb, 1.5) < .35) { out.push({ id: 'bench-south', asset: 'bench', x: bx, z: zb, yaw: -Math.PI / 2 - Math.atan2(bdx, 4) }); levelled.push({ x: bx, z: zb, radius: 1.3, falloff: 2.5 }); }
  }
  // The closer the trail gets to the stones at its north end, the more of these stand beside it.
  (WORLD_V2 ? [poi('shrine').z-80,poi('shrine').z-55,poi('shrine').z-30,poi('shrine').z-15] : [318,352,380,402]).forEach((z, k) => {
    const side = k % 2 ? 1 : -1, x = pathX(z) + side * (3.1 + hash(z, 5) * .8);
    if (offRiver(x, z) < 12 || !clearOfPlaces(x, z, 2) || distanceToTrails(x,z)<2 || out.some(p=>Math.hypot(p.x-x,p.z-z)<4)) return;
    out.push({ id: `effigy-${k}`, asset: 'effigy', x, z, yaw: hash(z, 9) * 6.28 });
    levelled.push({ x, z, radius: 1.3, falloff: 2.5 });
  });
  // A lamp where the road has a reason for one: the tunnel mouths, the bus stop, the bridge, each junction. Positions are metres of
  // road, and a lamp stands 4.8 m off the centre line on the -z side, its arm over the road.
  {
    const arcs = new Set<number>([...ROAD_ENDS.map(e => roadArc(e.u) - e.side * 26), roadArc(ROAD_ENDS[0].u) - 52, roadArc(ROAD_CROSSING.x) - 26, roadArc(ROAD_CROSSING.x) + 26, roadArc(pathX(roadZ(0)) + 9), roadArc(poi('watertower').x) + 11]);
    TRAIL_LINES.forEach(line => { const [x, z] = line[0]; if (offRoad(x, z) < 6) arcs.add(roadArc(roadFoot(x, z, footScratch).u) + 8); });
    [...arcs].sort((a, b) => a - b).forEach((arc, k, all) => {
      if (k && arc - all[k - 1] < 30) return;
      // A steep cutting can bury the lamp footing on the verge. Stay
      // beside the junction but try the next few metres of road if needed.
      for (const step of [0, 2, -2, 4, -4]) {
        const x0 = roadUAtArc(arc + step), at = roadBeside(x0, -4.8), { x, z } = at;
        if (WORLD_V2 && Math.abs(arc - roadArc(ROAD_CROSSING.x)) > 40 && Math.abs(landform(x, z) - roadGradeAt(x0)) > 2.5) continue;
        if (offRiver(x, z) < 12 || offPath(x, z) < 3 || !clearOfPlaces(x, z, 2) || TRAIL_LINES.some(l => l.some(q => Math.hypot(q[0] - x, q[1] - z) < 2))) return;
        out.push({ id: `streetlight-${k}`, asset: 'streetlight', x, z, yaw: -Math.atan2(at.frame.tz, at.frame.tx), draw: 320 });
        break;
      }
    });
  }
  // Hunters levelled the ground under their stands before anything else.
  for (const s of out) if (s.asset === 'deerstand') levelled.push({ x: s.x, z: s.z, radius: 1.6, falloff: 3 });
  // Keep scattered props above the shoreline, including the margins of their
  // physical footprint. Small gravel at the river is deliberately exempt.
  const kept = out.filter(p => dryLand(p.x,p.z,p.id.startsWith('riprap-')?0:2) && landSlope(p.x,p.z,2)<.85);
  if (!WORLD_V2) return kept;
  const { reserved, skiff } = keepClear();
  // Then the sites that give the emptiest stretches of trail something to come upon, clear of all of it.
  const catalog = worldAssets as Record<string, { radius?: number }>;
  const main: [number, number][] = [];
  for (let z = MAIN_TRAIL_BOUNDS.south; z <= MAIN_TRAIL_BOUNDS.north; z += 6) main.push([pathX(z), z]);
  const wayside = placeWayside({ pois: POI_PLACEMENTS, scatter: kept, paths: [...TRAIL_LINES, main], height: landform, dry: dryLand,
    offRoad, offRiver, shore: coastDistance, reserved, radiusOf: asset => catalog[asset]?.radius ?? 1 });
  kept.push(...wayside.placements); levelled.push(...wayside.pads);
  // Hides last, so nothing else moves. pois draws the built ones; the others stand in (render/props/hides.ts).
  const hides = siteHides(kept, reserved, skiff);
  hidden = hides.placements; levelled.push(...hides.pads);
  return kept.concat(hides.placements.filter(p => Object.hasOwn(worldAssets, p.asset)));
}

/** Ground nothing scattered may take: ways in, parking, cases, the boat, where the run begins. */
function keepClear() {
  const at = (p: { x: number; z: number; yaw: number }, lx: number, lz: number, r: number) => { const [x, z] = placeLocal(p, lx, lz); return { x, z, r }; };
  const cabin = poi('cabin'), hut = poi('relay-hut'), mine = poi('mine'), pad = poi('landing-pad'), pump = poi('pumphouse'), camp = poi('hunter-camp');
  const [ex, ez] = entranceOf(pad.id), skiff = skiffSpot([pathX(MAIN_TRAIL_BOUNDS.south), MAIN_TRAIL_BOUNDS.south], pump);
  const reserved = [0, 1, 2, 3].map(slot => at(cabin, ...cabinBikeBay(slot), .9));
  reserved.push(at(cabin, ...SITE_OFFSETS.cabinBoard, 2), at(pad, ...SITE_OFFSETS.generator, 2), at(pad, ...SITE_OFFSETS.padCrate, 1.2),
    at(hut, -3.5, .6, 1.2), at(pump, 1.8, 3.42, 1.2), at(mine, 0, -5.38, 2),
    { x: ex, z: ez, r: 8 }, { x: camp.x, z: camp.z, r: 8 }, { x: mine.x, z: mine.z, r: 20 }, { x: skiff.x, z: skiff.z, r: 7 },
    { x: SPAWN.x, z: SPAWN.z, r: 4 });
  for (const p of POI_PLACEMENTS) { const spot = caseSite(p); if (spot) reserved.push({ x: spot.x, z: spot.z, r: 1.5 }); }
  return { reserved, skiff };
}

function siteHides(scattered: readonly PoiPlacement[], reserved: { x: number; z: number; r: number }[], skiff: { x: number; z: number }) {
  return placeHides({ seed: WORLD_SEED, pois: POI_PLACEMENTS, scatter: scattered, trails: TRAIL_LINES, mainX: pathX, main: MAIN_TRAIL_BOUNDS,
    height: landform, dry: dryLand, offRoad, offRiver, reserved, skiff });
}

export const SCATTER_PLACEMENTS: PoiPlacement[] = shared?.scatter ?? scatter();
/** Every hide on the island (game/sim/player/hide.ts), sited with the scatter; workers receive them in layoutPacket. */
export const HIDE_PLACEMENTS: PoiPlacement[] = shared?.hides ?? hidden;
export const HIDE_SITES: readonly HideSite[] = HIDE_PLACEMENTS.flatMap(p => hideSite(p) ?? []);

// Broken rock flanks the blasted face. The ledges are anchored to the level
// of the fixed mine pad. Loose fragments seat on the sloping bank individually.
// The worker sends these with the scatter so they share the island's instanced
// outcrops, measured mesh levels, collision and vegetation clearances.
if (WORLD_V2 && !shared) {
  const mine = poi('mine'), floor = landform(mine.x, mine.z) + (mine.pad?.rise ?? 0);
  // [stone, local x, local z, turn, scale, bed height]. +z points down the rails.
  const ledges: ['a' | 'b' | 'c' | 'd', number, number, number, number, number?][] = [
    ['d', -7.73, -.31, -.42, .77, -.19],
    ['c',  8.53, -.16, -.92, .74, -.12],
    ['b', -10.25, 1.58, .92, .63, -.11],
    ['d', 10.74, -.63, -.38, .72, -.1],
    ['d', -7.42, -2.87, .18, .91, 2.56],
    ['d',  7.95, -2.76, 2.17, .86, 2.13],
    ['b', -5.13, 2.18, .67, .22],
    ['a', -4.47, 2.85, -1.86, .094],
    ['c', -9.32, 3.68, .07, .165],
    ['b',  8.21, 4.23, 2.35, .223],
    ['a',  9.65, 3.96, 1.92, .125],
    ['b', 11.46, 2.98, 1.19, .092],
  ];
  ledges.forEach(([stone, lx, lz, turn, scale, bed], i) => {
    const [x, z] = placeLocal(mine, lx, lz);
    SCATTER_PLACEMENTS.push({ id: 'mine-bedrock-' + i, asset: 'rock_' + stone, x, z, yaw: mine.yaw + turn, scale,
      y: bed === undefined ? undefined : floor + bed, clearing: 4.12 * scale });
  });
}

// Walk the last few metres around the objects that actually stand there. Do this after siting the props so a small
// correction to a turn cannot move a bench, a junction or a ford. Workers receive these finished lines in layoutPacket.
function fitFootpaths() {
  const pad = poi('landing-pad'), [ex, ez] = entranceOf(pad.id), co = Math.cos(pad.yaw), si = Math.sin(pad.yaw);
  const camp = poi('hunter-camp'), c = Math.cos(camp.yaw), s = Math.sin(camp.yaw);
  for (const [t, line] of TRAIL_LINES.entries()) {
    const tail = line.length - 1, kind = TRAIL_META[t].kind;
    if (kind === 'loop' || tail < 3) continue;

    // The door is behind the sign. Bend the approach around it, then turn in between the sign and the row of lights.
    // Keep the actual door as a shared vertex so a second trail can leave from exactly the same spot.
    for (const end of [0, tail]) {
      if (Math.hypot(line[end][0] - ex, line[end][1] - ez) > 1) continue;
      const [x, z] = line[end ? tail - 3 : 3], side = (x - pad.x) * co - (z - pad.z) * si < 0 ? -1 : 1;
      const step = end ? -1 : 1;
      line[end] = [ex, ez];
      line[end + step] = placeLocal(pad, side * 1.55, 7.2);
      for (let j = end + 2 * step; j >= 0 && j <= tail; j += step) {
        const [u, v] = line[j], dx = u - pad.x, dz = v - pad.z;
        const lx = dx * co - dz * si, lz = dx * si + dz * co;
        if (Math.abs(lx) > 8.2 || lz > 9.6 || lz < 4) break;
        line[j] = placeLocal(pad, side * Math.max(1.35, Math.abs(lx)), Math.max(7.55, lz));
      }
    }

    // The 7 m routing cells can cut across a corner of the camp. The west side holds the tent and the east corner
    // has a narrow passage between the drying line and the bottles. Keep a through path on the same side of both.
    for (let i = tail - 1; i > 0; i--) {
      const dx = line[i][0] - camp.x, dz = line[i][1] - camp.z;
      if (Math.abs(dx) > 7 || Math.abs(dz) > 7) continue;
      const x = dx * c - dz * s, z = dx * s + dz * c;
      if (x < 0 && x > -4.9 && z > -4.6 && z < 2.8) line[i] = placeLocal(camp, -4.9, z);
      if (x <= 0 || x >= 4.8 || z <= 0 || z >= 3.8) continue;
      if (x > 3 && z < 2) {
        const [a, b] = line[i - 1], [u, v] = line[i + 1], bend = [placeLocal(camp, 4.3, .5), placeLocal(camp, 4.3, 3.8)];
        if ((a - u) * s + (b - v) * c > 0) bend.reverse();
        line.splice(i, 1, ...bend);
      } else line[i] = placeLocal(camp, x, 3.8);
    }

    // At a waypoint a cross path can double back over its own last cell. Give the two sides of a pinched hairpin
    // 1.1 m each around their common centre. Leave the fixed lines of stepping stones alone.
    if (kind !== 'cross') continue;
    for (let i = 3; i < line.length - 4; i++) {
      const a = line[i], b = line[i + 1], p = line[i - 2], q = line[i + 3];
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) > .8 || Math.hypot(p[0] - q[0], p[1] - q[1]) > 2.5) continue;
      if (FORDS.some(f => Math.hypot(a[0] - f.x, a[1] - f.z) < 10)) continue;
      const dx = a[0] + b[0] - p[0] - q[0], dz = a[1] + b[1] - p[1] - q[1], length = Math.hypot(dx, dz);
      if (length < 4.5) continue;
      const side = dz * (a[0] - b[0]) - dx * (a[1] - b[1]) < 0 ? -1 : 1, nx = side * dz / length, nz = -side * dx / length;
      for (let j = 0; j <= 1; j++) {
        const u = line[i - j], v = line[i + j + 1], d = Math.max(0, 1.1 - .5 * ((u[0] - v[0]) * nx + (u[1] - v[1]) * nz));
        line[i - j] = [u[0] + d * nx, u[1] + d * nz];
        line[i + j + 1] = [v[0] - d * nx, v[1] - d * nz];
      }
      i += 3;
    }
  }
}
if (!shared) fitFootpaths();

/** Send the finished pads too. Scatter levels the ground at benches, stands and other small props. */
export function layoutPacket(): LayoutPacket {
  return { seed: WORLD_SEED, places: POI_PLACEMENTS, ground: GROUND_PADS, pad: LANDING_PAD, routes: ROUTED,
    fords: FORDS, hole: PATH_HOLE, failed: ONWARD_FAILED_AT, scatter: SCATTER_PLACEMENTS, hides: HIDE_PLACEMENTS };
}

// ---- the supply cache and landing site ----
/** Landmarks where the airlift crew could have stashed a spare fuse. */
export const CACHE_CANDIDATES = ['hunter-camp', 'ruin', 'well', 'shrine', 'graves', 'fold'] as const;
/** The world seed picks one accessible landmark for the guaranteed cache. */
export const CACHE_ID: string = (() => {
  const ids = CACHE_CANDIDATES.filter(id => POI_PLACEMENTS.some(p => p.id === id));
  return ids[Math.min(ids.length - 1, Math.floor(hash(WORLD_SEED * .0291 + 7.1, WORLD_SEED * .0113 + 13.3) * ids.length))];
})();

/**
 * Where the helicopter lands: a flat, open spot 80 to 250 m from the relay hut (far enough that the call and the pad are two
 * trips, near enough that the call's noise and the pad's lights are one night's work), on the hut's side of the stream, on dry
 * ground with a walk to it (not beyond 90 m of the road or the main trail), clear of every place by 45 m and of the routes by 25.
 * The pad's front faces the nearest route.
 */
function locateLandingPad() {
  const hut = poi('relay-hut'), flatPad = (x: number, z: number) => 1 - Math.min(1, landSlope(x, z, 12) * 5);
  const side = (x: number, z: number) => Math.sign(x - riverX(z));
  // Trees within the pad's footprint: the mean tree density on a ring 14 m out and at the middle.
  const openness = (x: number, z: number) => {
    let sum = treeDensity(x, z);
    for (let k = 0; k < 8; k++) sum += treeDensity(x + Math.cos(k * .785) * 14, z + Math.sin(k * .785) * 14);
    return 1 - Math.min(1, sum / 9);
  };
  let best = -Infinity, at = { x: hut.x - 120, z: hut.z };
  for (let gx = -40; gx <= 40; gx++) for (let gz = -40; gz <= 40; gz++) {
    const x = gx * 11 + (hash(gx + 301, gz) - .5) * 8, z = gz * 11 + (hash(gz - 301, gx + 3) - .5) * 8, d = dist(hut, { x, z });
    if (WORLD_V2 && coastDistance(x,z) < beachWidth(x,z) + 22) continue;
    if (d < 80 || d > 250 || !buildable(x, z, 30) || offRiver(x, z) < 40 || sideChannelOffset(x, z) < 50 || side(x, z) !== side(hut.x, hut.z)) continue;
    const road = offRoad(x, z), trail = offPath(x, z);
    if (road < 25 || trail < 25 || Math.min(road, trail) > 90) continue;
    if (POI_PLACEMENTS.some(p => !p.asset.startsWith('minerock') && dist(p, { x, z }) < 45)) continue;
    const flat = flatPad(x, z);
    if (flat < .6) continue;
    const s = flat * 3 + openness(x, z) * 2 - Math.abs(d - 110) / 70 - Math.max(0,Math.hypot(x,z)-235)*.014 - Math.min(road, trail) * .01 + hash(gx * 2.7 + 301, gz * 1.9) * .2;
    if (s > best) { best = s; at = { x, z }; }
  }
  const toward = nearestRoute(at.x, at.z);
  return { ...at, yaw: Math.atan2(toward[0] - at.x, toward[1] - at.z) };
}
