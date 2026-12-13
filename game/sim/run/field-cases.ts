import type { Item, RepairPart } from '../objectives/objectives';

// Cases are part of the landscape. Their positions do not depend on which ones contain
// supplies, so neither the silhouette nor a trail map tells a player what is inside.
const spots = {
  'trailhead-board': [-.75, .68], ruin: [.5, 4.65], well: [-.85, 1.8],
  'logging-camp': [.6, 11.1], watertower: [3.65, 1.65],
  shrine: [-.75, 6.02], graves: [.93, 4.35], pumphouse: [-.42, 3.48],
} as const;
export type CaseId = keyof typeof spots;
export const isCase = (id: unknown): id is CaseId => typeof id === 'string' && Object.hasOwn(spots, id);
export function caseSite(p: { id: string; x: number; z: number; yaw?: number }) {
  if (!isCase(p.id)) return;
  const [dx, dz] = spots[p.id], yaw = p.yaw ?? 0, c = Math.cos(yaw), s = Math.sin(yaw);
  return { id: p.id, yaw, x: p.x + c * dx + s * dz, z: p.z - s * dx + c * dz };
}

export const inClosedCase = (item: Pick<Item, 'inCase'>, checked?: readonly string[]) =>
  !!item.inCase && !checked?.includes(item.inCase);

/** Only notes the hikers could have written go on their paper map. */
export function foundInCases(items: Record<string, Item>, checked?: readonly string[]) {
  const found: Record<string, Item> = {};
  if (checked?.length) for (const [id, i] of Object.entries(items)) {
    if (i.status === 'world' && i.inCase && checked.includes(i.inCase)) found[id] = i;
  }
  return found;
}

/** Re-read a loose part's prompt long enough to remember it. Looking through a
 * wall, passing a building, or sweeping the camera past it reveals nothing.
 * The notes belong to this player. Opened cases are shared by the whole crew. */
export function createFieldNotes() {
  const seen = new Set<string>();
  let last: string | undefined, seconds = 0;
  return {
    look(prompt: string | undefined, dt: number) {
      if (prompt !== last) { last = prompt; seconds = 0; }
      if (!prompt?.startsWith('pickup:') || seconds >= .32) return;
      seconds += dt;
      if (seconds >= .32) seen.add(prompt.slice(7));
    },
    remembered(items: Record<string, Item>, searched?: readonly string[]) {
      const found = foundInCases(items, searched);
      for (const id of seen) {
        const i = items[id];
        // A dropped part has a new position, and already gets a square on its page.
        if (i?.status === 'world' && i.part && !i.inCase && i.at?.y === undefined) found[id] = i;
        else seen.delete(id);
      }
      return found;
    },
  };
}

// The slip in an empty box gives a lead on a family of sites. Each category spans at
// least two different landmarks. A player has to search the box to earn that lead.
const crews = {
  'trailhead-board': 'Trail crew', well: 'Trail crew', watertower: 'Maintenance', 'logging-camp': 'Maintenance',
  pumphouse: 'Shore crew', ruin: 'Shore crew', graves: 'Stonecutters', shrine: 'Stonecutters',
} as const;
export const caseCrew = (site: CaseId) => crews[site];
const slips: Record<ReturnType<typeof caseCrew>, string> = {
  'Trail crew': 'Trail crew took it to mark the main trail.',
  Maintenance: 'Maintenance took it on a road inspection.',
  'Shore crew': 'Shore crew took it north to check for leaks.',
  Stonecutters: 'Stonecutters took it to mend the old memorials.',
};
const labels: Record<RepairPart, string> = { cord: 'Starter cord', patch: 'Hull patch', wheel: 'Valve wheel', belt: 'Pump belt' };
export type PackingSlip = { item: string; text: string };
export function caseNote(items: Record<string, Item>, searched: readonly string[], id: string, previous: readonly PackingSlip[] = []) {
  if (!isCase(id) || !searched.includes(id)) return;
  const hidden = Object.entries(items).filter(([, i]) => i.status === 'world' && inClosedCase(i, searched) && isCase(i.inCase) && Object.hasOwn(labels, i.kind));
  if (!hidden.length) return;
  const fresh = hidden.filter(([key]) => !previous.some(note => note.item === key));
  const options = fresh.length ? fresh : hidden;
  const index = Object.keys(spots).indexOf(id);
  const [item, piece] = options[index % options.length];
  if (!isCase(piece.inCase)) return;
  return { item, text: labels[piece.kind as RepairPart] + ' · ' + slips[caseCrew(piece.inCase)] };
}
