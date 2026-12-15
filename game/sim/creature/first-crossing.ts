import type { Vec2 } from './creature-brain';

type Track = readonly [number, number][];

/** Follow the ground around a bend. A tangent projected from the hiker's
 * current step can put a crossing in the trees on the wrong side of a turn. */
export function trackAhead(tracks: readonly Track[], from: Vec2, heading: Vec2, reach: number) {
  let best = Infinity, at = 0, step = 1, line: Track | undefined;
  for (const track of tracks) for (let i = 1; i < track.length; i++) {
    const [x,z] = track[i-1], dx = track[i][0] - x, dz = track[i][1] - z;
    const length = dx*dx + dz*dz;
    if (!length) continue;
    const u = Math.max(0, Math.min(1, ((from.x-x)*dx + (from.z-z)*dz) / length));
    const gap = (x + dx*u - from.x)**2 + (z + dz*u - from.z)**2;
    if (gap > 25) continue;
    const dot = (heading.x*dx + heading.z*dz) / Math.sqrt(length);
    const cost = gap + 10 * (1 - Math.abs(dot));
    if (Math.abs(dot) < .6 || cost >= best) continue;
    best = cost; line = track; step = dot < 0 ? -1 : 1; at = step > 0 ? i : i-1;
  }
  if (!line) return;
  let p = from;
  for (let i = at; line[i]; i += step) {
    const [x,z] = line[i], d = Math.hypot(x-p.x,z-p.z);
    if (d >= reach) return { x: p.x + (x-p.x)*reach/d, z: p.z + (z-p.z)*reach/d };
    reach -= d; p = { x,z };
  }
}

/**
 * One crossing after dark. Count time spent exploring, so a player
 * studying the board for a minute gets the same chance to see it as a runner.
 * A sighting in the wild counts too. A missed pass can get one more chance.
 */
export function createFirstCrossing(random: () => number) {
  const first = 6 + random() * 6, distance = 10 + random() * 8;
  const side = random() < .5 ? 1 : -1;
  let outside = 0, travelled = 0, passes = 0, next = first, finished = false, patrolAt = 0;
  return {
    get finished() { return finished; },
    get passes() { return passes; },
    finish() { finished = true; },
    ready(dt: number, speed: number) {
      if (finished) return false;
      const step = Math.min(.1, Math.max(0, dt));
      outside += step;
      travelled += step * Math.min(7, Math.max(0, speed));
      if (outside < next || (travelled < distance && outside < first + 10)) return false;
      // Space out failed stance searches in dense forest or at the water's edge.
      next = outside + .55;
      return true;
    },
    /** A patrol leg is fixed for long enough to lose a hiker who changes course. */
    patrolDue() { return outside >= patrolAt; },
    patrolling() { patrolAt = outside + 35 + random()*15; },
    /** A fixed line across the path. After it sets off, only sounds can
     * change where the Listener goes. Turning the camera cannot steer it. */
    line(from: Vec2, heading: Vec2, speed: number, tracks: readonly Track[]) {
      const sign = passes ? -side : side;
      const reach = 40 + random() * 6;
      const ahead = 18 + random() * 4 + Math.min(35, speed * 9.5);
      const mid = trackAhead(tracks, from, heading, ahead) ??
        { x: from.x + heading.x * ahead, z: from.z + heading.z * ahead };
      const flank = (side: number) => ({
        x: from.x + heading.x * 13 + heading.z * reach * side,
        z: from.z + heading.z * 13 - heading.x * reach * side,
      });
      const starts = [flank(sign),flank(-sign)];
      const distance = (p: Vec2) => Math.hypot(p.x-mid.x,p.z-mid.z);
      // Favour the inside of a bend. On straights the seed picks the side.
      if (distance(starts[0]) > distance(starts[1])+6) starts.reverse();
      return { starts, mid };
    },
    started() {
      passes++;
      if (passes >= 2) finished = true;
      next = outside + 42 + random() * 10;
    },
  };
}
