/**
 * The chapel's bell, made rather than sampled. A bronze bell's partials are not harmonics: the hum an octave under the strike
 * note, the prime at it, the minor third above (the sound that says "church bell"), the fifth and the nominal an octave up, and a
 * few short bright ones from the blow. Each is a close pair, because no casting is quite round, so every partial beats slowly. The
 * hum outlasts the rest by seconds.
 *
 * Far off it is quieter, duller (the air takes the top first) and late, at the speed of sound. Nothing here is heard by the
 * Listener: its noise is the reducer's, one per toll (game/sim/run/place-jobs.ts).
 */
type Point = { x: number; y: number; z: number };
export type Output = { context: BaseAudioContext; bus: AudioNode };

export const BELL_PRIME = 392;
/** `ratio` to the prime, relative level, seconds to die away, and how fast the pair beats (Hz). */
export const BELL_PARTIALS = [
  { ratio: .5, level: .5, decay: 8.5, beat: .55 }, { ratio: 1, level: .9, decay: 5.5, beat: .9 },
  { ratio: 1.189, level: .66, decay: 4.3, beat: 1.3 }, { ratio: 1.498, level: .34, decay: 2.8, beat: .7 },
  { ratio: 2, level: 1, decay: 3.4, beat: 1.7 }, { ratio: 2.66, level: .26, decay: 1.5, beat: 2.3 },
  { ratio: 3.01, level: .2, decay: 1.1, beat: 3.1 }, { ratio: 4.16, level: .13, decay: .65, beat: 4.2 },
] as const;
const LEVEL = .15, SOUND = 343;

/** A bell is made to carry: still clear across the island, but small, dull and late from the far shore. */
export function bellHearing(distance: number) {
  const d = Math.max(0, distance);
  return { gain: 30 / (30 + .6 * Math.max(0, d - 30)), lowpass: 600 + 9000 / (1 + d / 70), delay: d / SOUND };
}

export function createBellAudio() {
  type Voice = { context: BaseAudioContext; gain: GainNode; filter: BiquadFilterNode; pan: PannerNode; sources: Map<AudioScheduledSourceNode, AudioNode[]> };
  let voice: Voice | undefined, noise: { context: BaseAudioContext; buffer: AudioBuffer } | undefined;

  const release = (v: Voice) => { v.gain.disconnect(); v.filter.disconnect(); v.pan.disconnect(); if (voice === v) voice = undefined; };
  /** Nodes go when the last source feeding them ends. */
  function track(v: Voice, source: AudioScheduledSourceNode, own: AudioNode[]) {
    v.sources.set(source, own);
    source.onended = () => {
      source.onended = null; source.disconnect();
      v.sources.delete(source);
      for (const node of own) if (![...v.sources.values()].some(list => list.includes(node))) node.disconnect();
      if (!v.sources.size) release(v);
    };
  }
  function stop() {
    const v = voice;
    if (!v) return;
    voice = undefined;
    for (const [source, own] of v.sources) { source.onended = null; try { source.stop(); } catch { /* already over */ } source.disconnect(); for (const n of own) n.disconnect(); }
    v.sources.clear();
    release(v);
  }
  function toll(v: Voice, at: number) {
    const c = v.context;
    for (const p of BELL_PARTIALS) {
      const env = c.createGain(), f = BELL_PRIME * p.ratio;
      env.gain.setValueAtTime(0, at);
      env.gain.linearRampToValueAtTime(p.level * .5, at + .004);
      env.gain.exponentialRampToValueAtTime(p.level * .0006, at + p.decay);
      env.connect(v.gain);
      for (const side of [-.5, .5]) {
        const osc = c.createOscillator();
        osc.type = 'sine'; osc.frequency.value = f + p.beat * side;
        osc.connect(env); track(v, osc, [env]); osc.start(at); osc.stop(at + p.decay + .05);
      }
    }
    // The clapper's blow: a few hundredths of a second of bright metal.
    if (noise?.context !== c) {
      const buffer = c.createBuffer(1, Math.floor(c.sampleRate * .08), c.sampleRate), data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      noise = { context: c, buffer };
    }
    const clap = c.createBufferSource(), band = c.createBiquadFilter(), env = c.createGain();
    clap.buffer = noise.buffer; band.type = 'bandpass'; band.frequency.value = 2300; band.Q.value = .9;
    env.gain.setValueAtTime(0, at); env.gain.linearRampToValueAtTime(.5, at + .002); env.gain.exponentialRampToValueAtTime(.001, at + .06);
    clap.connect(band).connect(env).connect(v.gain);
    track(v, clap, [band, env]); clap.start(at); clap.stop(at + .07);
  }
  function hear(v: Voice, at: Point, listener: Point, now: boolean) {
    const h = bellHearing(Math.hypot(at.x - listener.x, at.y - listener.y, at.z - listener.z));
    if (now) { v.gain.gain.value = LEVEL * h.gain; v.filter.frequency.value = h.lowpass; }
    else { v.gain.gain.setTargetAtTime(LEVEL * h.gain, v.context.currentTime, .1); v.filter.frequency.setTargetAtTime(h.lowpass, v.context.currentTime, .1); }
  }

  return {
    /**
     * The rope was pulled `since` seconds ago: sound the tolls still to come, `gap` seconds apart. A late joiner hears only the
     * rest; a toll more than half a second gone is left alone.
     */
    ring(out: Output, at: Point, listener: Point, since: number, tolls: number, gap: number) {
      stop();
      const c = out.context, first = tolls - 1;
      if (since > first * gap + .5) return;
      const gain = c.createGain(), filter = c.createBiquadFilter(), pan = c.createPanner();
      filter.type = 'lowpass'; filter.Q.value = -.5;
      pan.panningModel = 'HRTF'; pan.rolloffFactor = 0;
      pan.positionX.value = at.x; pan.positionY.value = at.y; pan.positionZ.value = at.z;
      gain.connect(filter).connect(pan).connect(out.bus);
      voice = { context: c, gain, filter, pan, sources: new Map() };
      hear(voice, at, listener, true);
      const delay = bellHearing(Math.hypot(at.x - listener.x, at.y - listener.y, at.z - listener.z)).delay;
      for (let k = 0; k < tolls; k++) {
        const wait = k * gap - since;
        if (wait > -.5) toll(voice, c.currentTime + Math.max(.02, wait + delay));
      }
    },
    /** Once a frame while it rings: the listener may walk towards it. */
    update(at: Point, listener: Point) { if (voice) hear(voice, at, listener, false); },
    get ringing() { return !!voice; },
    stop, dispose() { stop(); noise = undefined; },
  };
}
