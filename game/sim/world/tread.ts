/**
 * Where hikers stepped in the last few seconds, for the low plants to stay down and rise again (docs/forest.md section 8):
 * a few points a walker, the newest under their feet. Pure (no three.js): render/world/walk-bend.ts hands them to the plants.
 */
export const TREAD = {
  /** Metres between points: the plants' press reaches .75 m, so a trail at this spacing is unbroken. */
  spacing: .6,
  /** Seconds a plant stays down once left, and when it has risen. */
  hold: .7, life: 2.8,
  /** Only walkers within this of the eye leave a trail: further off the low plants are a few pixels. */
  range: 24,
} as const;

export type TreadPoint = { x: number; y: number; z: number; strength: number };
type Step = { x: number; y: number; z: number; age: number };
type Trail = { steps: Step[]; here?: { x: number; y: number; z: number } };

const clamp01 = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v;
/** How pressed a point left `age` seconds ago still is: down a moment, then rising smoothly. */
export function treadFade(age: number) {
  const t = clamp01((age - TREAD.hold) / (TREAD.life - TREAD.hold));
  return 1 - t * t * (3 - 2 * t);
}

export function createTread() {
  const trails = new Map<string, Trail>();
  return {
    step(dt: number, walkers: readonly { id: string; x: number; y: number; z: number }[], eyeX: number, eyeZ: number) {
      if (!(dt > 0)) return;
      for (const [id, trail] of trails) {
        trail.here = undefined;
        for (const s of trail.steps) s.age += dt;
        while (trail.steps.length && trail.steps[trail.steps.length - 1].age >= TREAD.life) trail.steps.pop();
        if (!trail.steps.length) trails.delete(id);
      }
      for (const w of walkers) {
        if ((w.x - eyeX) ** 2 + (w.z - eyeZ) ** 2 > TREAD.range ** 2) continue;
        let trail = trails.get(w.id);
        if (!trail) trails.set(w.id, trail = { steps: [] });
        trail.here = { x: w.x, y: w.y, z: w.z };
        const last = trail.steps[0];
        // Still on the newest point: it has not been left, so it does not age.
        if (last && Math.hypot(w.x - last.x, w.z - last.z) < TREAD.spacing) last.age = 0;
        else trail.steps.unshift({ x: w.x, y: w.y, z: w.z, age: 0 });
      }
    },
    /** At most `max` points, shared among the trails; the oldest of a full share fade out before they are dropped. */
    points(max: number): TreadPoint[] {
      const list: TreadPoint[] = [];
      if (!trails.size) return list;
      // One of a walker's share is the point under their feet.
      const share = Math.max(1, Math.floor(max / trails.size)) - 1;
      for (const { steps, here } of trails.values()) {
        if (here) list.push({ ...here, strength: 1 });
        const progress = here && steps[0] ? clamp01(Math.hypot(here.x - steps[0].x, here.z - steps[0].z) / TREAD.spacing) : 0;
        if (steps.length > share) steps.length = share;
        for (let i = 0; i < steps.length; i++) {
          const s = steps[i], strength = Math.min(treadFade(s.age), clamp01((share - i - progress) / 3));
          if (strength > .01) list.push({ x: s.x, y: s.y, z: s.z, strength });
        }
      }
      if (list.length > max) list.length = max;
      return list;
    },
    clear() { trails.clear(); },
  };
}
