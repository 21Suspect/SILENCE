import { FLARE, type Position } from './flare';
import type { LightRing } from '../creature/light-rings';

/** A struck flare: who threw it, from where, where it comes to rest, how long it flies and how long it has burned. */
export type BurningFlare = Position & { id: string; by: string; from: Position; flight: number; age: number };
export type FlareState = { version: number; taken: string[]; held: [string, string[]][]; burning: BurningFlare[] };
/** A strike carries where the flare landed: the thrower's screen flew it, the host checks it could have. */
export type FlareRequest = { kind: 'take'; id: string } | ({ kind: 'strike'; id: string; flight: number } & Position);

const EMPTY: readonly string[] = [];
// Allow 100 ms of jitter between two strikes' packets.
const RETRY_MS = FLARE.cooldown * 1000 - 100;
/** More than an island holds: a bound on what a snapshot may carry. */
const BURNING_MOST = 16;

/**
 * The crew's flares, as the pebble pocket keeps their stones: a flare keeps its site's ID from pickup to burnout, two to a
 * hiker. The host owns it; guests restore its snapshots and age the burning ones themselves between them.
 */
export function createFlarePocket() {
  const taken = new Set<string>(), held = new Map<string, string[]>(), readyAt = new Map<string, number>();
  let burning: BurningFlare[] = [], version = 0, spares = 0, stale = true;
  const rings: LightRing[] = [];
  const add = (f: BurningFlare) => { burning.push(f); if (burning.length > BURNING_MOST) burning.shift(); stale = true; };
  return {
    get version() { return version; },
    taken: (id: string) => taken.has(id),
    held: (player: string): readonly string[] => held.get(player) ?? EMPTY,
    get burning(): readonly BurningFlare[] { return burning; },
    /** The light on the ground, for the Listener. The same list until a flare is struck or goes out. */
    rings(): readonly LightRing[] {
      if (stale) { stale = false; rings.length = 0; for (const f of burning) rings.push({ x: f.x, z: f.z, r: FLARE.ring }); }
      return rings;
    },
    take(player: string, id: string) {
      const pocket = held.get(player) ?? [];
      if (taken.has(id) || pocket.length >= FLARE.carry) return false;
      held.set(player, [...pocket, id]); taken.add(id); version++;
      return true;
    },
    strike(player: string, id: string, from: Position, to: Position & { flight: number }, now: number) {
      const pocket = held.get(player);
      if (now < (readyAt.get(player) ?? 0) || !pocket?.includes(id)) return false;
      held.set(player, pocket.filter(key => key !== id)); readyAt.set(player, now + RETRY_MS);
      add({ id, by: player, from: { x: from.x, y: from.y, z: from.z }, x: to.x, y: to.y, z: to.z, flight: to.flight, age: 0 }); version++;
      return true;
    },
    /** A guest's own throw, shown while the host has not yet confirmed it. */
    preview(f: BurningFlare) { if (!burning.some(o => o.id === f.id)) add(f); },
    /** Burn down. Every screen counts for itself, so this is not news to send. */
    update(dt: number) {
      let out = false;
      for (const f of burning) { f.age += dt; out ||= f.age >= FLARE.burn; }
      if (out) { burning = burning.filter(f => f.age < FLARE.burn); stale = true; }
    },
    /** Dawn: what was burning is ash. Pockets keep theirs. */
    douse() { readyAt.clear(); if (!burning.length) return; burning = []; stale = true; version++; },
    leave(player: string) {
      // Unstruck flares go back to where they were found. One already burning burns on.
      readyAt.delete(player);
      for (const id of held.get(player) ?? []) taken.delete(id);
      if (held.delete(player)) version++;
    },
    /** Developer: flares from nowhere, into a pocket (up to what it holds). */
    give(player: string, n: number) {
      const pocket = [...held.get(player) ?? []];
      for (let i = 0; i < n && pocket.length < FLARE.carry; i++) pocket.push('dev' + spares++);
      held.set(player, pocket); version++;
    },
    /** Developer: one already burning on the ground. */
    light(by: string, at: Position) {
      add({ id: 'dev' + spares++, by, from: { x: at.x, y: at.y, z: at.z }, x: at.x, y: at.y, z: at.z, flight: 0, age: 0 }); version++;
    },
    snapshot(): FlareState { return { version, taken: [...taken], held: [...held], burning: burning.map(f => ({ ...f, from: { ...f.from } })) }; },
    restore(state: FlareState) {
      // The same version again still carries the host's clock for what is burning.
      if (!Number.isSafeInteger(state.version) || state.version < version || !Array.isArray(state.taken) || !Array.isArray(state.held) || !Array.isArray(state.burning)) return;
      if (state.held.some(row => !Array.isArray(row) || typeof row[0] !== 'string' || !Array.isArray(row[1]) || row[1].length > FLARE.carry)) return;
      const numbers = (p: Position | undefined) => !!p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
      if (state.burning.length > BURNING_MOST || state.burning.some(f => !f || typeof f.id !== 'string' || !numbers(f) || !numbers(f.from) ||
          !Number.isFinite(f.flight) || !Number.isFinite(f.age))) return;
      version = state.version;
      taken.clear(); held.clear();
      for (const id of state.taken) taken.add(id);
      for (const [player, ids] of state.held) held.set(player, ids);
      // A little ahead is only the thrower having started first: keep it, so the stick does not jump back along its arc.
      const ahead = new Map(burning.map(f => [f.id, f.age]));
      burning = state.burning.map(f => {
        const local = ahead.get(f.id) ?? 0;
        return { ...f, from: { ...f.from }, age: local > f.age && local - f.age < .5 ? local : f.age };
      });
      stale = true;
    },
  };
}
export type FlarePocket = ReturnType<typeof createFlarePocket>;
