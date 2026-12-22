/**
 * The finger posts at the trail junctions: where each stands, which way each arm points, what it says and how far it is on foot.
 * Pure: built from the layout. An arm points the way the path really leaves (taken a few metres along it, not the straight line to
 * the place, which may lie across the lake), names the next place reached that way and gives the walking distance.
 *
 * "The next place that way" is found on one graph of every walked line (the trails, the main trail, the road, the footbridge, the
 * strand to the boat). A place is only listed under the way out that is (nearly) its shortest way there, so no arm sends anybody
 * the long way round, and a way out with nothing to offer gets no arm rather than a dead-end name.
 */
import { JUNCTIONS, TRAIL_LINES, POI_PLACEMENTS, SCATTER_PLACEMENTS, placeLocal, roadLine } from './world-layout';
import { PLACES } from './places';
import { WAYSIDE_NAMES } from './wayside-sites';
import { MAIN_PATH, SKIFF } from './field-sites';
import { riverX } from './world-noise';
import { WORLD_V2 } from './world-flags';

export type SignArm = { /** Placement id of the place, and the board's words for it. */ place: string; label: string;
  /** Unit direction on the ground in which the path leaves. */ dx: number; dz: number; /** Walking distance, to the nearest 10 m. */ metres: number };
export type Signpost = { /** The waymark it stands in the place of, `mark-<n>`, and every waymark it replaces (two junctions a few paces apart share a post). */
  id: string; replaces: string[]; x: number; z: number; arms: SignArm[] };
export type SignLine = readonly (readonly [number, number])[];
export type SignTarget = { place: string; label: string; x: number; z: number; /** A path within this of the point has arrived. */ reach: number };
export type SignJunction = { id: string; /** Where the paths meet. */ x: number; z: number; /** Where its post stands (its waymark). */ post: { x: number; z: number } };

export const MAX_ARMS = 4;
/** Samples along the lines, and how near two samples are one (MERGE) or a step apart (LINK): paths that share their ground wander up to 3 m from each other. */
const STEP = 2.5, MERGE = 1.2, LINK = 3, CELL = 4;
/** The junction is the disk of this radius round where the paths meet; the direction of a way out is taken ALONG metres down its path. */
const DISK = 8, ALONG = 7;
/** Ways out within SPREAD of each other are one arm; two named arms within SAME are too close to read apart. */
const SPREAD = 30 * Math.PI / 180, SAME = 30 * Math.PI / 180;
/** A way that must set off this far from where it ends up is a hairpin back past the post, not a way out in that direction. */
const HAIRPIN = 75 * Math.PI / 180;
/** Junctions this close share one post; a place within HERE of the junction is where you already are. */
const GROUP = 9, HERE = 4;
/** An arm the shortest way does not use may still name a place if that way is at most this share, or this many metres, further. */
const DETOUR = .2, SLACK = 20;

