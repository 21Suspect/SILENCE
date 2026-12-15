import type { Exit, ObjectiveEvent } from '../sim/objectives/objectives';
import type { Point } from '../sim/objectives/guide';

type Mode = 'away' | 'reading' | 'danger' | 'working' | 'riding' | 'walking';
const counts = () => ({ walking: 0, riding: 0, reading: 0, danger: 0, working: 0, stationary: 0, metres: 0 });
const point = (p: Point) => ({ x: Math.round(p.x), z: Math.round(p.z) });
const round = (v: number) => Math.round(v * 10) / 10;

/** Opt in with ?pacing. Keep this in memory on the developer's tab. Measures simulation
 * seconds, so fast-forwarding the clock at the pad does not count as a long journey. */
export function createTravelLog(me: string) {
  let total = counts(), leg = counts(), last: Point | undefined, from: Point | undefined;
  let start = 'Start', route: Exit | undefined, danger = false;
  const row = (end: string) => ({
    route, start, end, from, to: last && point(last),
    travelSeconds: round(leg.walking + leg.riding), metres: round(leg.metres),
  });
  const legs: ReturnType<typeof row>[] = [];
  function mark(end: string) {
    if (!last) return;
    if (leg.metres > 0) legs.push(row(end));
    leg = counts(); start = end; from = point(last);
  }
  function tick(dt: number, p: Point, next: Exit | undefined, mode: Mode) {
    if (mode === 'away') {
      if (last) mark('Break');
      last = undefined; danger = false;
      return;
    }
    if (dt <= 0) return;
    let d = last ? Math.hypot(p.x - last.x, p.z - last.z) : 0;
    // A respawn or developer teleport is a boundary, never distance covered by the player.
    if (!last || d > dt * 13 + .75) {
      if (last) mark('Relocated');
      last = { x: p.x, z: p.z }; from = point(p);
      d = 0;
    }
    if (next !== route) { if (leg.metres > 0) mark('Plan changed'); route = next; }
    if (danger !== (mode === 'danger')) {
      danger = mode === 'danger'; mark(danger ? 'Listener close' : 'Clear');
    }
    last.x = p.x; last.z = p.z;
    total.metres += d; leg.metres += d;
    const category = (mode === 'walking' || mode === 'riding') && d < .1 * dt ? 'stationary' : mode;
    total[category] += dt; leg[category] += dt;
  }
  function event(e: ObjectiveEvent) {
    if ('player' in e && e.player !== me && e.type !== 'escaped') return;
    switch (e.type) {
      case 'case-opened': mark(e.found ? 'Found ' + e.found : 'Empty case'); break;
      case 'picked-up': mark('Took ' + e.kind); break;
      case 'fitted': case 'pad-fitted': mark('Fitted ' + e.part); break;
      case 'pump-started': case 'signal-sent': case 'escaped': case 'banked':
      case 'fuse-inserted': case 'generator-started': case 'pad-refueled': mark(e.type); break;
    }
  }
  return {
    tick, mark, event,
    reset() { last = from = undefined; total = counts(); leg = counts(); legs.length = 0; start = 'Start'; danger = false; },
    report() {
      const all = last && leg.metres ? [...legs, row('Now')] : legs.slice();
      return {
        totals: Object.fromEntries(Object.entries(total).map(([k, v]) => [k, round(v)])),
        longWalks: all.filter(r => r.travelSeconds >= 60).sort((a, b) => b.travelSeconds - a.travelSeconds),
        legs: all,
      };
    },
  };
}
