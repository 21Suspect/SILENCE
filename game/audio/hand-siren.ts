/**
 * The water tower's hand-wound siren, synthesised: a slotted rotor chops the air it throws, so its pitch is its speed. It winds up
 * over a few seconds, holds a slightly wavering two-note wail (two rows of ports, a minor third apart) over a rush of air, and
 * runs down when the spring is spent. The crank's ratchet is here too, for whoever is winding it and anyone near.
 *
 * The Listener does not hear this file: it hears the running source at the tower (game/render/props/jobs-runtime.ts).
 */
type Point = { x: number; y: number; z: number };
export type Output = { context: BaseAudioContext; bus: AudioNode };

/** Seconds to reach full speed, the wail's length (place-jobs JOBS.siren.wail) and the run-down's time constant. */
export const SIREN = { spinUp: 4.5, hold: 25, runDown: 2.1 } as const;
const PITCH = 620, IDLE_PITCH = 34, LEVEL = .2, SOUND = 343;

/** The rotor's speed, 0 to 1, `seconds` after the spring lets go. */
export function sirenRpm(seconds: number) {
  if (seconds <= 0) return 0;
  if (seconds < SIREN.spinUp) return 1 - (1 - seconds / SIREN.spinUp) ** 2.2;
  if (seconds <= SIREN.hold) return 1 + .012 * Math.sin((seconds - SIREN.spinUp) * 2.3);
  const rpm = Math.exp(-(seconds - SIREN.hold) / SIREN.runDown);
  return rpm < .03 ? 0 : rpm;
}
/** It carries further than anything else on the island but the air still takes its top. */
export function sirenHearing(distance: number) {
  const d = Math.max(0, distance);
  return { gain: 24 / (24 + .6 * Math.max(0, d - 24)), lowpass: 800 + 10000 / (1 + d / 100), delay: d / SOUND };
}

