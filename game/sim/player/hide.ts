/**
 * Hides: closed places its legs cannot reach into (docs/next-level.md, section 1). Pure rules, no three.js and no DOM:
 * the five kinds, the local hiker's getting in and out, what the eyes may do inside and when that creaks, the host's
 * record of who is in which, and what the Listener knows about them. Time comes only from dt.
 */
import { NOISE } from '../noise/noise-scale';

export type HideKind = 'log' | 'boat' | 'locker' | 'cellar' | 'culvert';
export type Vec3 = readonly [number, number, number];
export type HideSpec = {
  asset: `hide_${HideKind}`;
  /** "Hold E to hide in ...". */
  name: string;
  /** Metres in the prop's own frame: y up, +z is its front. `enter` is where the hiker stands to get in or out. */
  enter: Vec3; eye: Vec3; look: Vec3;
  /** How far the head turns either side of the line from `eye` to `look`, radians. */
  yaw: number; pitch: number;
  /** Half extents of the closed shell and its height, for placing it and for the stand-in until its model is built. */
  halfX: number; halfZ: number; height: number;
  /** Radius of the ground the whole model stands on, its turf bank and roots too, where that is more than the box above: levelled and kept clear. */
  ground?: number;
};
const deg = (d: number) => d * Math.PI / 180;
export const HIDE_KINDS: Readonly<Record<HideKind, HideSpec>> = {
  log: { asset: 'hide_log', name: 'the hollow oak', enter: [2.6, 0, 0], eye: [.9, .55, 0], look: [3, .6, 0],
    yaw: deg(35), pitch: deg(15), halfX: 2.1, halfZ: .6, height: 1.2, ground: 2.7 },
  boat: { asset: 'hide_boat', name: 'the upturned boat', enter: [0, 0, 1.5], eye: [0, .36, .1], look: [0, .36, 3],
    yaw: deg(55), pitch: deg(12), halfX: 2.1, halfZ: .8, height: .95, ground: 2.45 },
  locker: { asset: 'hide_locker', name: 'the locker', enter: [0, 0, .95], eye: [0, 1.56, 0], look: [0, 1.5, 3],
    yaw: deg(28), pitch: deg(14), halfX: .55, halfZ: .31, height: 2 },
  cellar: { asset: 'hide_cellar', name: 'the root cellar', enter: [0, 0, 2.3], eye: [0, 1.25, .6], look: [0, 1.2, 4],
    yaw: deg(26), pitch: deg(14), halfX: 1.6, halfZ: 1.8, height: 1.7, ground: 3.8 },
  culvert: { asset: 'hide_culvert', name: 'the drain', enter: [0, 0, 2.2], eye: [0, .55, .5], look: [0, .5, 4],
    yaw: deg(32), pitch: deg(14), halfX: 1.4, halfZ: 1.5, height: 1.3, ground: 3.9 },
};
export const hideKindOf = (asset: string): HideKind | undefined =>
  (Object.keys(HIDE_KINDS) as HideKind[]).find(k => HIDE_KINDS[k].asset === asset);

export const HIDE = {
  /** The hold to get in or out, seconds, standing and crouched, and how far each is heard (noise-scale units). */
  seconds: .5, quietSeconds: 1.4, loudness: NOISE.hide, quietLoudness: NOISE.hideQuiet,
  /** The camera's glide between the hiker's eyes and the hide's after the hold, seconds. */
  glide: .45, quietGlide: .8,
  /** Turning faster than this (radians a second) creaks, at most once every `creakGap` seconds. */
  creakTurn: deg(100), creakGap: 1.2, creakLoudness: NOISE.creak,
  /** The turn is averaged over about this long, or one mouse event's jitter would read as a fast turn. */
  turnEase: .12,
  /** It knows if it heard them as they got in from closer than entryRange m, or a creak from closer than creakRange m. */
  entryRange: 14, creakRange: 6,
  /** Its claws are on the hide this long before it takes them. */
  warning: 2.5,
  /**
   * A creak is forgiven after this long without another. At 1 the first creak already means the claws and the take; the
   * spec also forgives a creak after 6 still seconds, which could never happen then (it is there in under 2 s and takes
   * after 2.5 s), so the first creak brings it to scratch and listen and the second takes.
   */
  forgive: 6, creaksToTake: 2,
  /** It scratches this often while it listens, and this often while it is taking them. */
  scratchListening: 1.9, scratchTaking: .7,
  /** How close (m) its middle must be to the hide's middle for its claws to be on it; it gives up if it cannot get there. */
  clawReach: 5, giveUp: 14,
  /** A search visits the nearest hide within searchRange of the sound; one used learnUses times in a night, within learnedRange. */
  searchRange: 12, learnedRange: 40, learnUses: 2,
  /** How long it listens at a hide it is searching, after it gets there, and how long it tries to get there. */
  listen: 4.5, listenReach: 9,
} as const;

