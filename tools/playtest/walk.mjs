/**
 * A player's legs for the escape playtest (tools/playtest/escape.mjs): the same walking the engine does (the player's own
 * speeds, acceleration and slopes from game/sim/player/locomotion.ts, the stamina model, moveCharacter against the real
 * colliders: trees, buildings, stair treads), and a planner to give it somewhere to go, since a player looks at the island
 * and the bot has to be told.
 *
 * Two planners, as a person uses two kinds of looking:
 *  - coarse: A* over 4 m cells of terrain only (water deeper than a wade, slopes the character slides down), preferring trails.
 *    Long trips are walked along it. It knows nothing of trees or walls.
 *  - fine: A* over a 0.25 m lattice near the goal where every step is *simulated* with moveCharacter from where the last one
 *    ended, so a stair, a door, a gap between trunks or a wall is what the real physics says it is, and a goal 15 m up a lookout
 *    tower is found by climbing its treads. That is what "reachable" means here: a path the physics lets a body walk.
 */
import * as THREE from 'three';
import { game, heightAt } from './world.mjs';
const { createStamina } = await import('../../game/sim/player/stamina.ts');
const { createLocomotion, slopeAlong, targetSpeed, LOCOMOTION } = await import('../../game/sim/player/locomotion.ts');
const { waterDepthAt, wadeSpeedFactor, limitWading } = await import('../../game/sim/world/water-depth.ts');
const { lineOfSight } = await import('../../game/render/props/interaction.ts');

const W = game.world, C = game.collision;
export const FRAME = 1 / 20, EYE = LOCOMOTION.standHeight;

/** A binary min-heap of [priority, value]. */
class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(p, v) {
    const a = this.a; let i = a.length; a.push([p, v]);
    while (i > 0) { const j = (i - 1) >> 1; if (a[j][0] <= a[i][0]) break; [a[i], a[j]] = [a[j], a[i]]; i = j; }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last; let i = 0;
      for (;;) {
        let m = i; const l = 2 * i + 1, r = l + 1;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]]; i = m;
      }
    }
    return top[1];
  }
}