export function buildPathNetwork(lines: readonly SignLine[]) {
  const x: number[] = [], z: number[] = [], next: number[][] = [];
  const cells = new Map<number, number[]>();
  const around = (px: number, pz: number, radius: number, visit: (n: number, d: number) => void) => {
    for (let i = Math.floor((px - radius) / CELL); i <= Math.floor((px + radius) / CELL); i++)
      for (let j = Math.floor((pz - radius) / CELL); j <= Math.floor((pz + radius) / CELL); j++)
        for (const n of cells.get(i * 65536 + j) ?? []) { const d = Math.hypot(x[n] - px, z[n] - pz); if (d <= radius) visit(n, d); }
  };
  const link = (a: number, b: number) => { if (a !== b && !next[a].includes(b)) { next[a].push(b); next[b].push(a); } };
  const nearest = (px: number, pz: number, radius: number) => {
    let best = -1, gap = Infinity;
    around(px, pz, radius, (n, d) => { if (d < gap) { gap = d; best = n; } });
    return best;
  };
  const add = (px: number, pz: number) => {
    const same = nearest(px, pz, MERGE);
    if (same >= 0) return same;
    const n = x.length, key = Math.floor(px / CELL) * 65536 + Math.floor(pz / CELL), bucket = cells.get(key);
    x.push(px); z.push(pz); next.push([]);
    if (bucket) bucket.push(n); else cells.set(key, [n]);
    return n;
  };
  for (const line of lines) {
    if (line.length < 2) continue;
    let last = add(line[0][0], line[0][1]);
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1], [bx, bz] = line[i], parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / STEP));
      for (let s = 1; s <= parts; s++) { const node = add(ax + (bx - ax) * s / parts, az + (bz - az) * s / parts); link(last, node); last = node; }
    }
  }
  // Where lines cross or run together, a walker steps from one to the other.
  for (let n = 0; n < x.length; n++) around(x[n], z[n], LINK, m => { if (m > n) link(n, m); });
  return {
    x, z, next, nearest,
    near(px: number, pz: number, radius: number) { const out: number[] = []; around(px, pz, radius, n => out.push(n)); return out; },
  };
}
export type PathNetwork = ReturnType<typeof buildPathNetwork>;

/** Dijkstra from several sources at once, each carrying a label. `visit` sees nodes nearest first and may return true to stop. */
function spread(net: PathNetwork, sources: readonly (readonly [node: number, metres: number, label: number])[],
  blocked: (n: number) => boolean, visit?: (n: number, metres: number, label: number) => boolean | void) {
  const metres = new Float64Array(net.x.length).fill(Infinity), prev = new Int32Array(net.x.length).fill(-1), label = new Int16Array(net.x.length);
  const heap: [number, number][] = [];
  const push = (d: number, n: number) => {
    heap.push([d, n]);
    for (let i = heap.length - 1; i > 0;) { const up = (i - 1) >> 1; if (heap[up][0] <= heap[i][0]) break; [heap[up], heap[i]] = [heap[i], heap[up]]; i = up; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        const a = i * 2 + 1, b = a + 1; let least = i;
        if (a < heap.length && heap[a][0] < heap[least][0]) least = a;
        if (b < heap.length && heap[b][0] < heap[least][0]) least = b;
        if (least === i) break;
        [heap[i], heap[least]] = [heap[least], heap[i]]; i = least;
      }
    }
    return top;
  };
  for (const [n, d, tag] of sources) if (d < metres[n]) { metres[n] = d; label[n] = tag; push(d, n); }
  while (heap.length) {
    const [d, n] = pop();
    if (d > metres[n]) continue;
    if (visit?.(n, d, label[n])) break;
    for (const m of net.next[n]) {
      const total = d + Math.hypot(net.x[m] - net.x[n], net.z[m] - net.z[n]);
      if (total >= metres[m] || blocked(m)) continue;
      metres[m] = total; prev[m] = n; label[m] = label[n]; push(total, m);
    }
  }
  return { metres, prev };
}

