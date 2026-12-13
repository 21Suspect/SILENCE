import type { Item } from '../objectives/objectives';
import { isCase, type CaseId } from './field-cases';

const near: CaseId[] = ['trailhead-board', 'watertower', 'ruin', 'pumphouse'];
const far: CaseId[] = ['logging-camp', 'well', 'graves', 'shrine'];

/** Both hikers must find the same pouches, even if one joins after a part was
 * carried away or fitted. Pickup clears inCase and dropping rewrites at, but
 * the original repair part's poiId survives both. Ignore the helicopter gear. */
export function kitSites(items: Record<string, Item>): CaseId[] {
  const occupied = new Set<CaseId>(), layout: string[] = [];
  for (const item of Object.values(items)) {
    if (!['patch', 'cord', 'belt', 'wheel'].includes(item.kind)) continue;
    const site = isCase(item.poiId) ? item.poiId : item.inCase;
    if (!isCase(site)) continue;
    occupied.add(site);
    layout.push(item.kind + '/' + site);
  }
  if (!occupied.size) return [];
  let seed = 2166136261;
  for (const c of layout.sort().join('|')) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
  const rank = (site: CaseId) => {
    let n = seed;
    for (const c of site) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
    return n >>> 0;
  };
  const free = (half: CaseId[]) => half.filter(site => !occupied.has(site)).sort((a, b) => rank(a) - rank(b));
  const a = free(near), b = free(far);
  // A crowded landmark can displace a repair part to the other half. Still
  // provide two pouches if all four cases on one side happen to be occupied.
  return [a.shift(), b.shift(), ...a, ...b].filter(isCase).slice(0, 2);
}
