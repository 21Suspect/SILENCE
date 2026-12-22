/**
 * Automatic quality: which level a machine runs while the Quality preset is on Automatic. It only ever picks one of the levels
 * (quality-levels.ts): the resolution stays the player's, and `ultra` is never picked for them.
 *
 * - The start: the level this GPU ran last time (remembered by its name), else one judged from the name (levelFor).
 * - Behind the loading veil a few frames are timed and the level settled (calibratedLevel), so the first seconds already run well.
 * - In play it only goes down, one level at a time: after about 5 s of the GPU clearly not keeping up, and with at least 20 s
 *   between two changes. Up waits for the next start, or for the menu to open after a long stretch with ample room. A slow frame,
 *   a menu, a hidden tab or a late processor move nothing.
 * Low is the floor: if it cannot hold the frame rate it stays there, and the menu says so.
 *
 * Pure: no DOM, no three.js (tests/core/auto-quality.test.mjs). The engine feeds it frame times and the GPU timer's results.
 */
import { LEVELS, PICTURE_KEYS, QUALITY_LEVELS, type Picture, type Quality, type QualityLevel } from './quality-levels';
import { deviceAA, type Device } from './device';
import { percentile, refreshInterval } from '../ui/frame-stats';

/** Its own key in localStorage, apart from the settings: what was found, by GPU name. */
export const AUTO_KEY = 'silence-auto';
/**
 * What a frame costs the GPU at each level, as a multiple of High's at the same resolution. Measured on an RTX 5070 Ti at 1920 x 1080
 * (2026-12-22): Low took 52 to 66 % of High's time by the view, Medium about 70 %, Ultra 105 to 113 % (at 3440 x 1440). A small GPU
 * saves more on Low, whose lean ground and missing multisampling weigh most there, so these err towards the lower level.
 */
export const LEVEL_COST: Record<QualityLevel, number> = { low: .6, medium: .72, high: 1, ultra: 1.1 };
/** The highest level picked without being asked. */
export const AUTO_CEILING: QualityLevel = 'high';
/** The budget is the frame's time less 10 %; clearly too slow is 10 % past that; a level up needs its cost under three quarters of it. */
const AIR = .9, CLEARLY = 1.1, AMPLE = .75;
/** How long the GPU is watched and for what share of it it must be late; what a level up looks back on; the least time between changes. */
const LATE_MS = 5000, LATE_SHARE = .75, UP_MS = 15000, KEEP_MS = 20000, APART_MS = 20000;

const rank = (level: QualityLevel) => QUALITY_LEVELS.indexOf(level);
const beside = (level: QualityLevel, by: number) => QUALITY_LEVELS[Math.max(0, Math.min(QUALITY_LEVELS.length - 1, rank(level) + by))];
const sorted = (values: number[]) => values.sort((a, b) => a - b);
const median = (values: number[]) => percentile(sorted([...values]), .5);
const share = (values: number[], late: (v: number) => boolean) => values.filter(late).length / Math.max(1, values.length);

/** A level judged from the GPU's name, before anything was measured. */
export function levelFor(device: Device): QualityLevel {
  const { vendor, renderer: name, os, discrete } = device;
  if (device.api === 'software' || os === 'ios' || os === 'android' || vendor === 'mobile') return 'low';
  // Firefox names a family, not the card ("NVIDIA GeForce GTX 980, or similar").
  if (/or similar/i.test(name)) return 'medium';
  if (vendor === 'apple') return /\bM\d+ (Pro|Max|Ultra)\b/.test(name) ? 'high' : 'medium';
  if (vendor === 'nvidia') {
    if (/\bGT\s*\d{3,4}\b/.test(name)) return 'low';
    // RTX from the 60 class up; the small ones (x050, the lesser workstation parts), GTX, MX and Quadro a level under.
    return /\bRTX\b/.test(name) && !/RTX\s*\d050\b|RTX\s*A(500|1000|2000)\b|RTX\s*(500|1000|2000) Ada/.test(name) ? 'high' : 'medium';
  }
  if (vendor === 'amd') {
    // Of the integrated parts only the large ones (16 to 40 compute units) start above the floor.
    if (!discrete) return /\b(890M|80[56]0S)\b/.test(name) ? 'medium' : 'low';
    // RX 5600 and newer above the x500 class; older and smaller cards, and the Pro ones of Macs and workstations, a level under.
    const rx = /\bRX\s*(\d{4})/.exec(name);
    return rx && Number(rx[1]) >= 5600 && !/\bRX\s*6[345]00/.test(name) ? 'high' : 'medium';
  }
  if (vendor === 'intel') {
    if (discrete) return /\b(A[57]\d\d|B[57]\d\d|B[5-7]\d)\b/.test(name) ? 'high' : 'medium';
    // Arc sharing the memory (Meteor, Lunar, Arrow, Panther Lake); UHD, Iris and plain "Intel(R) Graphics" at the floor.
    return /\bArc\b/i.test(name) ? 'medium' : 'low';
  }
  return 'medium';
}

