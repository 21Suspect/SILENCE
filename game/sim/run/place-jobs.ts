import { NOISE } from '../noise/noise-scale';
import { RUN } from './run';
import { isCase, type CaseId } from './field-cases';

/**
 * Places with a job (docs/next-level.md, section 2): the chapel's bell, the water tower's siren and the lookout's fire finder.
 * Each is a hold, works once a day (until the next dawn) and is decided by the host.
 *
 * The rules are here and their state rides in the objectives' state (ObjectiveState.jobs) rather than beside it like the pebble
 * pockets: a guest's use is then checked for reach like any other action, the events reach the crew on the same packets and a late
 * joiner gets the whole of it with the first snapshot, with no new messages to get wrong.
 *
 * Times are the run's clock in absolute game hours. A game hour is a minute of play at the run's pace, and the engine holds the
 * clock to that pace while anything here is sounding (jobsSounding). A paused host, a dawn and a developer's set-back then act on
 * these as they do on the pump.
 */
export type JobId = 'bell' | 'siren' | 'sight';
type Point = { x: number; z: number };

/** Holds, delays and lengths in seconds; distances in metres. */
export const JOBS = {
  bell: { hold: 1.4, tolls: 5, gap: 2.4 },
  siren: { hold: 3, delay: 12, wail: 25 },
  // 320 m: at 260 the default island showed one case from the top, and 12 other islands 1 to 3; at 320 ten of the 12 show three.
  sight: { hold: 4, reach: 320, cases: 3, near: 150 },
} as const;
const SECONDS = 60, EPSILON = 1e-6;
/** A toll overdue by more than this (a night lost or slept through in one step) is dropped, not sounded late at dawn. */
const STALE_SECONDS = 6;

export type PlaceJobs = {
  /** The clock at which each was last used. */
  used: Partial<Record<JobId, number>>;
  /** How many of the bell's tolls have sounded, who pulled the rope and where the tolls are heard from. */
  tolls: number; ringer?: string; bellAt?: Point;
  /** Tool cases ringed from the lookout. */
  seen: CaseId[];
};
export const freshJobs = (): PlaceJobs => ({ used: {}, tolls: 0, seen: [] });

/** Which day of the run a moment belongs to: days change at dawn, not at midnight. */
export const jobDay = (clock: number) => Math.floor((clock - RUN.dawnHour) / 24);
export const usedToday = (jobs: PlaceJobs | undefined, id: JobId, clock: number) => {
  const at = jobs?.used[id];
  return at !== undefined && jobDay(at) === jobDay(clock);
};

/** The siren from the moment it is wound until it has finished wailing. `seconds` count from the winding. */
export function sirenState(jobs: PlaceJobs | undefined, clock: number) {
  const at = jobs?.used.siren;
  if (at === undefined) return;
  const seconds = (clock - at) * SECONDS;
  if (seconds < -EPSILON || seconds >= JOBS.siren.delay + JOBS.siren.wail - EPSILON) return;
  return { wailing: seconds >= JOBS.siren.delay - EPSILON, seconds };
}
export function bellRinging(jobs: PlaceJobs | undefined, clock: number) {
  const at = jobs?.used.bell;
  if (at === undefined || jobs!.tolls >= JOBS.bell.tolls) return false;
  const seconds = (clock - at) * SECONDS;
  return seconds >= -EPSILON && seconds < (JOBS.bell.tolls - 1) * JOBS.bell.gap + STALE_SECONDS;
}
/** Whether something here is counting down or making noise: the run's clock must then keep real time. */
export const jobsSounding = (jobs: PlaceJobs | undefined, clock: number) => !!sirenState(jobs, clock) || bellRinging(jobs, clock);
export const jobReady = (jobs: PlaceJobs | undefined, id: JobId, clock: number) => !usedToday(jobs, id, clock) &&
  !(id === 'bell' && bellRinging(jobs, clock)) && !(id === 'siren' && !!sirenState(jobs, clock));

export type CaseSite = Point & { id: CaseId };
/** The completed fields are the host's (game/render/props/jobs-runtime.ts); a guest sends only the type and its own id. */
export type JobAction =
  | { type: 'ring-bell'; player: string; at?: Point }
  | { type: 'wind-siren'; player: string }
  | { type: 'sight-finder'; player: string; from?: Point; sites?: readonly CaseSite[]; listener?: Point };

export const BEARINGS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;
export type ListenerReport = { bearing: typeof BEARINGS[number]; range: 'near' | 'far' };
export type JobEvent =
  | { type: 'bell-rung'; player: string }
  | { type: 'siren-wound'; player: string }
  | { type: 'sighted'; player: string; found: CaseId[]; report?: ListenerReport };