type Arm = { heading: number; dx: number; dz: number; exits: [number, number][]; name?: { target: SignTarget; metres: number } };
const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** One post's arms. `meet` is where its paths meet; `at` lists the targets reached at each network node. */
function armsAt(net: PathNetwork, meet: readonly { x: number; z: number }[], targets: readonly SignTarget[], nodes: readonly number[][], at: ReadonlyMap<number, number[]>): SignArm[] {
  const cx = meet.reduce((n, p) => n + p.x, 0) / meet.length, cz = meet.reduce((n, p) => n + p.z, 0) / meet.length;
  const inside = (n: number) => Math.hypot(net.x[n] - cx, net.z[n] - cz) <= DISK;
  // Walking distances are from where the paths meet, not from every sample round it.
  const starts = meet.flatMap(p => { const found = net.near(p.x, p.z, 2.5); return (found.length ? found : [net.nearest(p.x, p.z, 8)].filter(n => n >= 0))
    .map(n => [n, Math.hypot(net.x[n] - p.x, net.z[n] - p.z), 0] as const); });
  if (!starts.length) return [];
  const inner = spread(net, starts, n => !inside(n));
  const arms: Arm[] = [];
  const headingTo = (n: number) => Math.atan2(net.z[n] - cz, net.x[n] - cx);
  /**
   * The arm for the path that ends at `end` (reached through `via`): halfway between where it is ALONG metres from the junction and
   * where it ends up, which are the same but for a path that steps across onto another before it goes its way.
   */
  const armFor = (end: number, via: number) => {
    let point = end;
    for (let n = via; n >= 0 && inner.metres[n] >= ALONG; n = inner.prev[n]) point = n;
    const sets = headingTo(point), ends = headingTo(end);
    const dx = Math.cos(sets) + Math.cos(ends), dz = Math.sin(sets) + Math.sin(ends), length = Math.hypot(dx, dz) || 1, heading = Math.atan2(dz, dx);
    let arm = arms.filter(a => turn(a.heading, heading) < SPREAD).sort((a, b) => turn(a.heading, heading) - turn(b.heading, heading))[0];
    if (!arm) arms.push(arm = { heading, dx: dx / length, dz: dz / length, exits: [] });
    return arm;
  };
  // Where the paths leave the disk, the nearest first, so the trunk of each way sets its arm's direction.
  const exits = new Map<number, { metres: number; via: number }>();
  for (let n = 0; n < net.x.length; n++) {
    if (!Number.isFinite(inner.metres[n])) continue;
    for (const m of net.next[n]) {
      if (inside(m)) continue;
      const metres = inner.metres[n] + Math.hypot(net.x[m] - net.x[n], net.z[m] - net.z[n]);
      if (metres < (exits.get(m)?.metres ?? Infinity)) exits.set(m, { metres, via: n });
    }
  }
  for (const [n, e] of [...exits].sort((a, b) => a[1].metres - b[1].metres)) {
    let point = n;
    for (let m = e.via; m >= 0 && inner.metres[m] >= ALONG; m = inner.prev[m]) point = m;
    if (turn(headingTo(point), headingTo(n)) <= HAIRPIN) armFor(n, e.via).exits.push([n, e.metres]);
  }

  const shortest = targets.map(() => Infinity), found: { target: number; arm: number; metres: number }[] = [], here = new Set<string>();
  // A door inside the disk: a short stub that may never leave it.
  nodes.forEach((list, t) => {
    let best = -1;
    for (const n of list) if (best < 0 || inner.metres[n] < inner.metres[best]) best = n;
    if (best < 0 || !Number.isFinite(inner.metres[best])) return;
    shortest[t] = inner.metres[best];
    if (inner.metres[best] < HERE) here.add(targets[t].place);
    else found.push({ target: t, arm: arms.indexOf(armFor(best, inner.prev[best])), metres: inner.metres[best] });
  });
  const sources = arms.flatMap((a, i) => a.exits.map(([n, d]) => [n, d, i] as const));
  spread(net, sources, inside, (n, metres, arm) => {
    for (const t of at.get(n) ?? []) if (metres < shortest[t]) { shortest[t] = metres; found.push({ target: t, arm, metres }); }
  });
  const used = new Set<string>(here);
  for (const f of found.sort((a, b) => a.metres - b.metres)) {
    const arm = arms[f.arm], target = targets[f.target];
    if (arm.name || used.has(target.place) || f.metres > shortest[f.target]) continue;
    arm.name = { target, metres: f.metres }; used.add(target.place);
  }
  // A way out that is nobody's shortest way may still be a good second way somewhere.
  for (const arm of arms) {
    if (arm.name || !arm.exits.length) continue;
    spread(net, arm.exits.map(([n, d]) => [n, d, 0] as const), inside, (n, metres) => {
      const t = (at.get(n) ?? []).find(t => !used.has(targets[t].place) && metres <= shortest[t] + Math.max(SLACK, shortest[t] * DETOUR));
      if (t === undefined) return false;
      arm.name = { target: targets[t], metres }; used.add(targets[t].place);
      return true;
    });
  }
  const named = arms.filter(a => a.name).sort((a, b) => a.name!.metres - b.name!.metres);
  const kept = named.filter((a, i) => named.slice(0, i).every(b => turn(a.heading, b.heading) >= SAME)).slice(0, MAX_ARMS);
  return kept.map(a => ({ place: a.name!.target.place, label: a.name!.target.label, dx: a.dx, dz: a.dz, metres: Math.max(10, Math.round(a.name!.metres / 10) * 10) }));
}

