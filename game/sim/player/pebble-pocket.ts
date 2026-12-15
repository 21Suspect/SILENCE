import { PEBBLE_CAPACITY, PEBBLE_COOLDOWN } from './pebble';

export type PebbleState = { version: number; taken: string[]; held: [string, string[]][] };
export type PebbleRequest = { kind: 'take' | 'toss'; id: string } | { kind: 'impact'; id: string; x: number; z: number };
type Point = { x: number; z: number };
const EMPTY: readonly string[] = [];
// Allow 100 ms of jitter between the guest's impact packet and their next launch.
const RETRY_MS = PEBBLE_COOLDOWN * 1000 - 100;

/** A stone keeps its site ID from pickup to impact. Replaying a throw cannot spend the next stone in a pocket. */
export function createPebblePocket() {
  const taken = new Set<string>(), held = new Map<string, string[]>();
  const flights = new Map<string, Point & { id: string; until: number }>();
  const readyAt = new Map<string, number>();
  let version = 0;
  const spend = (player: string, id: string) => {
    const pocket = held.get(player);
    if (!pocket?.includes(id)) return false;
    held.set(player, pocket.filter(key => key !== id)); version++;
    return true;
  };
  return {
    get version() { return version; },
    taken: (id: string) => taken.has(id),
    held: (player: string): readonly string[] => held.get(player) ?? EMPTY,
    take(player: string, id: string) {
      const pocket = held.get(player) ?? [];
      if (taken.has(id) || pocket.length >= PEBBLE_CAPACITY) return false;
      held.set(player, [...pocket, id]); taken.add(id); version++;
      return true;
    },
    // The local projectile already runs the cooldown on simulation time. Only remote launches need a receipt.
    spend,
    toss(player: string, id: string, from: Point, now: number) {
      if (now < (readyAt.get(player) ?? 0) || !spend(player, id)) return false;
      readyAt.set(player, now + RETRY_MS);
      // A projectile lives for at most four seconds. Allow a little time for the contact packet.
      flights.set(player, { id, x: from.x, z: from.z, until: now + 5000 });
      return true;
    },
    impact(player: string, id: string, at: Point, now: number) {
      const flight = flights.get(player);
      if (!flight || flight.id !== id || now > flight.until || !(Math.hypot(at.x - flight.x, at.z - flight.z) <= 53)) return false;
      flights.delete(player); readyAt.set(player, now + RETRY_MS);
      return true;
    },
    clearFlights() { flights.clear(); readyAt.clear(); },
    leave(player: string) {
      // Return unthrown stones to their original sites, just as lost gear returns to the cabin.
      flights.delete(player); readyAt.delete(player);
      for (const id of held.get(player) ?? []) taken.delete(id);
      if (held.delete(player)) version++;
    },
    snapshot(): PebbleState { return { version, taken: [...taken], held: [...held] }; },
    restore(state: PebbleState) {
      if (!Number.isSafeInteger(state.version) || state.version <= version || !Array.isArray(state.taken) || !Array.isArray(state.held)) return;
      if (state.held.some(row => !Array.isArray(row) || typeof row[0] !== 'string' || !Array.isArray(row[1]) || row[1].length > PEBBLE_CAPACITY)) return;
      version = state.version;
      taken.clear(); held.clear();
      for (const id of state.taken) taken.add(id);
      for (const [player, ids] of state.held) held.set(player, ids);
    },
  };
}
