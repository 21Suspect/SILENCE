/**
 * The run's machines share the forest mix in play. A standalone preview may use its own context.
 * the running generators (the relay's and the landing pad's), a steady low hum that sounds for as long as the thing runs, and the
 * helicopter, a rotor's slapping thump with a tail rotor's buzz and a turbine's whine. Each is one looping buffer rendered at start
 * from a few sines and filtered noise, then placed in space with a panner, so it needs no sound file and always matches the
 * visual: the thump is ten a second because the main rotor is drawn at five turns a second with two blades.
 *
 * Nothing here is heard by the Listener: its noise is the objective events' (sustained 'generator', 'pad-generator', 'helicopter'),
 * made by the reducer. This is only what the player hears.
 */
export type Point3 = { x: number; y: number; z: number };

/** Main rotor turns per second (the drawn speed, helicopter.ts) and blades, so the audible thump keeps time with what is seen. */
export const MAIN_ROTOR_HZ = 5, MAIN_BLADES = 2, TAIL_ROTOR_HZ = 14;

function render(context: BaseAudioContext, seconds: number, fill: (t: number, i: number, n: number) => number) {
  const n = Math.floor(context.sampleRate * seconds), buffer = context.createBuffer(1, n, context.sampleRate), data = buffer.getChannelData(0);
  for (let i = 0; i < n; i++) data[i] = fill(i / context.sampleRate, i, n);
  return buffer;
}
/** A fixed pseudo-random stream, so a rendered buffer is the same each time and its loop point needs no luck. */
function noise(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1; }; }

/** A generator: 50 Hz and its harmonics, a 24 Hz beat in the level, and a little filtered grit. Two seconds, a whole number of every cycle. */
export function generatorBuffer(context: BaseAudioContext) {
  const rand = noise(7); let low = 0;
  return render(context, 2, t => {
    low += (rand() - low) * .06;
    const beat = .78 + .22 * Math.sin(2 * Math.PI * 24 * t);
    const tone = Math.sin(2 * Math.PI * 50 * t) * .55 + Math.sin(2 * Math.PI * 100 * t + 1) * .34 + Math.sin(2 * Math.PI * 150 * t + 2) * .2 + Math.sin(2 * Math.PI * 200 * t + .5) * .1;
    return (tone * beat + low * .5) * .5;
  });
}
/** A blade passing the mast, the following vortex and the air moving continuously
 * between impacts. The two blades have slightly different weights. */
export function helicopterBuffer(context: BaseAudioContext) {
  const rand = noise(23), hz = MAIN_ROTOR_HZ * MAIN_BLADES, tau = Math.PI * 2;
  const pole = (f: number) => 1 - Math.exp(-tau * f / context.sampleRate);
  const a = pole(184), b = pole(960), c = pole(3100);
  const weights = Array.from({length:hz},(_,i)=>(i%2?.87:1)*(.98+rand()*.064));
  let low = 0, wash = 0, high = 0;
  return render(context, 1, (t,i,n) => {
    const blade = Math.floor(t * hz), since = t - blade / hz;
    const w=rand();
    low += (w-low)*a; wash += (w-wash)*b; high += (w-high)*c;
    const thump = Math.sin(tau * (65 - 310 * since) * since) * Math.exp(-since * 34);
    const vortex = Math.sin(tau * 89 * since) * Math.exp(-since * 51);
    const slap = Math.exp(-since * 45) * Math.min(1,since * 850);
    const rotor = weights[blade] * (.66*thump + .175*vortex + (low*1.68 + wash*.62 + high*.12)*slap);
    const tail = Math.sin(tau * TAIL_ROTOR_HZ * 4 * t);
    const air = (low*1.35 + wash*.19 + high*.059) * (.79 + .18*tail);
    const whine = (Math.sin(tau*1114*t + .43*tail) + .58*Math.sin(tau*1641*t - .28*tail)) * .012;
    return Math.tanh(rotor + air + whine) * Math.min(1, i / (n*.0006), (n-1-i) / (n*.002));
  });
}

/** Shift the rotor by the closing speed. Discard implausible range changes when a
 * player wakes at the cabin or a developer moves the camera to a new location. */
export function createRotorTracking() {
  let previous: number | undefined, radial = 0;
  return (distance: number, dt: number, rpm: number) => {
    const speed = previous === undefined || dt <= 0 ? 0 : (distance - previous) / dt;
    previous = distance;
    if (Math.abs(speed) > 85 || dt > .3) radial = 0;
    else radial += (speed - radial) * (1 - Math.exp(-dt / .13));
    return Math.max(.18, Math.min(1,rpm)) * 343 / (343 + radial);
  };
}

type Voice = { source: AudioBufferSourceNode; gain: GainNode; panner: PannerNode; filter: BiquadFilterNode; level: number; target: number };