export function createSirenAudio() {
  type Voice = { context: BaseAudioContext; sources: AudioScheduledSourceNode[]; nodes: AudioNode[]; main: OscillatorNode; third: OscillatorNode; sub: OscillatorNode;
    rush: BiquadFilterNode; level: GainNode; air: BiquadFilterNode };
  let voice: Voice | undefined, clock: number | undefined, noise: { context: BaseAudioContext; buffer: AudioBuffer } | undefined;
  const bursts = new Set<() => void>();

  const white = (c: BaseAudioContext) => {
    if (noise?.context !== c) {
      const buffer = c.createBuffer(1, c.sampleRate, c.sampleRate), data = buffer.getChannelData(0);
      let a = 0x51e3;
      for (let i = 0; i < data.length; i++) { a = Math.imul(a, 1664525) + 1013904223 >>> 0; data[i] = a / 2147483648 - 1; }
      noise = { context: c, buffer };
    }
    return noise.buffer;
  };
  function panner(c: BaseAudioContext, at: Point) {
    const pan = c.createPanner();
    pan.panningModel = 'HRTF'; pan.rolloffFactor = 0;
    pan.positionX.value = at.x; pan.positionY.value = at.y; pan.positionZ.value = at.z;
    return pan;
  }
  function detach(v: Voice) { for (const s of v.sources) { s.onended = null; s.disconnect(); } for (const n of v.nodes) n.disconnect(); }
  function stop(now = false) {
    const v = voice;
    voice = undefined; clock = undefined;
    if (!v) return;
    if (now) { for (const s of v.sources) { try { s.stop(); } catch { /* already over */ } } detach(v); return; }
    const t = v.context.currentTime;
    v.level.gain.setTargetAtTime(0, t, .05);
    v.sources[0].onended = () => detach(v);
    for (const s of v.sources) s.stop(t + .35);
  }
  function build(out: Output, at: Point): Voice {
    const c = out.context, sources: AudioScheduledSourceNode[] = [], nodes: AudioNode[] = [];
    const gain = (value: number) => { const g = c.createGain(); g.gain.value = value; nodes.push(g); return g; };
    const filter = (type: BiquadFilterType, frequency: number, q: number) => { const f = c.createBiquadFilter(); f.type = type; f.frequency.value = frequency; f.Q.value = q; nodes.push(f); return f; };
    // The horn's own resonance, then the distance's air, then the direction.
    const horn = filter('peaking', 950, 1.1), air = filter('lowpass', 8000, -.5), level = gain(0), pan = panner(c, at);
    horn.gain.value = 7; nodes.push(pan);
    horn.connect(air).connect(level).connect(pan).connect(out.bus);
    const osc = (type: OscillatorType, weight: number) => {
      const o = c.createOscillator(); o.type = type; o.frequency.value = IDLE_PITCH; sources.push(o); o.connect(gain(weight)).connect(horn); return o;
    };
    const main = osc('sawtooth', .5), third = osc('sawtooth', .3), sub = osc('triangle', .3);
    const rush = filter('bandpass', 400, .8), wind = c.createBufferSource();
    wind.buffer = white(c); wind.loop = true; sources.push(wind);
    wind.connect(rush).connect(gain(.55)).connect(horn);
    for (const s of sources) s.start();
    return { context: c, sources, nodes, main, third, sub, rush, level, air };
  }

  return {
    /**
     * Once a frame. `seconds` since the spring let go (negative while it is still armed), undefined when the run says it is over:
     * the rotor then finishes running down by itself. A wail cut off early (a reset, a new dawn) stops at once.
     */
    update(out: Output | undefined, at: Point, listener: Point, seconds: number | undefined, dt: number) {
      if (seconds !== undefined) {
        // The run's clock steps twice a second; glide with it rather than jump.
        clock = clock === undefined || Math.abs(clock - seconds) > .8 ? seconds : clock + dt + (seconds - clock - dt) * Math.min(1, dt);
      } else if (clock !== undefined) {
        if (clock < SIREN.hold - 1) { stop(); return; }
        clock += dt;
      }
      if (clock === undefined || !out) return;
      const d = Math.hypot(at.x - listener.x, at.y - listener.y, at.z - listener.z), h = sirenHearing(d);
      const heard = clock - h.delay, rpm = sirenRpm(heard);
      if (!rpm) { if (heard > SIREN.hold) stop(); return; }
      voice ??= build(out, at);
      const t = voice.context.currentTime, f = IDLE_PITCH + (PITCH - IDLE_PITCH) * rpm;
      voice.main.frequency.setTargetAtTime(f, t, .08);
      voice.third.frequency.setTargetAtTime(f * 1.2, t, .08);
      voice.sub.frequency.setTargetAtTime(f * .5, t, .08);
      voice.rush.frequency.setTargetAtTime(f * 2.6, t, .1);
      voice.air.frequency.setTargetAtTime(h.lowpass, t, .1);
      voice.level.gain.setTargetAtTime(LEVEL * h.gain * rpm ** 1.6, t, .08);
    },
    /** The pawl clattering over the crank's wheel, `clicks` times in quick succession. */
    ratchet(out: Output | undefined, at: Point, listener: Point, clicks = 1) {
      if (!out || out.context.state === 'closed') return;
      const c = out.context, d = Math.hypot(at.x - listener.x, at.y - listener.y, at.z - listener.z);
      const pan = panner(c, at), mix = c.createGain();
      mix.gain.value = .34 / (1 + d / 7);
      mix.connect(pan).connect(out.bus);
      const live = new Set<AudioBufferSourceNode>(), owned: AudioNode[] = [];
      const end = () => {
        bursts.delete(end);
        for (const s of live) { s.onended = null; try { s.stop(); } catch { /* already over */ } s.disconnect(); }
        for (const n of owned) n.disconnect();
        live.clear(); mix.disconnect(); pan.disconnect();
      };
      bursts.add(end);
      for (let k = 0; k < clicks; k++) {
        const at = c.currentTime + .005 + k * .13;
        // The pawl's tick, and under it the knock it gives the cast case.
        for (const [frequency, q, level, length] of [[2700, 5, 1, .022], [430, 3, .8, .05]]) {
          const source = c.createBufferSource(), band = c.createBiquadFilter(), env = c.createGain();
          source.buffer = white(c); band.type = 'bandpass'; band.frequency.value = frequency * (.95 + Math.random() * .1); band.Q.value = q;
          env.gain.setValueAtTime(0, at); env.gain.linearRampToValueAtTime(level, at + .002); env.gain.exponentialRampToValueAtTime(.001, at + length);
          source.connect(band).connect(env).connect(mix);
          live.add(source); owned.push(band, env);
          source.onended = () => { source.onended = null; source.disconnect(); band.disconnect(); env.disconnect(); live.delete(source); if (!live.size) end(); };
          source.start(at, Math.random() * .8); source.stop(at + length + .01);
        }
      }
    },
    get playing() { return !!voice; },
    stop: () => stop(),
    dispose() { stop(true); for (const end of [...bursts]) end(); noise = undefined; },
  };
}
