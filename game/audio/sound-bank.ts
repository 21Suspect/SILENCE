import { BEDS, bedName, type BedKind } from './creature-steps';

/** Takes in public/audio/creature, built by tools/assets/audio/creature_sounds.py. */
export const CREATURE_TAKES = { screech: 5, hiss: 6, branch: 6, call: 4, clicks: 8, knock_trunk: 4 } as const;
export type CreatureSound = keyof typeof CREATURE_TAKES;
export type Clip =
  | { family: 'voice'; name: CreatureSound; path: string }
  | { family: 'step' | 'forest' | 'reveal'; name: string; path: string };

type FieldState = { age: number; darkness: number; river: number; shore: number };
const takes = Object.entries(CREATURE_TAKES) as [CreatureSound, number][];
const steps = Object.entries(BEDS) as [BedKind, number][];
const forest = (name: string): Clip => ({ family:'forest', name, path:'/audio/ambience/' + name + '.mp3' });
const voice = (name: CreatureSound, i: number): Clip => ({ family:'voice', name, path:'/audio/creature/' + name + '_' + i + '.mp3' });
const step = (kind: BedKind, i: number): Clip => {
  const name = bedName(kind, i);
  return { family:'step', name, path:'/audio/footsteps/' + name + '.wav' };
};

/** An independent lane for long field recordings keeps footsteps and the creature responsive.
 * Entries count against the limit through decode and installation, including a rejected request. */
export function createClipQueue(limit: number, load: (clip: Clip) => Promise<void>, fail: (clip: Clip, error: unknown) => void) {
  const pending: Clip[] = [], seen = new Set<string>();
  let running = 0, closed = false;
  function pump() {
    while (!closed && pending.length && running < limit) {
      const job = pending.shift()!;
      running++;
      void load(job).catch(error => { if (!closed) fail(job, error); }).finally(() => { running--; pump(); });
    }
  }
  return {
    add(clip: Clip) {
      if (closed || seen.has(clip.path)) return;
      seen.add(clip.path);
      pending.push(clip);
      pump();
    },
    close() { closed = true; pending.length = 0; },
  };
}

/** A recording for each urgent cue first. Vary the takes once the first movement is audible.
 * The two 205 s day beds and the shore and stream recordings are expensive to retain decoded. */
export function createSoundPlan(queue: (clip: Clip) => void, coast: boolean, staged: boolean) {
  const queueStep = (kind: BedKind, take: number) => queue(step(kind, take));
  queueStep('wood', 0); queueStep('gravel', 0); queue(voice('clicks', 1));
  for (const [name] of takes) if (name !== 'clicks') queue(voice(name, 1));
  for (const kind of ['sand','stone'] as const) { queueStep(kind, 0); queueStep(kind, 3); }
  queue({ family:'reveal', name:'reveal', path:'/audio/scary%20sound.mp3' });
  let offered = false, alternates = false, next = -1;
  const fields = new Set<string>();
  const request = (name: string) => {
    if (fields.has(name)) return;
    fields.add(name); queue(forest(name));
  };
  function update({ age, darkness, river, shore }: FieldState) {
    if (next > age) return;
    next = age + .5;
    if (!offered && (age > .45 || !staged)) {
      offered = true;
      // A guest can join a night already in progress. Give the close grab
      // its own throat rattle before the second takes of all the boots.
      queue(voice('hiss',3));
      for (const [kind, n] of steps) for (let i=1; i<n; i++) {
        if ((kind === 'sand' || kind === 'stone') && i === 3) continue;
        queueStep(kind, i);
      }
    }
    if (!alternates && (age > 4 || !staged)) {
      alternates = true;
      const most = Math.max(...Object.values(CREATURE_TAKES));
      for (let i=2; i<=most; i++) for (const [name,n] of takes)
        if (i <= n && !(name==='hiss' && i===3)) queue(voice(name, i));
    }
    if (darkness < .92 || !staged) request('day_1');
    if (darkness > .12 || !staged) request('night_1');
    if (river < 115 || !staged) request('river');
    if (coast && (shore < 165 || !staged)) request('surf');
    request('wind');
    if ((darkness < .85 && age > 55) || !staged) request('day_2');
    if ((darkness > .3 && age > 40) || !staged) request('night_2');
    if ((darkness > .63 && age > 25) || !staged) request('owls');
  }
  if (!staged) update({ age: 0, darkness: 0, river: 0, shore: 0 });
  return update;
}

export function createSoundBank(context: AudioContext, coast: boolean, staged: boolean, install: (clip: Clip, data: AudioBuffer) => void) {
  const abort = new AbortController();
  // Most devices run at 48 kHz. The eight ambient tracks alone total 887 s. Keep the
  // incidental atmosphere at 24 kHz. All close sounds retain the hardware rate.
  let ambient: BaseAudioContext | undefined;
  function decoder() {
    if (ambient) return ambient;
    if (staged && context.sampleRate > 24000 && typeof OfflineAudioContext !== 'undefined') {
      try { ambient = new OfflineAudioContext(2, 1, 24000); }
      catch { /* Fall back to the main decoder in browsers that limit contexts. */ }
    }
    return ambient ??= context;
  }
  const load = async (clip: Clip) => {
    const response = await fetch(clip.path, {signal: abort.signal});
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const bytes = await response.arrayBuffer();
    if (abort.signal.aborted) return;
    const c = clip.family === 'forest' ? decoder() : context;
    let data: AudioBuffer;
    if (c === context) data = await context.decodeAudioData(bytes);
    else {
      // Some engines accept the low-rate context but reject a decode on it. The
      // first decoder detaches its input, so retain the compressed bytes for retry.
      try { data = await c.decodeAudioData(bytes.slice(0)); }
      catch {
        if (abort.signal.aborted) return;
        data = await context.decodeAudioData(bytes);
        if (!abort.signal.aborted) ambient = context;
      }
    }
    if (!abort.signal.aborted) install(clip, data);
  };
  const failed = (clip: Clip, error: unknown) => console.warn('SILENCE could not load ' + clip.path, error);
  const fx = createClipQueue(staged ? 3 : Infinity, load, failed);
  const beds = createClipQueue(staged ? 1 : Infinity, load, failed);
  const schedule = createSoundPlan(clip => (clip.family === 'forest' ? beds : fx).add(clip), coast, staged);
  return {
    update: schedule,
    dispose() { fx.close(); beds.close(); abort.abort(); ambient = undefined; },
  };
}

/** Fold the tail into the beginning and return the exclusive loop end, in seconds.
 * Touch only the overlap. Long stretches of stereo samples stay in their decoded buffer. */
export function closeWaterLoop(buffer: AudioBuffer) {
  const n = Math.min(buffer.sampleRate * 3, Math.floor(buffer.length / 4));
  const end = buffer.length - n;
  for (let c=0; c<buffer.numberOfChannels; c++) {
    const channel = buffer.getChannelData(c);
    for (let i=0; i<n; i++) {
      const t = i / n;
      channel[i] = channel[i] * Math.sqrt(t) + channel[end+i] * Math.sqrt(1-t);
    }
  }
  return end / buffer.sampleRate;
}