// ---- the coarse planner ---------------------------------------------------------------------------------------------
const CELL = 4, SLOPE = .7, MAX_DEPTH = .8, LIMIT = 520;
const cells = new Map();
const cellAt = (ix, iz) => {
  const key = ix * 4096 + iz; let c = cells.get(key);
  if (!c) { const x = ix * CELL, z = iz * CELL; c = { ix, iz, x, z, h: heightAt(x, z), depth: waterDepthAt(x, z), trail: W.vegetationExclusion(x, z) }; cells.set(key, c); }
  return c;
};
const dry = c => c.depth <= MAX_DEPTH;
// A replan can begin inside a blocked area. It may move out of the area, but smoothing
// the route must never put the same blocked shortcut back into the plan.
function crossesBlocked(a, b, blocked) {
  const dx = b.x - a.x, dz = b.z - a.z;
  for (const q of blocked) {
    const x = q.x - a.x, z = q.z - a.z;
    const t = Math.min(1, (x * dx + z * dz) / (dx * dx + dz * dz || 1));
    if (t > 0 && Math.hypot(x - dx * t, z - dz * t) < q.r) return true;
  }
  return false;
}
/** One metre steps catch narrow gullies that the four metre cell centres can straddle. */
function lineWalkable(a, b, blocked) {
  if (crossesBlocked(a, b, blocked)) return false;
  const d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(d));
  let prev = heightAt(a.x, a.z);
  for (let i = 1; i <= n; i++) {
    const x = a.x + (b.x - a.x) * i / n, z = a.z + (b.z - a.z) * i / n, h = heightAt(x, z);
    if (waterDepthAt(x, z) > MAX_DEPTH || Math.abs(h - prev) / (d / n) > SLOPE * 1.15) return false;
    prev = h;
  }
  return true;
}
function nearestDry(x, z) {
  const ix = Math.round(x / CELL), iz = Math.round(z / CELL);
  for (let r = 0; r <= 8; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
    if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
    const c = cellAt(ix + dx, iz + dz); if (dry(c) && Math.hypot(c.x, c.z) < LIMIT) return c;
  }
  return undefined;
}
/** Terrain-only route from a to b as a list of points; undefined when the coarse map has none. */
export function planCoarse(a, b, blocked = []) {
  const s = nearestDry(a.x, a.z), g = nearestDry(b.x, b.z);
  if (!s || !g) return undefined;
  const heap = new Heap(), best = new Map(), from = new Map(), key = c => c.ix * 4096 + c.iz;
  best.set(key(s), 0); heap.push(0, s);
  const done = new Set();
  let expanded = 0, reached = false;
  while (heap.size && expanded < 200000) {
    const c = heap.pop(), k = key(c);
    if (done.has(k)) continue; done.add(k); expanded++;
    if (c === g) { reached = true; break; }
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      if (!dx && !dz) continue;
      const n = cellAt(c.ix + dx, c.iz + dz); if (!dry(n) || Math.hypot(n.x, n.z) > LIMIT) continue;
      // Blocked stretches may be left but not entered.
      if (blocked.length && crossesBlocked(c, n, blocked)) continue;
      const d = Math.hypot(dx, dz) * CELL;
      if (Math.abs(n.h - c.h) / d > SLOPE) continue;
      const cost = best.get(k) + d * (1 + n.depth * 2.2) / (n.trail >= .25 ? 1 : .8), nk = key(n);
      if (cost < (best.get(nk) ?? Infinity) && lineWalkable(c, n, blocked)) { best.set(nk, cost); from.set(nk, c); heap.push(cost + Math.hypot(g.x - n.x, g.z - n.z), n); }
    }
  }
  if (!reached) return undefined;
  const cellsPath = [g]; for (let c = g; from.has(key(c));) { c = from.get(key(c)); cellsPath.push(c); }
  cellsPath.reverse();
  // String-pulled: from each point to the furthest one that is a walkable straight line.
  const pts = cellsPath.map(c => ({ x: c.x, z: c.z }));
  pts[0] = { x: a.x, z: a.z };
  const out = [pts[0]];
  for (let i = 0; i < pts.length - 1;) {
    let j = pts.length - 1; while (j > i + 1 && !lineWalkable(pts[i], pts[j], blocked)) j--;
    out.push(pts[j]); i = j;
  }
  out[out.length - 1] = { x: b.x, z: b.z };
  let length = 0; for (let i = 1; i < out.length; i++) length += Math.hypot(out[i].x - out[i - 1].x, out[i].z - out[i - 1].z);
  return { points: out.slice(1), length, expanded };
}

// ---- the fine planner -----------------------------------------------------------------------------------------------
const R = .25, DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
// On a retry give the motor's .95 gradient limit some margin. A lattice step
// and the same step split across frames can sample opposite sides of a ridge.
function steepBank(x, z) {
  const gx = heightAt(x + .35, z) - heightAt(x - .35, z);
  const gz = heightAt(x, z + .35) - heightAt(x, z - .35);
  return Math.hypot(gx, gz) > .9 * .7;
}
/**
 * A* over a 0.25 m lattice from `start` ({x, y, z}) to the first node `goal(x, y, z)` accepts, every edge a real moveCharacter step.
 * `near` ({x, z}) steers the search; `box` bounds it ({x0, x1, z0, z1}); `avoid` is a list of {x, z, r} nodes not to stop at.
 */