export function createRunAudio() {
  let shared = false;
  let context: AudioContext | undefined, master: GainNode | undefined, generator: AudioBuffer | undefined, heli: AudioBuffer | undefined, failed = false, disposed = false;
  const hums = new Map<string, Voice & { at: Point3 }>();
  let rotor: (Voice & { at: Point3 }) | undefined;
  let follow = createRotorTracking(), rotorSpeed = 1;
  const stop = (v: Voice) => {
    try { v.source.stop(); } catch { /* already stopped */ }
    v.source.disconnect(); v.gain.disconnect(); v.panner.disconnect(); v.filter.disconnect();
  };
  // Told of every machine starting, moving and stopping (the engine: the creature hears them as running sources). For a generator it
  // may answer true, meaning the game's own engine voice (audio.ts engine(), the sound on the soundboard) plays it and this one stays quiet.
  let machine: ((id: string, at: Point3 | undefined, kind: 'generator' | 'helicopter') => boolean | void) | undefined;

  const ensure = () => {
    if (context || failed || disposed) return context;
    try {
      context = new AudioContext({ latencyHint: 'interactive' });
      master = context.createGain(); master.gain.value = .9; master.connect(context.destination);
    } catch (error) { failed = true; console.warn('SILENCE: the run\'s machines will be silent (no audio context).', error); }
    return context;
  };
  const voice = (buffer: AudioBuffer, panner: { ref: number; rolloff: number; max: number }): Voice | undefined => {
    if (!context || !master) return undefined;
    const source = context.createBufferSource(), gain = context.createGain(), p = context.createPanner(), filter = context.createBiquadFilter();
    source.buffer = buffer; source.loop = true; gain.gain.value = 0; filter.type = 'lowpass'; filter.frequency.value = 6000;
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = panner.ref; p.rolloffFactor = panner.rolloff; p.maxDistance = panner.max;
    source.connect(filter).connect(gain).connect(p).connect(master); source.start();
    return { source, gain, panner: p, filter, level: 0, target: 0 };
  };
  const place = (v: Voice, at: Point3) => { v.panner.positionX.value = at.x; v.panner.positionY.value = at.y; v.panner.positionZ.value = at.z; };

  return {
    /** A single listener, compressor, volume control and suspension policy for the whole island. */
    attach(main: AudioContext, bus: AudioNode) {
      if (context || disposed) return;
      shared = true; context = main;
      master = main.createGain(); master.gain.value = .9; master.connect(bus);
    },
    /** A running generator, by id, at a place; `undefined` stops it. */
    setHum(id: string, at: Point3 | undefined, level = .5) {
      const had = hums.get(id);
      if (machine?.(id, at, 'generator') === true) { if (had) had.target = 0; return; }
      if (!at) { if (had) had.target = 0; return; }
      if (!had && !ensure()) return;
      generator ??= generatorBuffer(context!);
      let v = had;
      if (!v) { const made = generator && voice(generator, { ref: 6, rolloff: 1.4, max: 400 }); if (!made) return; v = { ...made, at }; hums.set(id, v); }
      v.at = at; v.target = level; place(v, at);
    },
    /** The helicopter's rotors: where it is, and how fast they turn (0 stopped .. 1 flying). `undefined` silences it. */
    setHelicopter(at: Point3 | undefined, rpm = 1, level = 1) {
      machine?.('helicopter', at && rpm > .05 ? at : undefined, 'helicopter');
      if (!at) { if (rotor) rotor.target = 0; return; }
      if (!rotor && !ensure()) return;
      heli ??= helicopterBuffer(context!);
      if (!rotor) { const made = heli && voice(heli, { ref: 55, rolloff: .84, max: 4000 }); if (!made) return; rotor = { ...made, at }; follow = createRotorTracking(); }
      rotor.at = at; rotor.target = .76 * level * Math.min(1, rpm * 1.2); place(rotor, at);
      rotorSpeed = rpm;
    },
    /** Once a frame: the listener (the camera), the fades, and the context's sleep while the game is not being played. */
    update(dt: number, listener: { position: Point3; forward: Point3 }, active: boolean) {
      if (!context) return;
      if (!active) { if (!shared && context.state === 'running') void context.suspend(); return; }
      if (!shared && context.state === 'suspended') void context.resume();
      const l = context.listener, f = listener.forward;
      if (!shared && l.positionX) { l.positionX.value = listener.position.x; l.positionY.value = listener.position.y; l.positionZ.value = listener.position.z; l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z; l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0; }
      const k = 1 - Math.exp(-dt * 2.2);
      const step = (v: Voice & { at: Point3 }, far: number) => {
        v.level += (v.target - v.level) * k; v.gain.gain.value = v.level;
        const d = Math.hypot(v.at.x - listener.position.x, v.at.y - listener.position.y, v.at.z - listener.position.z);
        v.filter.frequency.value = 650 + 8800 / (1 + d / far);
        return d;
      };
      for (const [id,v] of hums) {
        step(v, 60);
        if (v.target === 0 && v.level < .001) { stop(v); hums.delete(id); }
      }
      if (rotor) {
        const range = step(rotor, 122);
        rotor.source.playbackRate.value = follow(range,dt,rotorSpeed);
        if (rotor.target === 0 && rotor.level < .001) { stop(rotor); rotor = undefined; }
      }
    },
    resume() { if (!shared && context && context.state === 'suspended') void context.resume(); },
    /** The mix the machines play into (undefined until attached or first used), for the places' bell and siren. */
    get output() { return context && master ? { context, bus: master as AudioNode } : undefined; },
    /** Who to tell about machines (see `machine` above); one listener. */
    onMachine(listener: typeof machine) { machine = listener; },
    get started() { return !!context; },
    dispose() {
      disposed = true;
      for (const v of [...hums.values(), ...(rotor ? [rotor] : [])]) stop(v);
      hums.clear(); rotor = undefined;
      master?.disconnect();
      if (!shared) void context?.close();
      context = undefined;
    },
  };
}
export type RunAudio = ReturnType<typeof createRunAudio>;
