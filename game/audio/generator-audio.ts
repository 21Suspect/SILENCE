import { firingHz } from './engines';
import type { Voice } from './creature-steps';

/**
 * Pulling the relay generator's cord, made rather than sampled (docs/gameplay-plan.md, "The quest flow and finding things"): the cord
 * whipping out of the housing (a fast rising rope zip with a ratchet clatter), then the cold diesel turning over, heavy compression
 * chuffs. Pulled without luck they slow and die out; when it catches they come faster and run together into the running engine's
 * firing rate (engines.ts) with a deep "brr" over the last of them, and the running hum (audio.ts engine()) fades in under that, so
 * it is one continuous sound. pullPlan is pure (and tested); buildPull plays it. The soundboard (tools/sounds/creature.html) and the
 * game play the same thing. How loud the Listener finds it (NOISE.pullCord) is the reducer's business, not this file's.
 */

/** The cord: a rope zip rising from `from` to `to` Hz of band-passed noise over `length` s, its pawl clicking from `ratchet[0]` to `ratchet[1]` per second. */
export const CORD = { length: .3, from: 500, to: 2800, level: .2, ratchet: [16, 62] as const, click: .16 };
/** What the engine is, in the mix's units: the chuff's thump (a sine falling from `thump[0]` to `thump[1]` Hz) against the running loop's .55 level at 5 m. */
export const CHUFF = { thump: [74, 38] as const, thumpLength: .13, puff: 520, level: .5 };

export type PullChuff = { at: number; gain: number; pitch: number };
export type PullPlan = {
  caught: boolean;
  outboard?: boolean;
  /** Seconds the cord's zip lasts, and the times (s) its pawl clicks, getting closer together. */
  zip: number; ticks: number[];
  /** Each chuff of the engine turning over: when (s from the start of the pull), how hard (0 to 1) and its pitch (a multiple of the thump). */
  chuffs: PullChuff[];
  /** A caught engine: the "brr" (a deep gated buzz) from `from` to `to` s, at its firing rate rising `fromHz` to `toHz`; and when the running hum is let in. */
  brr?: { from: number; to: number; fromHz: number; toHz: number; level: number };
  humAt?: number;
  /** Seconds until the last of the sound has gone. */
  end: number;
};

/** The pawl's clicks: the rate rises from CORD.ratchet[0] to [1] over the zip, so the clatter speeds up as the cord comes out. */
export function ratchetTimes(length = CORD.length, [from, to]:readonly [number,number] = CORD.ratchet): number[] {
  const out: number[] = [];
  // Phase is the integral of the rate; a click each time it crosses a whole number.
  const phase = (t: number) => from * t + (to - from) * t * t / (2 * length);
  for (let k = 1; phase(length) >= k; k++) {
    // Solve phase(t) = k for t (a quadratic).
    const a = (to - from) / (2 * length), t = a < 1e-9 ? k / from : (-from + Math.sqrt(from * from + 4 * a * k)) / (2 * a);
    out.push(t);
  }
  return out;
}

/**
 * One pull. `pull` is the number of tugs so far since the engine last started, from 1: a later pull of a stubborn engine turns over
 * a little longer before it gives up. `random` is injectable (tests).
 *
 * Failed: 4 to 6 chuffs, the gaps growing by about a third each (.26 s, .35, .47 ...), the strength and the pitch falling, so the
 * engine seems to run out of turn and stop. Caught: 8 chuffs whose gaps shrink by a fifth each from .26 s down to the running engine's
 * own firing period (80 ms at 12.5 Hz), the strength rising, the brr over the last four and the hum let in under the last three.
 */