export function planFine(start, goal, near, box, collisions, { maxNodes = 90000, avoid = [], blocked = [] } = {}) {
  const nodes = [{ x: start.x, y: start.y, z: start.z, g: 0, parent: -1 }];
  const heap = new Heap(), best = new Map();
  const key = (x, y, z) => (Math.round(x / R) * 16384 + Math.round(z / R)) * 256 + Math.round(y / .5) + 100;
  best.set(key(start.x, start.y, start.z), 0);
  heap.push(0, 0);
  let expanded = 0, top = nodes[0];
  while (heap.size && expanded < maxNodes) {
    const i = heap.pop(), n = nodes[i];
    if (n.closed) continue; n.closed = true; expanded++;
    if (n.y > top.y) top = n;
    if (goal(n.x, n.y, n.z) && !avoid.some(a => Math.hypot(a.x - n.x, a.z - n.z) < a.r)) {
      const path = []; for (let j = i; j >= 0; j = nodes[j].parent) path.push({ x: nodes[j].x, y: nodes[j].y, z: nodes[j].z });
      return { path: path.reverse(), expanded };
    }
    for (const [dx, dz] of DIRS) {
      const tx = n.x + dx * R, tz = n.z + dz * R;
      if (tx < box.x0 || tx > box.x1 || tz < box.z0 || tz > box.z1) continue;
      if (blocked.length && crossesBlocked(n, { x: tx, z: tz }, blocked)) continue;
      const depth = waterDepthAt(tx, tz); if (depth > MAX_DEPTH) continue;
      const r = C.moveCharacter(n, dx * R, dz * R, EYE, heightAt, collisions);
      if (Math.abs(r.x - tx) > .04 || Math.abs(r.z - tz) > .04 || r.y - n.y > .3 || n.y - r.y > .45) continue;
      if (blocked.length && r.y > n.y + .03 && r.y <= heightAt(tx, tz) + .05 &&
        (steepBank(tx, tz) || steepBank((tx + n.x) / 2, (tz + n.z) / 2))) continue;
      const k = key(tx, r.y, tz), g = n.g + Math.hypot(dx, dz) * R * (1 + depth * 2.2);
      if (g >= (best.get(k) ?? Infinity)) continue;
      best.set(k, g); nodes.push({ x: tx, y: r.y, z: tz, g, parent: i });
      heap.push(g + Math.max(0, Math.hypot(near.x - tx, near.z - tz) - 1), nodes.length - 1);
    }
  }
  return { path: undefined, expanded, highest: { x: top.x, y: top.y, z: top.z } };
}

// ---- the walker -----------------------------------------------------------------------------------------------------
/**
 * @param world   the headless world (world.mjs): collisions, camera, streamForest
 * @param tick    (dt, moved) called after every physics frame: the bot advances the clock and the world with it
 * @param canSprint () => whether the hands allow a sprint (nothing heavy carried)
 * @param pace    'sprint' sprints whenever stamina allows (and canSprint), 'walk' never does
 */