// ------------------------------------------------------------------------------------------------------------
// The hiker's own side.

export type HidePhase = 'out' | 'in' | 'leaving';

/**
 * Getting in, in, getting out. The hold itself is the prompt's (game/render/props/interaction.ts); `enter` and `leave`
 * are called when it completes, and the camera then glides (`blend` 0 at the hiker's eyes, 1 at the hide's). The hiker is
 * hidden from the moment they are in until the moment the hold to get out completes.
 */
export function createHideState() {
  let id: string | undefined, phase: HidePhase = 'out', t = 0, quiet = false;
  return {
    get id() { return id; },
    get phase() { return phase; },
    get hidden() { return phase === 'in'; },
    /** True from getting in until the camera is back at the hiker's eyes. */
    get busy() { return phase !== 'out'; },
    get quiet() { return quiet; },
    get blend() { return t * t * (3 - 2 * t); },
    enter(hide: string, crouched: boolean) {
      if (phase === 'in') return false;
      id = hide; phase = 'in'; quiet = crouched;
      return true;
    },
    leave(crouched: boolean) {
      if (phase !== 'in') return false;
      phase = 'leaving'; quiet = crouched;
      return true;
    },
    /** Pulled out, woken elsewhere or refused by the host: out at once. */
    drop() { id = undefined; phase = 'out'; t = 0; },
    update(dt: number) {
      if (phase === 'out' || !(dt > 0)) return;
      const step = dt / (quiet ? HIDE.quietGlide : HIDE.glide);
      t = Math.max(0, Math.min(1, t + (phase === 'in' ? step : -step)));
      if (phase === 'leaving' && t <= 0) { phase = 'out'; id = undefined; }
    },
  };
}
export type HideState = ReturnType<typeof createHideState>;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/**
 * The head inside a hide: held within the kind's limits of the line to `look`, and a turn faster than 100 degrees a second
 * creaks. It measures the view as it is held (pushing against a limit is not turning), and nothing creaks for the first
 * moment, while the hiker is still settling in.
 */
export function createHideLook(kind: HideKind, baseYaw: number, basePitch: number) {
  const spec = HIDE_KINDS[kind];
  let yaw = baseYaw, pitch = basePitch, speed = 0, wait: number = HIDE.quietGlide;
  return {
    apply(wantYaw: number, wantPitch: number, dt: number) {
      const nextYaw = baseYaw + clamp(wrap(wantYaw - baseYaw), -spec.yaw, spec.yaw);
      const nextPitch = clamp(wantPitch, basePitch - spec.pitch, basePitch + spec.pitch);
      let creak = false;
      if (dt > 0) {
        const turned = Math.hypot(wrap(nextYaw - yaw), nextPitch - pitch);
        speed += (turned / dt - speed) * (1 - Math.exp(-dt / HIDE.turnEase));
        wait -= dt;
        if (speed > HIDE.creakTurn && wait <= 0) { creak = true; wait = HIDE.creakGap; }
      }
      yaw = nextYaw; pitch = nextPitch;
      return { yaw, pitch, creak };
    },
    get speed() { return speed; },
  };
}
export type HideLook = ReturnType<typeof createHideLook>;

// ------------------------------------------------------------------------------------------------------------
// Co-op: the host's record of who is in which hide, one hiker each (as pebble-pocket.ts keeps stones).

export type Hidden = { hiker: string; hide: string };
export type HideRoomsState = { version: number; held: [string, string][] };
export type HideRequest = { kind: 'enter'; id: string } | { kind: 'leave' };

