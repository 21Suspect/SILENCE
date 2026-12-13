import { coastZ } from './coastal-geography';
import { MAIN_TRAIL_BOUNDS, placeLocal, POI_PLACEMENTS } from './world-layout';
import { channelOffset, pathX } from './world-noise';

// The printed survey and the path planner need the same spine as vegetationExclusion and the
// ground shader. The main trail is analytic, so it isn't one of the generated spur polylines.
export const MAIN_PATH: [number, number][] = [];
for (let z = MAIN_TRAIL_BOUNDS.south; z < MAIN_TRAIL_BOUNDS.north; z += 5) MAIN_PATH.push([pathX(z), z]);
MAIN_PATH.push([pathX(MAIN_TRAIL_BOUNDS.north), MAIN_TRAIL_BOUNDS.north]);

// Follow the main trail to the sea, then west along the strand. Keep the two noisy engine
// stations distinct and stay clear of the stream. Set the outboard in the shallows
// while the starting handle stays within reach from the waterline.
export const SKIFF = (() => {
  const [end] = MAIN_PATH;
  const pump = POI_PLACEMENTS.find(p => p.id === 'pumphouse');
  let best = Infinity, at = { x: end[0] - 25, z: end[1] - 14 };
  for (let x = end[0] - 24; x >= end[0] - 67; x -= 2) {
    const z = coastZ(x) - 3.55;
    const gradient = Math.abs(coastZ(x + 2) - coastZ(x - 2)) / 4;
    const clear = pump ? Math.hypot(x - pump.x, z - pump.z) : Infinity;
    const cost = Math.hypot(x - end[0], z - end[1]) + gradient * 22 +
      5 * Math.max(0, 40 - clear) + 10 * Math.max(0, 30 - channelOffset(x, z));
    if (cost < best) { best = cost; at = { x, z }; }
  }
  return at;
})();

// Keep the plan view, the physical assembly and its prompt on one set of anchors.
function fixture(id: string, side: number, along: number, reach: number) {
  const place = POI_PLACEMENTS.find(p => p.id === id)!;
  const [x, z] = placeLocal(place, side, along);
  const [tx, tz] = placeLocal(place, side, along + reach);
  return { x, z, yaw: place.yaw, target: { x: tx, z: tz } };
}
/** Distance from the first timber set's model origin to the fixed gallery sill. */
export const MINE_GATE_DEPTH = 5.38;
export const FITTINGS = {
  pump: fixture('pumphouse', 1.8, 3.42, .4),
  gate: fixture('mine', 0, -MINE_GATE_DEPTH, .37),
  boat: { ...SKIFF, yaw: 0, target: { x: SKIFF.x, z: SKIFF.z + 2.24 } },
};
export const MOORINGS = [
  { x: SKIFF.x - 1.82, z: SKIFF.z + 3.2, yaw: -.23, tall: false },
  { x: SKIFF.x + 1.82, z: SKIFF.z + 4.1, yaw: .78, tall: true },
];