export function createWalker({ world, tick, canSprint = () => true, pace = 'sprint', start }) {
  const { collisions, camera } = world;
  // The engine's wake: onto the ground (or the floor, indoors) at the spot.
  const supportAt = (x, z) => C.characterSupportAt(x, z, heightAt(x, z) + .5, heightAt, collisions);
  const pos = new THREE.Vector3(start.x, start.y ?? supportAt(start.x, start.z), start.z);
  const stamina = createStamina(), legs = createLocomotion(), velocity = { x: 0, z: 0 };
  const stats = { walked: 0, seconds: 0, fine: 0, coarse: 0, replans: 0 };
  let yaw = 0, pitch = 0, lastSpeed = 0, ticks = 0;
  /** Where the body was every second or so: the way back out of a pocket. */
  const trail = [];

  function syncCamera() {
    camera.position.set(pos.x, pos.y + EYE, pos.z);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    camera.updateMatrixWorld(true);
  }
  const eyeAt = (x, y, z) => new THREE.Vector3(x, y + EYE, z);

  /**
   * One physics frame heading (hx, hz) (a unit vector, or zero to stand). Returns metres moved. The body always faces the
   * way it walks. `left` is given on a fine path: the metres still to go along it. Those steps were tried one by one by the
   * planner, so they turn on the spot rather than drift wide, never pass the next point, and ease up before the last.
   */
  function frame(hx, hz, sprint = true, limit = Infinity, left) {
    const dt = FRAME, moving = hx !== 0 || hz !== 0;
    if (moving) { yaw = Math.atan2(-hx, -hz); pitch = 0; }
    const run = stamina.update(dt, moving && sprint && pace === 'sprint' && canSprint(), lastSpeed);
    const water = W.riverSurfaceAt(pos.x, pos.z), wet = water !== undefined && pos.y < water + .10;
    const recovery = legs.recovery(dt);
    let speed = !moving ? 0 : targetSpeed({ blend: run.blend, inputX: 0, inputZ: 1, cover: W.vegetationExclusion(pos.x, pos.z), recovery,
      wade: wet ? wadeSpeedFactor(waterDepthAt(pos.x, pos.z)) : 1, slope: wet ? 1 : slopeAlong(collisions, pos, hx, hz, heightAt) });
    if (left !== undefined) {
      speed = Math.min(speed, left / LOCOMOTION.sprintStop);
      const going = Math.hypot(velocity.x, velocity.z); velocity.x = hx * going; velocity.z = hz * going;
    }
    let { x: sx, z: sz } = legs.steer(velocity, hx * speed, hz * speed, dt);
    const length = Math.hypot(sx, sz);
    if (length > limit) { sx *= limit / length; sz *= limit / length; }
    // Coasting to a stand still moves the body.
    const ox = pos.x, oz = pos.z, next = length > 1e-5 ? C.moveCharacter(pos, sx, sz, EYE, heightAt, collisions) : { x: pos.x, y: pos.y, z: pos.z };
    if (water !== undefined && length > 1e-5) {
      const step = limitWading(pos.x, pos.z, next.x, next.z);
      next.x = step.x; next.z = step.z;
    }
    // A drop the walker takes at once; from high enough it still lands hard.
    if (pos.y - next.y > 1.5) legs.land(velocity, Math.sqrt(2 * LOCOMOTION.gravity * (pos.y - next.y)));
    pos.set(next.x, next.y, next.z);
    const moved = Math.hypot(pos.x - ox, pos.z - oz);
    lastSpeed = moved / dt; stats.walked += moved; stats.seconds += dt;
    world.streamForest(pos); syncCamera();
    if (++ticks % 20 === 0) { trail.push({ x: pos.x, z: pos.z }); if (trail.length > 40) trail.shift(); }
    tick(dt, moved);
    return moved;
  }
  /** A frame in which something else (a ladder) moves the body to `p`. */
  function externalFrame(p) {
    const moved = Math.hypot(p.x - pos.x, p.z - pos.z, p.y - pos.y);
    pos.set(p.x, p.y, p.z); stats.walked += moved; stats.seconds += FRAME; lastSpeed = 0; velocity.x = velocity.z = 0;
    world.streamForest(pos); syncCamera(); tick(FRAME, moved);
  }
  const wait = seconds => { for (let t = 0; t < seconds; t += FRAME) frame(0, 0); };

  /** Look at a point (instantly: a head turn is a fraction of a second, and costs it). */
  function lookAt(p) {
    const ex = pos.x, ey = pos.y + EYE, ez = pos.z, h = Math.hypot(p.x - ex, p.z - ez);
    if (h > 1e-3) yaw = Math.atan2(-(p.x - ex), -(p.z - ez));
    pitch = Math.max(-1.2, Math.min(1.2, Math.atan2(p.y - ey, Math.max(h, .05))));
    syncCamera(); wait(.3);
  }

  /** Walk the lattice points of a fine path. False if the body gets stuck. */
  function followPath(path, tolerance = .06) {
    let i = 1, stalled = 0, best = Infinity;
    // Metres of path beyond each point.
    const beyond = new Array(path.length).fill(0);
    for (let k = path.length - 2; k >= 0; k--) beyond[k] = beyond[k + 1] + Math.hypot(path[k + 1].x - path[k].x, path[k + 1].z - path[k].z);
    while (i < path.length) {
      const p = path[i], dx = p.x - pos.x, dz = p.z - pos.z, d = Math.hypot(dx, dz);
      if (d < tolerance) { i++; stalled = 0; best = Infinity; continue; }
      frame(dx / d, dz / d, true, d, d + beyond[i]);
      if (d < best - .01) { best = d; stalled = 0; } else stalled += FRAME;
      if (stalled > 2.5) { stats.lastStuck = { at: [+pos.x.toFixed(2), +pos.y.toFixed(2), +pos.z.toFixed(2)], toward: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)], index: i, of: path.length }; return false; }
    }
    return true;
  }
  const boxAround = (a, b, pad) => ({ x0: Math.min(a.x, b.x) - pad, x1: Math.max(a.x, b.x) + pad, z0: Math.min(a.z, b.z) - pad, z1: Math.max(a.z, b.z) + pad });

  /** Walk straight at a point along ground until within `radius` of it; false when stuck (the caller then plans finely). */
  function walkStraight(p, radius, seconds = 600) {
    let stalled = 0, best = Infinity;
    for (let t = 0; t < seconds; t += FRAME) {
      const dx = p.x - pos.x, dz = p.z - pos.z, d = Math.hypot(dx, dz);
      if (d <= radius) return true;
      frame(dx / d, dz / d);
      if (d < best - .03) { best = d; stalled = 0; } else stalled += FRAME;
      if (stalled > 1.2) return false;
    }
    return false;
  }

  /**
   * Go to a point on the ground within `radius` metres of (x, z): the coarse route, each leg walked straight and, where the body
   * jams on something, replanned finely round it.
   */
  function goTo(x, z, opts = {}) {
    // A stretch the body cannot get through (a bridge's wing walls, a pocket in the bank) is blocked on the coarse map and the route replanned round it.
    const blocked = []; let r;
    for (let attempt = 0; attempt < 4; attempt++) {
      r = goToOnce(x, z, opts, blocked);
      if (r.ok || !r.stuckAt) return r;
      blocked.push({ x: r.stuckAt.x, z: r.stuckAt.z, r: 16 });
      // Back the way we came for a few seconds, out of the pocket, before choosing another route.
      for (let k = trail.length - 1, back = 0; k >= 0 && back < 4; k--, back++) { if (!walkStraight(trail[k], 1.2, 8)) break; }
    }
    return r;
  }
  function goToOnce(x, z, { radius = 1.5 } = {}, blocked = []) {
    if (Math.hypot(x - pos.x, z - pos.z) <= radius) return { ok: true };
    const plan = planCoarse(pos, { x, z }, blocked);
    if (!plan) return { ok: false, reason: `no coarse route from (${pos.x.toFixed(0)}, ${pos.z.toFixed(0)}) to (${x.toFixed(0)}, ${z.toFixed(0)}): water or cliffs all round` };
    stats.coarse++;
    for (const [k, p] of plan.points.entries()) {
      const last = k === plan.points.length - 1, r = last ? radius : 2;
      let lastGap = Infinity;
      for (let attempt = 0; attempt < 14; attempt++) {
        if (walkStraight(p, r)) break;
        const gap = Math.hypot(p.x - pos.x, p.z - pos.z);
        if (gap > lastGap - 1.5 && attempt > 1) return { ok: false, stuckAt: { x: pos.x, z: pos.z }, reason: `stuck at (${pos.x.toFixed(0)}, ${pos.z.toFixed(0)}), ${gap.toFixed(0)} m short of (${p.x.toFixed(0)}, ${p.z.toFixed(0)}): replanning made no progress` };
        lastGap = gap;
        // Jammed: plan finely to a spot within reach of the leg's end, from where we stand.
        stats.replans++;
        const to = Math.hypot(p.x - pos.x, p.z - pos.z) > 25 ? { x: pos.x + (p.x - pos.x) / Math.hypot(p.x - pos.x, p.z - pos.z) * 20, z: pos.z + (p.z - pos.z) / Math.hypot(p.x - pos.x, p.z - pos.z) * 20 } : p;
        const fine = planFine(pos, (gx, gy, gz) => Math.hypot(gx - to.x, gz - to.z) <= (to === p ? Math.max(r, 1) : 1.5), to, boxAround(pos, to, 14), collisions);
        stats.fine++;
        if (!fine.path) return { ok: false, stuckAt: { x: pos.x, z: pos.z }, reason: `stuck at (${pos.x.toFixed(0)}, ${pos.z.toFixed(0)}) y ${pos.y.toFixed(1)} on ground ${heightAt(pos.x, pos.z).toFixed(1)}: no way on towards (${p.x.toFixed(0)}, ${p.z.toFixed(0)}) (${fine.expanded} lattice nodes tried)` };
        if (!followPath(fine.path)) { if (attempt >= 2) return { ok: false, stuckAt: { x: pos.x, z: pos.z }, reason: `stuck at (${pos.x.toFixed(0)}, ${pos.z.toFixed(0)}) following a planned path ${JSON.stringify(stats.lastStuck)}` }; }
      }
      if (Math.hypot(p.x - pos.x, p.z - pos.z) > r + 4) return { ok: false, stuckAt: { x: pos.x, z: pos.z }, reason: `stuck at (${pos.x.toFixed(0)}, ${pos.z.toFixed(0)}), ${Math.hypot(p.x - pos.x, p.z - pos.z).toFixed(0)} m short of (${p.x.toFixed(0)}, ${p.z.toFixed(0)}) on the way to (${x.toFixed(0)}, ${z.toFixed(0)})` };
    }
    return { ok: true };
  }

  /**
   * Get to somewhere an interaction at `target` ({x, y, z}) can be used from: the eye within `reach` metres of it with nothing
   * solid between (the interaction's own line-of-sight test). `avoid` lists spots already tried.
   */
  function reach(target, { reach: range = 2.1, avoid = [] } = {}) {
    const good = (x, y, z) => {
      const e = eyeAt(x, y, z), d = e.distanceTo(target);
      return d <= range && !avoid.some(a => Math.hypot(a.x - x, a.z - z) < a.r) && lineOfSight(collisions, e, target);
    };
    return reachGoal(good, target, avoid, range);
  }
  /** Get to the first lattice spot `good(x, y, z)` accepts, steering by `target` (a point near where that is). */
  function reachGoal(good, target, avoid = [], range = 2.1) {
    if (good(pos.x, pos.y, pos.z) && !avoid.some(a => Math.hypot(a.x - pos.x, a.z - pos.z) < a.r)) return { ok: true };
    if (Math.hypot(target.x - pos.x, target.z - pos.z) > 30) {
      const g = goTo(target.x, target.z, { radius: 22 });
      if (!g.ok) return g;
    }
    const blocked = [];
    for (let attempt = 0; attempt < 6; attempt++) {
      const pad = attempt ? 40 : 14;
      stats.fine++;
      const fine = planFine(pos, good, target, boxAround(pos, target, pad), collisions, { maxNodes: attempt ? 160000 : 90000, avoid, blocked });
      if (!fine.path && attempt === 0) continue;
      if (!fine.path) return { ok: false, reason: `no walkable way within ${range} m of (${target.x.toFixed(1)}, ${target.y.toFixed(1)}, ${target.z.toFixed(1)}) from (${pos.x.toFixed(0)}, ${pos.z.toFixed(0)}): the lattice search of ${fine.expanded} nodes found none` };
      if (followPath(fine.path)) return { ok: true };
      // The stride can hit the steep side of a bank that a fixed lattice step
      // straddles. Route around the failed step instead of replaying it six times.
      const [x, , z] = stats.lastStuck.toward;
      blocked.push({ x, z, r: .5 }); stats.replans++;
    }
    return { ok: false, reason: `stuck on the way to (${target.x.toFixed(1)}, ${target.y.toFixed(1)}, ${target.z.toFixed(1)}) ${JSON.stringify(stats.lastStuck)}` };
  }

  syncCamera();
  return {
    pos, stats, stamina, frame, wait, lookAt, goTo, reach, reachGoal, syncCamera, eyeAt, externalFrame,
    get yaw() { return yaw; },
    /** Put the walker down somewhere else (waking by the bed after being taken). */
    teleport(p) { pos.set(p.x, p.y ?? supportAt(p.x, p.z), p.z); yaw = p.yaw ?? yaw; pitch = -.08; stamina.reset(); legs.reset(); velocity.x = velocity.z = 0; lastSpeed = 0; trail.length = 0; world.streamForest(pos); syncCamera(); },
  };
}
