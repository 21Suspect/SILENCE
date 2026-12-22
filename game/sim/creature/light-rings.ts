/**
 * A burning flare as the Listener knows it: a ring it will not put its middle into (docs/next-level.md section 3). Pure
 * geometry and cheap (an island holds five flares), so its mind and the body that walks for it keep to the same edge.
 * Navigation is told nothing: the way round is made of waypoints.
 */
export type LightRing = { x: number; z: number; r: number };
type Spot = { x: number; z: number };

/** Metres its middle keeps outside a ring: its stance reaches about 3 m and its head 1.1 m ahead, so the flame stays before its face. */
export const RING_STANDOFF = 2;

/** The ring, widened by `margin`, that p is inside of, if any. */
export function ringAt(rings: readonly LightRing[], p: Spot, margin = 0): LightRing | undefined {
  for (const o of rings) if ((p.x - o.x) ** 2 + (p.z - o.z) ** 2 < (o.r + margin) ** 2) return o;
  return undefined;
}

/** The nearest spot outside every ring widened by `margin`: the shortest way out of the light. `toward` picks a side from dead centre. */
export function outOfRings(rings: readonly LightRing[], p: Spot, margin: number, toward?: Spot): Spot {
  let x = p.x, z = p.z;
  // Rings can overlap: out of one may be into another. A few passes settle it.
  for (let pass = 0; pass < 4; pass++) {
    const o = ringAt(rings, { x, z }, margin);
    if (!o) break;
    let dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz);
    if (d < .01) { dx = toward ? toward.x - o.x : 1; dz = toward ? toward.z - o.z : 0; d = Math.hypot(dx, dz); if (d < .01) { dx = d = 1; dz = 0; } }
    const out = o.r + margin + .05;
    x = o.x + dx / d * out; z = o.z + dz / d * out;
  }
  return { x, z };
}

/**
 * Where to head so that the walk from `from` to `to` goes round the light, not through it. `to` itself (the same object) when
 * the way is clear; a spot inside a ring is first moved out to its edge. From inside a ring, walking outward counts as clear.
 */
export function skirt(rings: readonly LightRing[], from: Spot, to: Spot, margin = RING_STANDOFF): Spot {
  if (!rings.length) return to;
  const goal = ringAt(rings, to, margin) ? outOfRings(rings, to, margin, from) : to;
  const dx = goal.x - from.x, dz = goal.z - from.z, l2 = dx * dx + dz * dz;
  if (l2 < 1e-4) return goal;
  // The first ring the straight walk would cut into.
  let block: LightRing | undefined, first = Infinity;
  for (const o of rings) {
    const d = Math.hypot(from.x - o.x, from.z - o.z), t = Math.max(0, Math.min(1, ((o.x - from.x) * dx + (o.z - from.z) * dz) / l2));
    if (Math.hypot(from.x + dx * t - o.x, from.z + dz * t - o.z) < Math.min(o.r + margin - .35, d - .05) && t < first) { first = t; block = o; }
  }
  if (!block) return goal;
  // Round the shorter side: as far as the tangent point, and at the edge a stride further round.
  const R = block.r + margin + .4, d = Math.hypot(from.x - block.x, from.z - block.z);
  const a = Math.atan2(from.x - block.x, from.z - block.z), turn = Math.atan2(goal.x - block.x, goal.z - block.z) - a;
  const short = Math.atan2(Math.sin(turn), Math.cos(turn)), tangent = Math.acos(Math.min(1, R / Math.max(d, .01)));
  const step = Math.min(Math.abs(short), Math.max(tangent, 4.5 / R));
  // Close in, the stride round is aimed wide: chasing a point on the circle itself would spiral in toward the flame.
  const reach = step > tangent ? R / Math.cos(Math.min(step, .8)) : R, c = a + Math.sign(short || 1) * step;
  return outOfRings(rings, { x: block.x + Math.sin(c) * reach, z: block.z + Math.cos(c) * reach }, margin, from);
}