/** Each toll is its own one-off noise on the Listener's stream, heard by the whole island. */
export type TollNoise = { type: 'noise'; loudness: number; source: 'chapel-bell'; poi: 'chapel'; x?: number; z?: number; hiker?: string };

/** Which compass point and how far, and no more. North is -z, as on the map. */
export function listenerReport(from: Point, at: Point): ListenerReport {
  const dx = at.x - from.x, dz = at.z - from.z;
  const octant = Math.round(Math.atan2(dx, -dz) / (Math.PI / 4));
  return { bearing: BEARINGS[(octant + 8) % 8], range: Math.hypot(dx, dz) < JOBS.sight.near ? 'near' : 'far' };
}
export const nightAt = (clock: number) => {
  const hour = ((clock % 24) + 24) % 24;
  return hour >= RUN.duskHour || hour < RUN.dawnHour;
};

/** The nearest unopened cases within sight that are not marked already, nearest first. What is in them is nobody's business. */
export function lookoutCases(sites: readonly CaseSite[], from: Point, searched: readonly CaseId[], seen: readonly CaseId[]): CaseId[] {
  return sites.filter(s => isCase(s.id) && !searched.includes(s.id) && !seen.includes(s.id))
    .map(s => ({ id: s.id, d: Math.hypot(s.x - from.x, s.z - from.z) }))
    .filter(s => s.d <= JOBS.sight.reach)
    .sort((a, b) => a.d - b.d || (a.id < b.id ? -1 : 1))
    .slice(0, JOBS.sight.cases).map(s => s.id);
}

const toll = (jobs: PlaceJobs): TollNoise => ({ type: 'noise', loudness: NOISE.island, source: 'chapel-bell', poi: 'chapel',
  ...(jobs.bellAt ? { x: jobs.bellAt.x, z: jobs.bellAt.z } : {}), ...(jobs.ringer ? { hiker: jobs.ringer } : {}) });

/** A completed hold. Undefined refuses it: used today, or the host never filled in what the finder can see. Never mutates `jobs`. */
export function useJob(jobs: PlaceJobs | undefined, a: JobAction, clock: number, searched: readonly CaseId[]):
  { jobs: PlaceJobs; events: (JobEvent | TollNoise)[] } | undefined {
  const next: PlaceJobs = { ...(jobs ?? freshJobs()) };
  const id: JobId = a.type === 'ring-bell' ? 'bell' : a.type === 'wind-siren' ? 'siren' : 'sight';
  if (!jobReady(jobs, id, clock)) return;
  next.used = { ...next.used, [id]: clock };
  if (a.type === 'ring-bell') {
    next.tolls = 1; next.ringer = a.player;
    if (a.at) next.bellAt = { x: a.at.x, z: a.at.z };
    return { jobs: next, events: [{ type: 'bell-rung', player: a.player }, toll(next)] };
  }
  if (a.type === 'wind-siren') return { jobs: next, events: [{ type: 'siren-wound', player: a.player }] };
  if (!a.from || !a.sites) return;
  const found = lookoutCases(a.sites, a.from, searched, next.seen);
  next.seen = [...next.seen, ...found];
  const report = a.listener && nightAt(clock) ? listenerReport(a.from, a.listener) : undefined;
  return { jobs: next, events: [{ type: 'sighted', player: a.player, found, ...(report ? { report } : {}) }] };
}

/** The bell's later tolls as the clock passes them. Returns `jobs` itself when nothing is due. */
export function tickJobs(jobs: PlaceJobs, clock: number): { jobs: PlaceJobs; events: TollNoise[] } {
  const at = jobs.used.bell, events: TollNoise[] = [];
  let tolls = jobs.tolls;
  if (at !== undefined) for (; tolls < JOBS.bell.tolls; tolls++) {
    const late = (clock - at) * SECONDS - tolls * JOBS.bell.gap;
    if (late < -EPSILON) break;
    if (late < STALE_SECONDS) events.push(toll(jobs));
  }
  return { jobs: tolls === jobs.tolls ? jobs : { ...jobs, tolls }, events };
}

/** A developer's set-back moves the times with the clock, so nothing is left counting down from the future. */
export function rewindJobs(jobs: PlaceJobs, shift: (at: number) => number): PlaceJobs {
  return { ...jobs, used: Object.fromEntries(Object.entries(jobs.used).map(([id, at]) => [id, shift(at)])) };
}