export function pullPlan(caught: boolean, pull = 1, random: () => number = Math.random): PullPlan {
  const zip = CORD.length * (.92 + random() * .16), ticks = ratchetTimes(zip), start = zip + .04;
  const jitter = () => 1 + (random() - .5) * .1;
  const chuffs: PullChuff[] = [];
  if (!caught) {
    const count = 4 + Math.min(2, Math.max(0, Math.floor(pull) - 1));
    let at = start, gap = .26;
    for (let i = 0; i < count; i++) {
      const f = i / (count - 1);
      chuffs.push({ at, gain: (1 - .62 * f) * (.92 + random() * .1), pitch: 1 - .3 * f });
      at += gap * jitter(); gap *= 1.36;
    }
    return { caught, zip, ticks, chuffs, end: chuffs[chuffs.length - 1].at + .55 };
  }
  const period = 1 / firingHz('generator'), count = 8, ratio = Math.pow(period / .26, 1 / (count - 2));
  let at = start, gap = .26;
  for (let i = 0; i < count; i++) {
    chuffs.push({ at, gain: Math.min(1, .55 + .06 * i) * (.94 + random() * .08), pitch: .92 + .02 * i });
    at += gap; gap = Math.max(period, gap * ratio);
  }
  const last = chuffs[count - 1].at, from = chuffs[count - 4].at;
  // The gaps come to exactly the running period: nudge the last gap so the plan ends on it (the ratio's float error).
  chuffs[count - 1].at = chuffs[count - 2].at + period;
  return { caught, zip, ticks, chuffs, brr: { from, to: last + .6, fromHz: 7, toHz: firingHz('generator'), level: .34 }, humAt: chuffs[count - 3].at, end: last + .7 };
}

/** The launch has a much smaller starter and a twin turning into wet exhaust. The
 * missed compression strokes die before the cord can rewind for the next pull. */
export function outboardPull(caught: boolean, pull = 1, random: () => number = Math.random): PullPlan {
  const zip = .203 + random() * .028, ticks = ratchetTimes(zip, [21, 67]);
  const period = 1 / firingHz('outboard');
  const count = caught ? 9 : pull > 1 ? 4 : 3;
  const chuffs: PullChuff[] = [];
  let at = zip + .015;
  for (let i=0; i<count; i++) {
    const f = i / (count-1);
    chuffs.push({at, gain: (caught ? .42 + .37*f : .71 - .43*f) * (.93 + .14*random()),
      pitch: (caught ? 1.21 + .32*f : 1.32 - .41*f) * (.95+.1*random()) });
    at += caught ? Math.max(period, .112 * Math.pow(.72,i)) : (.108 + .041*i) * (.9 + .2*random());
  }
  const last = chuffs.at(-1)!.at;
  return { caught, outboard:true, zip, ticks, chuffs, humAt: caught ? last - .04 : undefined, end:last+.32 };
}

/** The gaps between a plan's chuffs, in seconds. */
export const chuffGaps = (plan: PullPlan): number[] => plan.chuffs.slice(1).map((c, i) => c.at - plan.chuffs[i].at);

