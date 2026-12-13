type Spot = { x: number; z: number };
type Node = Spot & { links: Set<Node> };
type Line = readonly (readonly [number, number])[];
export type TrailWalk = { points: Spot[]; metres: number };
export type TrailGuide = { route(from: Spot, to: Spot): TrailWalk | undefined };
const distance = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

/** Trace the paths printed on the survey. Keep the two off-trail approaches separate from the
 * actual walk so the map can show them in dashes. This is a hiking suggestion, not collision AI. */
export function* buildTrailGuide(lines: readonly Line[], budget: { over(): boolean }): Generator<void, TrailGuide> {
  const spacing = 5, join = 4.5;
  const nodes: Node[] = [], cells = new Map<number, Node[]>();
  const link = (a: Node, b: Node) => { if (a !== b) { a.links.add(b); b.links.add(a); } };
  const add = (x: number, z: number) => {
    const cell = Math.floor(x / join) * 65536 + Math.floor(z / join);
    // At a junction one sample can be in reach of BOTH lines. Returning the first
    // match alone left a 1.27 km way round a 223 m gap at the graves on seed 3903.
    let closest: Node | undefined, gap = join * join;
    const adjacent: Node[] = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const bucket = cells.get(cell + i * 65536 + j);
      if (bucket) for (const p of bucket) {
        const d = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (d < join * join) adjacent.push(p);
        if (d < gap) { gap = d; closest = p; }
      }
    }
    if (closest) { for (const p of adjacent) link(closest, p); return closest; }
    const p: Node = { x, z, links: new Set() };
    const bucket = cells.get(cell);
    if (bucket) bucket.push(p); else cells.set(cell, [p]);
    nodes.push(p); return p;
  };
  for (const line of lines) {
    if (line.length < 2) continue;
    let last = add(...line[0]);
    for (let i = 1; i < line.length; i++) {
      const [x, z] = line[i - 1], dx = line[i][0] - x, dz = line[i][1] - z;
      const n = Math.ceil(Math.hypot(dx, dz) / spacing);
      for (let s = 1; s <= n; s++) {
        const node = add(x + dx * s / n, z + dz * s / n);
        link(last, node); last = node;
      }
      if ((i & 31) === 0 && budget.over()) yield;
    }
    if (budget.over()) yield;
  }
  // This is a developer survey. A player's paper map never traces the walk to a hidden item.
  // A* has a narrow frontier on a branching path network. Close objectives need just a bearing.
  function nearest(at: Spot) {
    let best: Node | undefined, gap = 105 * 105;
    for (const p of nodes) {
      const d = (at.x - p.x) ** 2 + (at.z - p.z) ** 2;
      if (d < gap) { gap = d; best = p; }
    }
    return best;
  }
  return { route(from, to) {
    if (distance(from, to) < 38) return;
    const start = nearest(from), end = nearest(to);
    if (!start || !end || start === end) return;
    const via = new Map<Node, Node>(), cost = new Map([[start, 0]]), open = new Map([[start, distance(start, end)]]);
    while (open.size) {
      let q = start, best = Infinity;
      for (const [at, score] of open) if (score < best) { q = at; best = score; }
      open.delete(q);
      if (q === end) {
        const points: Spot[] = [];
        for (let p: Node | undefined = end; p; p = via.get(p)) points.push({ x: p.x, z: p.z });
        if (points.length < 3) return;
        return { points: points.reverse(), metres: distance(from, start) + cost.get(end)! + distance(end, to) };
      }
      for (const next of q.links) {
        const total = cost.get(q)! + distance(q, next);
        if (total >= (cost.get(next) ?? Infinity)) continue;
        cost.set(next, total); via.set(next, q); open.set(next, total + distance(next, end));
      }
    }
  } };
}
