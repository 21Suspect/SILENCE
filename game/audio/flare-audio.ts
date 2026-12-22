import { FLARE, flareStrength } from '../sim/player/flare';

/**
 * A road flare's own sounds, made rather than sampled: the cap scraped across the head twice, the head catching with a
 * thump and a rush, a steady spitting hiss for as long as it burns, sputtering as it gutters, and a last breath going out.
 * Each burning flare is one looping voice at its place in the world, into the game's master bus like the footsteps.
 */
type Point = { x: number; y: number; z: number };
type Voice = { source: AudioBufferSourceNode; gain: GainNode; pan: PannerNode; nodes: AudioNode[]; age: number; seen: number; sputter: number };

/** The hiss at full burn, in the mix's units: clear beside it, a whisper across a clearing. */
const HISS = .2;

export function createFlareAudio() {
  let context: AudioContext | undefined, out: AudioNode | undefined, noise: AudioBuffer | undefined, hiss: AudioBuffer | undefined;
  const voices = new Map<string, Voice>(), shots = new Set<{ source: AudioScheduledSourceNode; nodes: AudioNode[] }>();
  let pass = 0;

  /** Four seconds of burning: bright gas noise, its roughness, and the grains of slag spitting off. */
  function makeBuffers(c: AudioContext) {
    let seed = 26417;
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const white = noise.getChannelData(0);
    for (let i = 0; i < white.length; i++) white[i] = random() * 2 - 1;
    hiss = c.createBuffer(1, c.sampleRate * 4, c.sampleRate);
    const data = hiss.getChannelData(0);
    let rough = .7, pop = 0, fall = 0;
    for (let i = 0; i < data.length; i++) {
      if (i % 480 === 0) rough = .55 + random() * .45;
      if (random() < 9 / c.sampleRate) { pop = .6 + random() * 1.4; fall = Math.exp(-1 / (c.sampleRate * (.001 + random() * .004))); }
      data[i] = (random() * 2 - 1) * (.34 * rough + pop); pop *= fall;
    }
  }
  function spatial(c: AudioContext, at: Point) {
    const pan = c.createPanner();
    pan.panningModel = 'HRTF'; pan.distanceModel = 'inverse'; pan.refDistance = 2.5; pan.maxDistance = 90; pan.rolloffFactor = 1;
    pan.positionX.value = at.x; pan.positionY.value = at.y; pan.positionZ.value = at.z;
    pan.connect(out!);
    return pan;
  }
  /** One filtered, enveloped burst of noise through a panner, let go when it ends. */
  function burst(at: Point, delay: number, seconds: number, level: number, type: BiquadFilterType, from: number, to: number, attack = .008) {
    const c = context!, t = c.currentTime + delay, source = c.createBufferSource(), filter = c.createBiquadFilter(), gain = c.createGain(), pan = spatial(c, at);
    source.buffer = noise!; source.loop = true;
    filter.type = type; filter.Q.value = type === 'bandpass' ? 1.4 : .6;
    filter.frequency.setValueAtTime(from, t); filter.frequency.exponentialRampToValueAtTime(to, t + seconds);
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(level, t + attack); gain.gain.exponentialRampToValueAtTime(level * .02, t + seconds);
    source.connect(filter).connect(gain).connect(pan);
    const shot = { source, nodes: [filter, gain, pan] };
    shots.add(shot);
    source.onended = () => { shots.delete(shot); source.disconnect(); for (const n of shot.nodes) n.disconnect(); };
    source.start(t, Math.random() * .5); source.stop(t + seconds + .03);
  }
  function strike(at: Point) {
    // Two scrapes of the cap across the head, then it catches.
    burst(at, 0, .07, .26, 'bandpass', 2600, 4600);
    burst(at, .1, .11, .38, 'bandpass', 2300, 5200);
    burst(at, .2, .55, .5, 'lowpass', 500, 9000, .06);
    burst(at, .2, .22, .36, 'lowpass', 220, 90, .01);
    burst(at, .24, .9, .2, 'highpass', 3400, 1800, .03);
  }
  function release(v: Voice, fade: number) {
    const now = context!.currentTime;
    v.gain.gain.cancelScheduledValues(now); v.gain.gain.setTargetAtTime(0, now, fade / 3);
    v.source.stop(now + fade);
  }
  function drop() {
    for (const v of voices.values()) { v.source.onended = null; try { v.source.stop(); } catch { /* stopped */ } v.source.disconnect(); for (const n of v.nodes) n.disconnect(); }
    for (const s of shots) { s.source.onended = null; try { s.source.stop(); } catch { /* stopped */ } s.source.disconnect(); for (const n of s.nodes) n.disconnect(); }
    voices.clear(); shots.clear();
  }

  return {
    attach(c: AudioContext, to: AudioNode) {
      if (context === c && out === to) return;
      if (context) drop();
      context = c; out = to; noise = hiss = undefined;
    },
    /** Call for every burning flare each frame, then `settle()`. */
    burn(id: string, at: Point, age: number) {
      const c = context;
      if (!c || !out || c.state !== 'running') return;
      if (!noise) makeBuffers(c);
      let v = voices.get(id);
      if (!v) {
        const source = c.createBufferSource(), high = c.createBiquadFilter(), bright = c.createBiquadFilter(), gain = c.createGain(), pan = spatial(c, at);
        source.buffer = hiss!; source.loop = true;
        source.playbackRate.value = .93 + Math.random() * .14;
        high.type = 'highpass'; high.frequency.value = 650;
        bright.type = 'peaking'; bright.frequency.value = 3100; bright.Q.value = .8; bright.gain.value = 7;
        gain.gain.value = 0;
        source.connect(high).connect(bright).connect(gain).connect(pan);
        const voice: Voice = { source, gain, pan, nodes: [high, bright, gain, pan], age, seen: pass, sputter: 0 };
        source.onended = () => { source.disconnect(); for (const n of voice.nodes) n.disconnect(); };
        source.start(c.currentTime, Math.random() * 3.5);
        voices.set(id, v = voice);
        // Only a strike seen happening is heard (word of it can be late): one long burning when we join just hisses.
        if (age < 1.2) strike(at);
      }
      v.seen = pass; v.age = age;
      v.pan.positionX.value = at.x; v.pan.positionY.value = at.y; v.pan.positionZ.value = at.z;
      const guttering = age > FLARE.burn - FLARE.gutter;
      // Guttering, it coughs: whole gaps and flare-ups a dozen times a second.
      if (guttering && c.currentTime >= v.sputter) v.sputter = c.currentTime + .05 + Math.random() * .1;
      else if (guttering) return;
      const cough = guttering ? (Math.random() < .3 ? .12 : .55 + Math.random() * .7) : .92 + Math.random() * .16;
      v.gain.gain.setTargetAtTime(HISS * flareStrength(age) * cough * Math.min(1, Math.max(0, age - .25) * 2.5), c.currentTime, .025);
    },
    /** Let go of any flare that was not heard this frame. One that burned right down sighs out. */
    settle() {
      if (context && context.state === 'running') for (const [id, v] of voices) {
        if (v.seen === pass) continue;
        voices.delete(id);
        if (v.age > FLARE.burn - 1) {
          const at = { x: v.pan.positionX.value, y: v.pan.positionY.value, z: v.pan.positionZ.value };
          burst(at, 0, 1.1, .22, 'lowpass', 3600, 240, .02);
          burst(at, .35, .05, .2, 'bandpass', 1900, 1500);
          burst(at, .72, .04, .12, 'bandpass', 2700, 2100);
        }
        release(v, .35);
      }
      pass++;
    },
    dispose() {
      if (context) drop();
      context = undefined; out = undefined; noise = hiss = undefined;
    },
  };
}
export type FlareAudio = ReturnType<typeof createFlareAudio>;