type Kit = { context: BaseAudioContext; out: AudioNode; noise: AudioBuffer; when: number };
/** Play a plan into `out` (a panner, in the game) from `when`; the voice's sources and nodes are to be let go when the last ends. */
export function buildPull(context: BaseAudioContext, plan: PullPlan, out: AudioNode, noise: AudioBuffer, when: number): Voice {
  const k: Kit = { context, out, noise, when }, c = context, sources: AudioScheduledSourceNode[] = [], nodes: AudioNode[] = [];
  let end = when;
  const stops = new Map<AudioScheduledSourceNode, number>();
  const run = (source: AudioScheduledSourceNode, at: number, stop: number) => { source.start(at); source.stop(stop); sources.push(source); stops.set(source, stop); end = Math.max(end, stop); };
  const env = (from: AudioNode, level: number, attack: number, length: number, at: number) => {
    const g = c.createGain();
    g.gain.setValueAtTime(.00001, at); g.gain.exponentialRampToValueAtTime(Math.max(.0001, level), at + attack); g.gain.exponentialRampToValueAtTime(.00001, at + attack + length);
    from.connect(g).connect(k.out); nodes.push(g); return at + attack + length + .02;
  };
  const band = (type: BiquadFilterType, frequency: number, q: number, level: number, attack: number, length: number, at: number, offset = 0) => {
    const s = c.createBufferSource(), f = c.createBiquadFilter();
    s.buffer = noise; f.type = type; f.frequency.value = frequency; f.Q.value = q; s.connect(f); nodes.push(f);
    s.start(at, offset % 1.5); const stop = env(f, level, attack, length, at); s.stop(stop); sources.push(s); stops.set(s, stop); end = Math.max(end, stop);
  };
  const tone = (type: OscillatorType, from: number, to: number, glide: number, level: number, attack: number, length: number, at: number) => {
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + glide);
    run(o, at, env(o, level, attack, length, at));
  };
  // The cord: noise whose band sweeps up as it is pulled out, and a swish of rope on the housing under it.
  const zip = c.createBufferSource(), zipBand = c.createBiquadFilter(), zipGain = c.createGain();
  zip.buffer = noise; zipBand.type = 'bandpass'; zipBand.Q.value = 1.3;
  zipBand.frequency.setValueAtTime(plan.outboard ? 710 : CORD.from, when); zipBand.frequency.exponentialRampToValueAtTime(plan.outboard ? 3340 : CORD.to, when + plan.zip);
  zipGain.gain.setValueAtTime(.0001, when); zipGain.gain.exponentialRampToValueAtTime(CORD.level, when + plan.zip * .85); zipGain.gain.exponentialRampToValueAtTime(.0001, when + plan.zip + .03);
  zip.connect(zipBand).connect(zipGain).connect(out); nodes.push(zipBand, zipGain); run(zip, when, when + plan.zip + .05);
  for (const t of plan.ticks) band('highpass', 3000 + (t / plan.zip) * 1800, .8, CORD.click, .001, .012, when + t, t * 3);
  // The handle comes up against its stop: a short knock as the engine takes the pull.
  tone('sine', 150, 70, .05, .22, .002, .06, when + plan.zip);
  // The chuffs: each a compression stroke, a low thump with a puff of dull noise and a metal tick, strongest first when it fails.
  for (const ch of plan.chuffs) {
    const at = when + ch.at, g = CHUFF.level * ch.gain;
    const length = plan.outboard ? .074 : CHUFF.thumpLength;
    tone('sine', CHUFF.thump[0] * ch.pitch, CHUFF.thump[1] * ch.pitch, length, g, .004, length + .05, at);
    band('lowpass', CHUFF.puff * (.7 + ch.gain * .5), .7, g * .8, .004, .1, at, ch.at * 5);
    band('bandpass', 1900, 2, g * .1, .002, .03, at + .004, ch.at * 7);
  }
  if (plan.outboard) {
    const spit = when + plan.chuffs.at(-1)!.at;
    band('bandpass', 810, .6, .18, .023, .23, spit, .2);
    band('highpass', 2320, .8, .041, .035, .18, spit+.025, .61);
  }
  // The brr of a diesel that has caught: a deep saw gated at its own firing rate as it comes up to speed, lower than the bicycle's chain.
  if (plan.brr) {
    const b = plan.brr, len = b.to - b.from, at = when + b.from;
    const saw = c.createOscillator(), low = c.createBiquadFilter(), vca = c.createGain(), lfo = c.createOscillator(), depth = c.createGain(), level = c.createGain();
    saw.type = 'sawtooth'; saw.frequency.setValueAtTime(46, at); saw.frequency.linearRampToValueAtTime(58, at + len); low.type = 'lowpass'; low.frequency.value = 340; low.Q.value = .8;
    vca.gain.value = .5; lfo.type = 'square'; lfo.frequency.setValueAtTime(b.fromHz, at); lfo.frequency.linearRampToValueAtTime(b.toHz, at + len * .8); depth.gain.value = .5;
    level.gain.setValueAtTime(.0001, at); level.gain.exponentialRampToValueAtTime(b.level, at + len * .45); level.gain.exponentialRampToValueAtTime(.0001, at + len);
    lfo.connect(depth).connect(vca.gain); saw.connect(low).connect(vca).connect(level).connect(out); nodes.push(low, vca, depth, level);
    run(saw, at, at + len + .05); run(lfo, at, at + len + .05);
  }
  return { sources: sources.slice().sort((a, b) => stops.get(b)! - stops.get(a)!), nodes, end };
}