/** The posts for a set of walked lines, junctions and places. */
export function planSignposts(lines: readonly SignLine[], junctions: readonly SignJunction[], targets: readonly SignTarget[]): Signpost[] {
  const net = buildPathNetwork(lines);
  const nodes = targets.map(t => { const near = net.near(t.x, t.z, t.reach); return near.length ? near : [net.nearest(t.x, t.z, 30)].filter(n => n >= 0); });
  const at = new Map<number, number[]>();
  nodes.forEach((list, t) => { for (const n of list) { const here = at.get(n); if (here) here.push(t); else at.set(n, [t]); } });
  const groups: SignJunction[][] = [];
  for (const j of junctions) {
    const near = groups.find(g => g.some(k => Math.hypot(k.x - j.x, k.z - j.z) < GROUP));
    if (near) near.push(j); else groups.push([j]);
  }
  const posts: Signpost[] = [];
  for (const group of groups) {
    const arms = armsAt(net, group, targets, nodes, at);
    // With nothing to say the plain waymark stays where it was.
    if (arms.length) posts.push({ id: group[0].id, replaces: group.map(j => j.id), x: group[0].post.x, z: group[0].post.z, arms });
  }
  return posts;
}

/** The words on a board: the map's name for the place without its article, in capitals. */
export const boardLabel = (name: string) => name.replace(/^the /i, '').toUpperCase();

let island: Signpost[] | undefined;
/** This island's posts, at the junction waymarks (built once, about .1 s while the buildings go up). */
export function islandSignposts(): Signpost[] {
  if (island) return island;
  if (!WORLD_V2) return island = [];
  const marks = new Map(SCATTER_PLACEMENTS.filter(p => p.asset === 'trailmarker').map(p => [p.id, p]));
  const junctions = JUNCTIONS.flatMap((j, n): SignJunction[] => { const m = marks.get(`mark-${n}`); return m ? [{ id: m.id, x: j.x, z: j.z, post: { x: m.x, z: m.z } }] : []; });
  // The rotting footbridge and the walk along the strand from the main trail's end are ways too.
  const bridge: SignLine = [[riverX(-35) - 12, -35], [riverX(-35) + 12, -35]], strand: SignLine = [MAIN_PATH[0], [SKIFF.x, SKIFF.z]];
  const wayside = new Set(SCATTER_PLACEMENTS.filter(p => p.asset in WAYSIDE_NAMES).map(p => p.id));
  // Nobody puts up a board for a windfall or an old tent: the sites beside the trails are for finding.
  const targets = PLACES.filter(p => !wayside.has(p.id)).map((p): SignTarget => {
    const poi = POI_PLACEMENTS.find(q => q.id === p.id), label = boardLabel(p.name);
    // A path has arrived at a building at its door; a place with no door (the bridge, the boat) at its middle.
    if (poi?.entrance) { const [x, z] = placeLocal(poi, ...poi.entrance); return { place: p.id, label, x, z, reach: 3 }; }
    return { place: p.id, label, x: p.x, z: p.z, reach: p.id === 'boat' ? 4 : 8 };
  });
  return island = planSignposts([...TRAIL_LINES, MAIN_PATH, roadLine(STEP), bridge, strand], junctions, targets);
}
