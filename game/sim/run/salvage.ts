import type { Item, RepairPart } from '../objectives/objectives';
import type { PartsPoi } from './parts';
import { caseSite, type CaseId } from './field-cases';

// Keep the first search in walking distance of camp and the strand. The outward
// journey to the flooded mine can use the more remote stores. Draw the contents
// separately from the cases so an empty stop looks just as promising from outside.
export function salvage(places: readonly PartsPoi[], seed: number, existing: Record<string, Item> = {}) {
  const items: Record<string, Item> = {}, used = new Set<string>();
  const sites = places.flatMap(p => { const at = caseSite(p); return at ? [{ p, ...at }] : []; });
  const noise = (salt: number) => {
    let n = (seed ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
    n = Math.imul(n ^ n >>> 16, 0x7feb352d); n = Math.imul(n ^ n >>> 15, 0x846ca68b);
    return ((n ^ n >>> 16) >>> 0) / 4294967296;
  };
  const hide = (kind: RepairPart, candidates: CaseId[], salt: number) => {
    let best = Infinity, chosen: Item | undefined;
    for (const [i, { id, p, x, z }] of sites.entries()) {
      if (used.has(id)) continue;
      const rank = candidates.indexOf(id);
      const here = Object.values(existing).filter(item => item.poiId === id);
      const occupied = here.some(item => item.at && Math.hypot(item.at.x - x, item.at.z - z) < 1.5);
      const cost = (rank < 0 ? 8 : rank * .12) + noise(salt + i) + (here.length > 1 ? 12 : 0) + (occupied ? 20 : 0);
      if (cost < best) {
        best = cost;
        chosen = { kind, part: kind, poi: p.asset, poiId: id, status: 'world', at: { x, z }, inCase: id };
      }
    }
    if (chosen) { items[kind] = chosen; used.add(chosen.inCase!); }
  };
  // A full sweep of these four cases stays on the cabin side of the river.
  // Swap the jobs so the first promising box need not always be the starter.
  const approach: CaseId[] = ['trailhead-board', 'watertower'];
  const strand: CaseId[] = ['ruin', 'pumphouse'];
  const ropeFirst = noise(9) > .42;
  hide('cord', ropeFirst ? approach : strand, 11);
  if (items.cord) items.cord.bell = true;
  hide('patch', ropeFirst ? strand : approach, 29);
  hide('belt', ['watertower', 'trailhead-board', 'ruin', 'logging-camp'], 53);
  hide('wheel', ['well', 'graves', 'shrine'], 71);
  return items;
}