export function startingLevel(device: Device, saved?: QualityLevel): QualityLevel {
  if (device.api === 'software') return 'low';
  if (!saved) return levelFor(device);
  return rank(saved) > rank(AUTO_CEILING) ? AUTO_CEILING : saved;
}

/**
 * The level for a GPU that took `gpuMs` a frame at `level`: down while its cost would clearly break the budget, else up (never past
 * High) while the higher one would leave ample room. `goalMs` is the frame the game is after.
 */
export function calibratedLevel(gpuMs: number, level: QualityLevel, goalMs: number): QualityLevel {
  if (!(gpuMs > 0)) return level;
  const budget = goalMs * AIR, cost = (other: QualityLevel) => gpuMs * LEVEL_COST[other] / LEVEL_COST[level];
  let chosen = level;
  while (chosen !== 'low' && cost(chosen) > budget * CLEARLY) chosen = beside(chosen, -1);
  if (chosen === level) while (rank(chosen) < rank(AUTO_CEILING) && cost(beside(chosen, 1)) <= budget * AMPLE) chosen = beside(chosen, 1);
  return chosen;
}

/**
 * What to draw: the preset's level, the automatic one (also while a dev hook holds it), or the player's own values when custom.
 * Computed, never written back over those values.
 */
export function effectivePicture(settings: Picture & { quality: Quality }, device: Device, auto: { level: QualityLevel; forced?: QualityLevel }, forDevice = true): Picture {
  const quality = auto.forced ? 'auto' : settings.quality;
  if (quality === 'custom') return Object.fromEntries(PICTURE_KEYS.map(key => [key, settings[key]])) as Picture;
  const picture = { ...LEVELS[quality === 'auto' ? auto.level : quality] };
  if (forDevice) picture.aa = deviceAA(device, picture.aa);
  return picture;
}

/**
 * A change of level in play goes one costly thing at a time, STEP_MS apart, so that their re-allocations do not land in one
 * frame: the multisampled target, the sun's shadow map, what is only uniforms, the fog's and water's targets, the texture filter.
 */
export const STEP_MS = 300;
const STEPS: (keyof Picture)[][] = [['aa'], ['shadows', 'shadowRate'], ['groundDetail'], ['ambientOcclusion'], ['fog'], ['waterDetail', 'reflections'], ['forestDetail'], ['anisotropy']];
/** `current` with the next of these that differs taken over from `wanted`; `wanted` itself once nothing else is left. */
export function nextStep(current: Picture, wanted: Picture): Picture {
  const keys = STEPS.find(group => group.some(key => current[key] !== wanted[key]));
  if (!keys) return wanted;
  const next = { ...current };
  for (const key of keys) next[key] = wanted[key];
  return PICTURE_KEYS.every(key => next[key] === wanted[key]) ? wanted : next;
}

