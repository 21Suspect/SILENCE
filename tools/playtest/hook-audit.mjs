/**
 * Can a standing player reach every part hook? For each placed prop that has a `fuse` or `jerrycan` hook (every place a part can lie
 * at, whatever the seed picks), plan a walk with the real physics (walk.mjs: moveCharacter on the real colliders, stairs and all)
 * from just outside the prop's entrance, with its doors opened, to any spot whose eye (1.69 m up) is within 2.4 m of the hook with the
 * interaction's own line-of-sight test clear. Reports reachable or why not, and what stands at the hook.
 *   SILENCE_WORLD_SEED=7741 node --experimental-strip-types --no-warnings tools/playtest/hook-audit.mjs
 */
import * as THREE from 'three';
import { game, heightAt, createHeadlessWorld } from './world.mjs';
import { planFine, EYE } from './walk.mjs';
const { lineOfSight } = await import('../../game/render/props/interaction.ts');
const { PART_SITES, HOOK_OF } = await import('../../game/sim/run/parts.ts');
const L = game.layout;
const world = await createHeadlessWorld({ creature: false });
const dbg = world.world2.debug, C = game.collision;
const rows = [], RANGE = 2.4;
// The run's own stations too: what the bot must reach besides the parts.
const STATIONS = [['relay-hut', 'fusebox'], ['relay-hut', 'radio'], ['relay-generator', 'pullcord'], ['cabin', 'backpack'], ['landing-pad', 'switch'], ['landing-pad', 'cable_in'], ['landing-pad', 'light0']];
const targets = [];
for (const p of L.POI_PLACEMENTS.filter(q => PART_SITES.includes(q.asset) || q.id === L.CACHE_ID)) for (const [kind, hookName] of Object.entries(HOOK_OF)) targets.push([p, kind, hookName]);
for (const [id, hookName] of STATIONS) { const p = L.POI_PLACEMENTS.find(q => q.id === id); if (p) targets.push([p, 'station', hookName]); }
for (const [p, kind, hookName] of targets) {
  {
    const h = dbg.hook(p.id, hookName); if (!h) continue;
    const target = h.clone(); target.y += kind === 'jerry' ? .22 : .08;
    const [ex, ez] = p.entrance ? L.placeLocal(p, p.entrance[0], p.entrance[1] + 1.4) : [h.x + 3, h.z];
    for (const d of dbg.doors.get ? [p.id] : []) { const info = dbg.doors.get(d); if (info) dbg.doors.set(d, true); }
    world.streamForest({ x: h.x, z: h.z });
    const start = { x: ex, y: C.characterSupportAt(ex, ez, heightAt(ex, ez) + .5, heightAt, world.collisions), z: ez };
    const good = (x, y, z) => { const e = new THREE.Vector3(x, y + EYE, z); return e.distanceTo(target) <= RANGE && lineOfSight(world.collisions, e, target); };
    // The wall or prop at the hook: what the line of sight hits from just outside.
    const near = world.collisions.nearby(h.x, h.z, .6).filter(c => c.minY < h.y + .2 && c.maxY > h.y - .3 && C.solidContact(c, h.x, h.z, 0).depth > 0).map(c => c.tag ?? c.kind);
    const box = { x0: Math.min(start.x, h.x) - 15, x1: Math.max(start.x, h.x) + 15, z0: Math.min(start.z, h.z) - 15, z1: Math.max(start.z, h.z) + 15 };
    let r = planFine(start, good, h, box, world.collisions, { maxNodes: 400000 }), via = '';
    // A platform with a ladder: climb it (the bot does, with the game's own climber), then walk from where it lets out.
    const lad = !r.path && dbg.ladders.find(l => Math.hypot(l.exit.x - h.x, l.exit.z - h.z) < 7 && Math.abs(l.exit.y - h.y) < 3.5);
    if (lad) { r = planFine({ x: lad.exit.x, y: lad.exit.y, z: lad.exit.z }, good, h, box, world.collisions, { maxNodes: 400000 }); via = ` via ladder ${lad.id}`; }
    rows.push({ place: p.id, hook: hookName, at: `(${h.x.toFixed(1)}, ${h.y.toFixed(2)}, ${h.z.toFixed(1)})`, ground: +heightAt(h.x, h.z).toFixed(2), reachable: !!r.path, via, nodes: r.expanded, steps: r.path?.length, end: r.path && r.path.at(-1), inside: r.path && game.v2.indoorsAt(r.path.at(-1).x, r.path.at(-1).z), highest: r.highest, buriedIn: near.join(',') || '-' });
  }
}
console.log(`seed ${process.env.SILENCE_WORLD_SEED ?? 7741}`);
for (const r of rows) console.log(`${r.reachable ? 'ok  ' : 'FAIL'} ${r.place}.${r.hook}${r.via} ${r.at} ground ${r.ground}  ${r.reachable ? `${r.steps} lattice steps, standing at (${r.end.x.toFixed(1)}, ${r.end.y.toFixed(2)}, ${r.end.z.toFixed(1)})${r.inside ? ' indoors' : ' outdoors'}` : `${r.nodes} nodes searched, highest point reached (${r.highest?.x.toFixed(1)}, ${r.highest?.y.toFixed(2)}, ${r.highest?.z.toFixed(1)})`}  solids at the hook: ${r.buriedIn}`);
process.exit(rows.some(r => !r.reachable) ? 1 : 0);