export function createHideRooms() {
  const held = new Map<string, string>(); // hide -> hiker
  let version = 0;
  const of = (hiker: string) => { for (const [hide, who] of held) if (who === hiker) return hide; return undefined; };
  const leave = (hiker: string) => {
    const hide = of(hiker);
    if (hide === undefined) return false;
    held.delete(hide); version++;
    return true;
  };
  return {
    get version() { return version; },
    who: (hide: string) => held.get(hide),
    of,
    /** Everyone inside, in an order every host would give. */
    list(): Hidden[] { return [...held].map(([hide, hiker]) => ({ hiker, hide })).sort((a, b) => a.hiker < b.hiker ? -1 : a.hiker > b.hiker ? 1 : 0); },
    /** False if someone else has it. A hiker is only ever in one. */
    enter(hiker: string, hide: string) {
      const who = held.get(hide);
      if (who !== undefined) return who === hiker;
      leave(hiker);
      held.set(hide, hiker); version++;
      return true;
    },
    leave,
    clear() { if (held.size) { held.clear(); version++; } },
    snapshot(): HideRoomsState { return { version, held: [...held] }; },
    restore(state: HideRoomsState) {
      if (!state || !Number.isSafeInteger(state.version) || state.version <= version || !Array.isArray(state.held) || state.held.length > 8) return;
      if (state.held.some(row => !Array.isArray(row) || typeof row[0] !== 'string' || typeof row[1] !== 'string')) return;
      version = state.version; held.clear();
      for (const [hide, hiker] of state.held) held.set(hide, hiker);
    },
  };
}

// ------------------------------------------------------------------------------------------------------------
// What the Listener knows: which hide has someone in it that it heard, and which hides have been used tonight.

export type Quarry = {
  hide: string; hiker: string;
  /** It heard them go in: nothing but getting out saves them. */
  sure: boolean;
  /** Creaks heard from inside. */
  creaks: number;
  /** When it last heard anything from inside, on its own clock. */
  heard: number;
  /** Seconds its claws have been on the hide. */
  claws: number;
};

export function createHideWatch() {
  const inside = new Map<string, string>(); // hiker -> hide
  const uses = new Map<string, number>();
  let quarry: Quarry | undefined;
  const mark = (hide: string, hiker: string, now: number) => {
    if (quarry?.hide !== hide || quarry.hiker !== hiker) quarry = { hide, hiker, sure: false, creaks: 0, heard: now, claws: 0 };
    quarry.heard = now;
    return quarry;
  };
  return {
    get quarry() { return quarry; },
    hideOf: (hiker: string) => inside.get(hiker),
    /** The host's word on who is inside, each tick: those who have just got in. */
    occupy(list: readonly Hidden[], hunting: boolean): Hidden[] {
      const entered: Hidden[] = [];
      for (const { hiker, hide } of list) {
        if (inside.get(hiker) === hide) continue;
        inside.set(hiker, hide); entered.push({ hiker, hide });
        if (hunting) uses.set(hide, (uses.get(hide) ?? 0) + 1);
      }
      for (const [hiker, hide] of inside) {
        if (list.some(h => h.hiker === hiker && h.hide === hide)) continue;
        inside.delete(hiker);
        if (quarry?.hiker === hiker) quarry = undefined;
      }
      return entered;
    },
    /** It heard them get in, close by. */
    entry(hide: string, hiker: string, now: number) { mark(hide, hiker, now).sure = true; return quarry!; },
    /** It heard them move inside. A creak that now means the take gives a fresh warning. */
    creak(hide: string, hiker: string, now: number) {
      const q = mark(hide, hiker, now), before = q.sure || q.creaks >= HIDE.creaksToTake;
      q.creaks++;
      if (!before && q.creaks >= HIDE.creaksToTake) q.claws = 0;
      return q;
    },
    /** Its claws are (still) on the hide; true when the warning has run out on someone it means to take. */
    claw(dt: number) {
      if (!quarry) return false;
      quarry.claws += dt;
      return (quarry.sure || quarry.creaks >= HIDE.creaksToTake) && quarry.claws >= HIDE.warning;
    },
    taking: () => !!quarry && (quarry.sure || quarry.creaks >= HIDE.creaksToTake),
    /** True (and the quarry dropped) when a creak has been followed by long enough silence. */
    forgive(now: number) {
      if (!quarry || quarry.sure || quarry.creaks >= HIDE.creaksToTake || now - quarry.heard < HIDE.forgive) return false;
      quarry = undefined;
      return true;
    },
    drop() { quarry = undefined; },
    /** Hides used often enough tonight to be checked first. */
    learned: (hide: string) => (uses.get(hide) ?? 0) >= HIDE.learnUses,
    uses: (hide: string) => uses.get(hide) ?? 0,
    /** A new night: what it learned is gone. */
    night() { uses.clear(); },
    reset() { inside.clear(); uses.clear(); quarry = undefined; },
  };
}
export type HideWatch = ReturnType<typeof createHideWatch>;