const stored = (text: string | null): Record<string, unknown> => {
  try {
    const value: unknown = JSON.parse(text ?? '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch { return {}; }
};
export function rememberedLevel(text: string | null, gpu: string): QualityLevel | undefined {
  const value = stored(text)[gpu] as QualityLevel;
  return QUALITY_LEVELS.includes(value) ? value : undefined;
}
/** The text to keep, with this GPU's level newest; the last eight are enough. */
export function rememberLevel(text: string | null, gpu: string, level: QualityLevel): string {
  const all = stored(text);
  delete all[gpu]; all[gpu] = level;
  return JSON.stringify(Object.fromEntries(Object.entries(all).slice(-8)));
}

export type AutoQualityOptions = {
  device: Device;
  /** Whether the GPU can be timed. Without it only late frames are judged, and nothing goes up. */
  timed: boolean;
  /** Where the level found is kept for the next start (AUTO_KEY). Either may throw. */
  storage?: { get: () => string | null; set: (text: string) => void };
  /** `perfOn('autoQuality')` off: the level judged by name, and nothing moves. */
  fixed?: boolean;
};

export function createAutoQuality({ device, timed, storage, fixed = false }: AutoQualityOptions) {
  let saved: QualityLevel | undefined;
  try { if (!fixed) saved = rememberedLevel(storage?.get() ?? null, device.renderer); } catch { /* no storage: judged by name */ }
  let level = startingLevel(device, saved), own = level, forced: QualityLevel | undefined;
  let struggling = false, load = 0, live = false;
  let frames: { t: number; interval: number; cpu: number }[] = [], times: { t: number; ms: number }[] = [], arrived: number[] = [];
  let lastFrame = -Infinity, holdUntil = 0, since = Infinity, changedAt = -Infinity, lookedAt = -Infinity;
  let calibration: { since: number; skip: number; ms: number[] } | undefined, calibrated = false, settle = 0;
  /** The screen's frame interval, as short as it has been seen: a slow spell while loading says nothing once it has done better. */
  let screenMs = Infinity;
  const slow = new Set<QualityLevel>(), screen: number[] = [];
  const decisions: { at: number; from: QualityLevel; to: QualityLevel; why: string }[] = [];

  /** The made-up cost of a dev hook, given at High and shrinking with the level as real work would. */
  const fake = () => load * LEVEL_COST[level];
  const restart = (until: number) => { frames = []; times = []; arrived = []; since = Infinity; holdUntil = until; lookedAt = -Infinity; };
  /** The frame the game is after: the limit, else 60 a second, and never more than the screen shows. */
  const goalMs = (cap: number) => Math.max(1000 / (cap > 0 ? cap : 60), screenMs < Infinity ? screenMs : 0);
  const keep = () => {
    if (fixed || forced || load) return;
    try { storage?.set(rememberLevel(storage.get(), device.renderer, level)); } catch { /* a private window: judged again next time */ }
  };
  const record = (to: QualityLevel, now: number, why: string) => {
    decisions.push({ at: Math.round(now), from: level, to, why });
    if (decisions.length > 20) decisions.shift();
  };
  const move = (to: QualityLevel, now: number, why: string) => {
    record(to, now, why);
    level = to; changedAt = now; struggling = false;
    restart(now + 3000); keep();
  };

  return {
    get level() { return level; },
    get forced() { return forced; },
    get live() { return live; },
    set live(on: boolean) { live = on; },
    set load(ms: number) { load = Number.isFinite(ms) && ms > 0 ? ms : 0; },

    /** A GPU time, whenever the timer has one. */
    sample(ms: number) { if (ms >= 0 && Number.isFinite(ms) && arrived.length < 120) arrived.push(ms); },
    /** A frame in which nothing of the world was drawn (menu, loading): its interval is the screen's own. */
    idle(interval: number, cpu: number) {
      if (!(cpu < 4 && interval > 2 && interval < 60)) return;
      screen.push(interval);
      if (screen.length > 90) screen.shift();
      if (screen.length >= 30) screenMs = Math.min(screenMs, refreshInterval(sorted([...screen])));
    },

    /** A frame drawn in play: `interval` since the one before, `cpu` of the page's work on it, `cap` the frame rate limit. */
    frame(now: number, interval: number, cpu: number, cap: number) {
      // Back from a menu, another window or a stall: what came before says nothing about now.
      if (now - lastFrame > 1500) restart(Math.max(holdUntil, now + 1500));
      lastFrame = now;
      if (fixed || now < holdUntil || !(interval > 0 && interval <= 1500)) { arrived = []; return; }
      since = Math.min(since, now);
      frames.push({ t: now, interval: interval + (timed ? 0 : fake()), cpu });
      for (const ms of arrived.splice(0)) times.push({ t: now, ms: ms + fake() });
      while (frames[0].t < now - KEEP_MS) frames.shift();
      while (times.length && times[0].t < now - KEEP_MS) times.shift();
      // Four looks a second are plenty, and keep the sorting out of most frames.
      if (now - since < LATE_MS || now - lookedAt < 250) return;
      lookedAt = now;
      const goal = goalMs(cap), recent = frames.filter(f => f.t > now - LATE_MS), cpuMs = median(recent.map(f => f.cpu));
      let late: number;
      if (timed) {
        const gpu = times.filter(s => s.t > now - LATE_MS).map(s => s.ms);
        if (gpu.length < 3) return;
        // A late processor is not helped by drawing less.
        late = cpuMs > goal * AIR && cpuMs >= median(gpu) ? 0 : share(gpu, ms => ms > goal * AIR * CLEARLY);
      } else late = cpuMs > goal * .8 ? 0 : share(recent.map(f => f.interval), ms => ms > goal * 1.2);
      if (late < LATE_SHARE) { if (late <= .25) struggling = false; return; }
      if (level === 'low') struggling = true;
      else if (now - changedAt >= APART_MS) { slow.add(level); move(beside(level, -1), now, `the GPU was late in ${Math.round(late * 100)} % of the last ${LATE_MS / 1000} s`); }
    },

    /** The menu opened: the one moment in a session a level may go up, after a long stretch in which the higher one had ample room. */
    menu(now: number, cap: number) {
      if (fixed || forced || !timed || rank(level) >= rank(AUTO_CEILING) || now - changedAt < APART_MS || !(lastFrame - since >= UP_MS) || times.length < 10) return;
      const up = beside(level, 1), heavy = percentile(sorted(times.map(s => s.ms)), .9);
      if (!slow.has(up) && heavy * LEVEL_COST[up] / LEVEL_COST[level] <= goalMs(cap) * AIR * AMPLE) move(up, now, `room: ${heavy.toFixed(1)} ms a frame`);
    },

    /**
     * For each frame drawn behind the loading veil once the warm-up is done: true while more are wanted. It times them at the level
     * standing, settles on the level they call for, and asks for two more frames if that changed it.
     */
    calibrate(now: number, cap: number) {
      if (fixed || forced || !timed) return false;
      if (calibrated) return settle-- > 0;
      // The first results may still be the warm-up's.
      const c = calibration ??= { since: now, skip: 2, ms: [] };
      for (const ms of arrived.splice(0)) if (c.skip > 0) c.skip--; else c.ms.push(ms + fake());
      const waited = now - c.since;
      if (c.ms.length < 6 && !(c.ms.length >= 2 && waited > 1500) && waited < 4000) return true;
      calibrated = true;
      if (c.ms.length) {
        const ms = median(c.ms), to = calibratedLevel(ms, level, goalMs(cap)), why = `${ms.toFixed(1)} ms a frame behind the veil`;
        if (to !== level) { move(to, now, why); settle = 2; } else { record(to, now, why); keep(); }
      }
      return settle-- > 0;
    },

    /** Dev: hold the automatic at a level (it may still step down from it); undefined lets go, back to its own. */
    force(to?: QualityLevel) {
      if (to) { if (!forced) own = level; forced = level = to; }
      else if (forced) { forced = undefined; level = own; }
      struggling = false; restart(0);
    },
    /** The resolution changed: as far as the frame goes this is another machine. */
    reset() { slow.clear(); struggling = false; restart(0); },

    /** The menu's line. */
    note(cap: number) {
      const fps = Math.round(1000 / goalMs(cap)), name = level[0].toUpperCase() + level.slice(1);
      return struggling ? `Automatic: running ${name}, below ${fps} fps here; a lower Resolution helps` : `Automatic: running ${name}, aiming for ${fps} fps`;
    },
    state(cap: number) {
      return {
        level, forced, struggling, fixed, timed, live, gpuLoad: load, goalFps: Math.round(1000 / goalMs(cap)),
        gpuMs: times.length ? median(times.map(s => s.ms)) : undefined, cpuMs: frames.length ? median(frames.map(f => f.cpu)) : undefined,
        samples: times.length, watchedMs: since < Infinity ? Math.round(lastFrame - since) : 0, decisions: decisions.slice(),
      };
    },
  };
}
export type AutoQuality = ReturnType<typeof createAutoQuality>;
