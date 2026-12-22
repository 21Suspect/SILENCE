/** How a fallen trunk came down: sawn, snapped, or tipped over with its roots. */
export type Windfall = 'cut' | 'broken' | 'uprooted';

/** Which a piece of deadfall is, fixed by where it lies: a few sawn, most fallen whole or snapped. */
export function windfallOf(x: number, z: number): Windfall {
  const k = ((Math.imul(Math.round(x * 7) | 0, 73856093) ^ Math.imul(Math.round(z * 7) | 0, 19349663)) >>> 0) % 20;
  return k < 4 ? 'cut' : k < 12 ? 'broken' : 'uprooted';
}
/** An upturned root plate's radius, in trunk radii: from this, and up to ROOT_PLATE[1] more. */
export const ROOT_PLATE = [3.2, 1.2] as const;
