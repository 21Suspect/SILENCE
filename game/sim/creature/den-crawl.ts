import type { MountainLair } from '../world/lair';
import { smooth } from '../world/world-noise';

export const REST_DEPTH = 15, CALL_AT_LIP = 4.65, DESCENT_SECONDS = 16.8;

/** Travel the worn stone out of the hollow, stop on the lip to listen,
 * then pick up speed in two bursts. The last bend straightens on the
 * walkable scree where normal foot and route planning can take over. */
export function denCrawl(den: MountainLair, seconds: number) {
  const lip = smooth(seconds, 0, 5.2);
  const drop = smooth(seconds, 6.35, 10.85);
  const run = smooth(seconds, 10.99, DESCENT_SECONDS);
  const depth = REST_DEPTH - (REST_DEPTH + 1.1) * lip - 14.9 * drop - 28 * run;
  const u = -depth, side = den.side;
  const x = den.x + side * (1.7 * Math.sin(u * .15) + .43 * Math.sin(u * .31));
  const yaw = Math.PI - Math.atan(side * (.255 * Math.cos(u * .15) + .1333 * Math.cos(u * .31)));
  const rear = smooth(seconds, 4.18, 5.1) * (1 - smooth(seconds, 6.12, 6.77));
  return {x, z: den.z + depth, yaw, rear, done: seconds >= DESCENT_SECONDS};
}
