import { BEDS, bedName } from './creature-steps';

export type WalkingSurface = 'dirt' | 'road' | 'water' | 'wood' | 'beach' | 'forest';

/** The original wood impacts peak some 80 ms into the file and some gravel takes
 * start with just air. Keep the attack and its context while aligning heel contact.
 * Balance by the body of the hit in a short window, with room for individual peaks. */
export function alignStep(context: BaseAudioContext, sample: AudioBuffer) {
  const rate = sample.sampleRate, window = Math.max(1, Math.round(rate * .004));
  const channels = Array.from({length: sample.numberOfChannels}, (_, c) => sample.getChannelData(c));
  const x = new Float32Array(sample.length), energy: number[] = [];
  let peak = 0, loudest = 0;
  for (let i=0; i<x.length; i+=window) {
    let square = 0;
    for (let j=i; j<Math.min(i+window,x.length); j++) {
      let v = 0;
      for (let k=0; k<channels.length; k++) v += channels[k][j];
      v /= channels.length;
      x[j] = v; peak = Math.max(peak, Math.abs(v)); square += v*v;
    }
    energy.push(square);
    if (i < rate * .25) loudest = Math.max(loudest, square);
  }
  if (peak < .001 || !loudest) return sample;
  const first = energy.findIndex(e => e >= loudest * .04);
  const start = Math.min(Math.floor(.1 * rate), Math.max(0, first - 1) * window);
  const gain = Math.min(.82 / peak, .145 / Math.sqrt(loudest / window), 3.5);
  const aligned = context.createBuffer(1, sample.length - start, rate), data = aligned.getChannelData(0);
  for (let i=0; i<data.length; i++) data[i] = x[start+i] * gain * Math.min(1, i / (.0015 * rate));
  return aligned;
}

const levels: Record<WalkingSurface, number> = {
  wood: 1.04, dirt: 1.06, forest: .85, water: 1, beach: .92, road: 1.12,
};

/** The same gait that determines how far the Listener hears a step should be audible to the player. */
export function walkerStep(surface: WalkingSurface, speed: number, crouching: boolean, lastTake: number, side: number, random = Math.random) {
  const kind = surface === 'wood' ? 'wood' : surface === 'road' ? 'stone' : surface === 'beach' ? 'sand' : 'gravel';
  const sided = kind === 'sand' || kind === 'stone';
  const count = sided ? BEDS[kind] / 2 : BEDS[kind];
  const take = (lastTake + 1 + Math.floor(random() * (count - 1))) % count;
  const offset = sided && side > 0 ? count : 0;
  const effort = Math.min(1, Math.max(0, (speed - 1.6) / 3.9));
  const weight = (crouching ? .34 : .88 + .37 * effort) * (.93 + .14 * random()) * levels[surface];
  return { take, name: bedName(kind, take + offset), alternate: bedName(kind, offset), fallback: bedName(kind, 0),
    rate: (crouching ? .91 : .973 + .062 * effort) + (random() - .5) * .068, weight, level: .31 * weight, effort };
}
