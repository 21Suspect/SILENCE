import { foliageBuffer, FOLIAGE_TAKES } from './creature-foliage';
import { creatureTexture, type Texture } from './creature-textures';

/** Short impacts in the field. Each surface rings in several damped modes after a
 * rough strike. One buffer per surface and audio context, varied at playback. */
type Profile = {
  // Milliseconds of surface contact, then frequency, decay in milliseconds and level.
  contact: number;
  modes: readonly (readonly [number, number, number])[];
  rebounds: readonly (readonly [number, number])[];
};

const materials = {
  latch: { contact: 3, modes: [[345,12,.44],[911,9,.36],[1864,10,.42],[3361,7,.5],[4970,6,.35]], rebounds:[[9,.29],[27,.47]] },
  timber: { contact: 8, modes: [[124,27,.88],[217,22,.62],[443,16,.55],[1039,11,.39],[1840,8,.29]], rebounds:[[11,.48],[26,.18]] },
  case: { contact: 5, modes: [[185,21,.88],[362,15,.56],[738,10,.51],[1217,14,.25],[2407,9,.32]], rebounds:[[16,.33],[25,.24]] },
  stone: { contact: 3, modes: [[397,7,.36],[821,8,.44],[1627,6,.72],[2712,5,.47],[4620,4,.65]], rebounds:[[8,.34]] },
  jaw: { contact: 4, modes: [[167,13,.68],[394,10,.74],[1353,7,.45],[2409,6,.48],[3703,4,.43]], rebounds:[[14,.48],[21,.25]] },
  frame: { contact: 3, modes: [[209,18,.59],[467,13,.43],[1281,9,.39],[2168,11,.31],[3923,7,.46]], rebounds:[[13,.44],[36,.36],[57,.21]] },
  // The hull plate has a rubber backing. The lamps travel in a carton, so
  // only brief chinks come through the folded board.
  plate: { contact: 6, modes: [[161,23,.84],[278,19,.68],[813,16,.48],[1531,10,.37],[3116,5,.24]], rebounds:[[8,.27],[39,.22]] },
  carton: { contact: 8, modes: [[294,10,.53],[682,8,.35],[1631,7,.32],[2862,13,.3],[4357,8,.25]], rebounds:[[18,.43],[42,.36]] },
} as const satisfies Record<string,Profile>;

export type Impact = keyof typeof materials;
const buffers = new WeakMap<BaseAudioContext,Partial<Record<Impact,AudioBuffer>>>();

export function impactBuffer(c: BaseAudioContext, kind: Impact) {
  let bank = buffers.get(c);
  if (!bank) { bank = {}; buffers.set(c,bank); }
  const warm = bank[kind];
  if (warm) return warm;
  const {contact,modes,rebounds} = materials[kind], rate = Math.min(24000,c.sampleRate);
  const samples = (ms: number) => Math.round(ms * rate / 1000);
  const tail = Math.max(...modes.map(m=>m[1])) * 6;
  const length = samples(rebounds[rebounds.length-1][0] + contact + tail);
  const buffer = c.createBuffer(1,length,rate), body = buffer.getChannelData(0);
  const impulse = new Float32Array(samples(rebounds[rebounds.length-1][0]+contact)+2);
  // A hard edge and the short scrape as contact breaks. Always strike the same object,
  // independent of gameplay randomness or which actions were taken before it.
  let seed = 97557;
  for (const [ms,level] of [[0,1],...rebounds]) {
    const start = samples(ms), n = samples(contact);
    impulse[start] += level;
    for (let i=0; i<n; i++) {
      seed = Math.imul(1664525,seed)+1013904223 | 0;
      impulse[start+i] += level*.43*(seed/2147483648)*(1-i/n);
    }
  }
  // The direct broadband collision arrives before its resonances. Keep some of
  // the roughness or a latch, a pebble and a ladder rung all ring like tiny bells.
  for (let i=0; i<impulse.length; i++) body[i]=impulse[i]*(kind==='timber'?.56:1.75);
  for (const [hz,decay,gain] of modes) {
    if (hz >= rate*.47) continue;
    const omega = Math.PI*2*hz/rate, damping = Math.exp(-1/samples(decay));
    const a = 2*damping*Math.cos(omega), b = damping*damping, scale = Math.sin(omega)*gain;
    let last = 0, prior = 0;
    for (let i=0; i<length; i++) {
      const y = a*last - b*prior + (i<impulse.length ? impulse[i]*scale : 0);
      body[i] += y;
      prior = last; last = y;
    }
  }
  let peak = .001;
  for (let i=0; i<length; i++) peak = Math.max(peak,Math.abs(body[i]));
  for (let i=0; i<length; i++) body[i] *= .83/peak * Math.min(1,(length-i-1)/samples(3));
  bank[kind] = buffer;
  return buffer;
}

/** Prime one short surface response at a time between frames. A contact can always
 * make its own response first if the idle callback has not run yet. */
export function prepareImpacts(c: AudioContext) {
  if (typeof requestIdleCallback !== 'function') return;
  const todo = Object.keys(materials) as Impact[];
  const sounds:Texture[] = ['rasp','crush','pour'];
  let next = 0, leaves = 0;
  function prepare() {
    if (c.state === 'closed') return;
    if (todo.length) impactBuffer(c,todo.shift()!);
    else if (next < 9) { creatureTexture(c,sounds[next%3],Math.floor(next/3)); next++; }
    else foliageBuffer(c,leaves++);
    if (leaves < FOLIAGE_TAKES) job = requestIdleCallback(prepare);
  }
  let job = requestIdleCallback(prepare);
  return () => cancelIdleCallback(job);
}
