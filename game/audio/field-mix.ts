/** Camera microphone perspective. Preserve the dry signal and its direction. Inside a
 * building a pair of diffuse early reflections brings footsteps and metalwork into the room. */
export type MixFrame = {
  indoors?: boolean; pressure?: number; blackout?: number; tunnel?: number; shore?: number;
  darkness: number; hush?: number; alpine?: number; held?: boolean; warning?: boolean; impact?: boolean;
};

const clamp = (x: number) => Math.max(0, Math.min(1, x));
export function fieldLevels(f: MixFrame) {
  const close = clamp(f.pressure ?? 0), dark = clamp(f.blackout ?? 0);
  const tunnel = clamp(f.tunnel??0), shore = clamp(f.shore??0);
  const attention = f.warning ? 1 : Math.max(close, f.held ? .56 : 0);
  // At 25–30 m the encounter supplies a hush of .36–.54. Both the dawn
  // chorus and the wind recording carry whistles over the animal's clicks.
  const birds = (1-clamp(f.hush??0))**3;
  const air = f.impact ? 690 : f.indoors ? 1760 : f.held ? 5300 : 17500 - 5500 * attention;
  return {
    // All sound falls away with the picture. The card is quiet for real.
    master: .68 * (1 - dark) ** 1.4,
    // Apply the room's muffling only to the environment. The creature and a friend's
    // footsteps keep the high frequencies that give away their direction.
    outside: (f.indoors ? .37 : .66) * (1 - attention * .45) * (f.impact ? .32 : 1) * (1-.87*tunnel),
    machinery: f.impact ? .16 : f.warning ? .43 : 1 - close*.23,
    airHz: air/(1+tunnel*(air/438-1)),
    // The wind recording has birds above the trees. Leave only the low wash at night.
    windHz: 12000 * (1 - clamp(f.darkness * 1.5)) ** 2 * (1-.89*shore) * birds**2 + 890,
    birdsDb: -5.7 - 14*shore - 8*tunnel - 13*(1-birds),
    insectsDb: -4.5*clamp(f.alpine??0),
    reflections: Math.max(f.indoors ? .155 : .024,.241*tunnel),
  };
}

/** Four coincident impacts can get through the compressor's attack. Reserve the
 * last 2.5 dB for those transients. The curve includes the inverse of the 0.5
 * input pad so ordinary signals pass unchanged, and the volume slider stays last. */
export function peakCurve() {
  const table = new Float32Array(2049);
  for (let i=0; i<table.length; i++) {
    const x = 4*i/(table.length-1)-2, magnitude = Math.abs(x);
    table[i] = magnitude <= .75 ? x : Math.sign(x)*(.75+.15*Math.tanh((magnitude-.75)/.15));
  }
  return table;
}

/** An attack from the camera mic has a sharp edge and a longer body. An exponential
 * attack from near zero reduced a 90 ms inhale to a puff of about 10 ms. */
export function contactEnvelope(gain: AudioParam, at: number, attack: number, duration: number, peak: number) {
  const top = Math.max(.0001,peak);
  gain.setValueAtTime(0,at);
  gain.linearRampToValueAtTime(top,at+attack);
  gain.exponentialRampToValueAtTime(top*.012,at+duration*.9);
  gain.linearRampToValueAtTime(0,at+duration);
}

export function createFieldMix(c: BaseAudioContext, master: GainNode, compressor: AudioNode, ambience: GainNode) {
  const environment = c.createGain(), air = c.createBiquadFilter(), wind = c.createBiquadFilter(), birds = c.createBiquadFilter();
  environment.gain.value = 0;
  air.type = wind.type = 'lowpass'; air.Q.value = wind.Q.value = -.5;
  air.frequency.value = 17500; wind.frequency.value = 10800;
  wind.connect(air).connect(environment).connect(ambience);
  // The dawn chorus sits 10–14 dB above the midrange on the first field recording.
  // Tame the piercing band while preserving the insects and co-op movement cues.
  birds.type = 'highshelf'; birds.frequency.value = 2300; birds.gain.value = -5.7;
  birds.connect(air);
  // One persistent 4.6 kHz call carries up the bare slope. Pull that band
  // back without muffling a hiss, the mountain wind or the den's echo.
  const insects=c.createBiquadFilter();
  insects.type='peaking'; insects.frequency.value=4600; insects.Q.value=1.5;
  insects.connect(air);
  const machinery = c.createGain();
  machinery.connect(ambience);

  const wet = c.createGain(), damp = c.createBiquadFilter();
  damp.type = 'lowpass'; damp.frequency.value = 3750; damp.Q.value = -1;
  wet.gain.value = 0;
  master.connect(wet).connect(damp);
  for (const [seconds, pan, gain] of [[.017,-.73,.95],[.039,.66,.63]] as const) {
    const delay = c.createDelay(.05), level = c.createGain(), stereo = c.createStereoPanner();
    delay.delayTime.value = seconds; level.gain.value = gain; stereo.pan.value = pan;
    damp.connect(delay).connect(stereo).connect(level).connect(compressor);
  }

  let updateAt = -1, dark = -1;
  return {
    outside: air, wind, birds, insects, machinery,
    update(now: number, f: MixFrame) {
      // A hard visual cut needs an immediate response. Other changes can glide between samples.
      const next = clamp(f.blackout ?? 0);
      if (next !== dark) {
        dark = next;
        master.gain.setTargetAtTime(fieldLevels(f).master, now, dark === 1 ? .006 : .08);
      }
      if (now < updateAt) return;
      updateAt = now + .04;
      const levels = fieldLevels(f), fall = f.warning ? .036 : .18;
      air.frequency.setTargetAtTime(levels.airHz, now, .17);
      wind.frequency.setTargetAtTime(levels.windHz, now, .9);
      birds.gain.setTargetAtTime(levels.birdsDb, now, .22);
      insects.gain.setTargetAtTime(levels.insectsDb, now, .42);
      environment.gain.setTargetAtTime(levels.outside, now, fall);
      machinery.gain.setTargetAtTime(levels.machinery, now, f.warning ? .024 : .27);
      wet.gain.setTargetAtTime(levels.reflections, now, .16);
    },
  };
}
