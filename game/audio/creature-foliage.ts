import type { FootSurface } from './creature-steps';

/** A tangle catches several legs together. Leave gaps long enough to hear the
 * animal stop and to distinguish a second pass from the steady forest bed. */
export function foliagePlan(speed: number, surface: FootSurface, forest: boolean, distance: number, random = Math.random) {
  if (speed < .55 || distance >= 58 || !(surface === 'bark' || surface === 'earth' && forest)) return;
  const run = Math.min(1,speed/9), fade = Math.min(1,(58-distance)/15);
  return {
    next: (1.02+random()*1.8)/(run+.65),
    level: (.43+.17*run)*(.69+.4*random())*fade,
    rate: .76+.33*random()+.21*run,
    cutoff: 8800/(1+distance*.04),
  };
}

export const FOLIAGE_TAKES = 4;
const buffers = new WeakMap<BaseAudioContext,AudioBuffer[]>();

/** One sweep through leaves. Many tiny, overlapping flicks gather in clumps.
 * The first is a broad scrape, the last a few dry tips springing back. */
export function foliageBuffer(c: BaseAudioContext, variant: number) {
  let bank=buffers.get(c);
  if (!bank) { bank=[]; buffers.set(c,bank); }
  if (bank[variant]) return bank[variant];
  const sr=Math.min(c.sampleRate,24000), buffer=c.createBuffer(1,Math.round(sr*.81),sr);
  const out=buffer.getChannelData(0);
  let seed=3187+variant*1951;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  for (const [at,spread,count,force] of [[.012,.17,43,.4],[.093,.16,67,1],[.245,.16,36,.67],[.435,.19,30,.49]]) {
    const start=at*(.69+.55*random()), strength=force*(.54+.77*random());
    for (let j=0;j<count;j++) {
      const first=Math.floor(sr*(start+spread*random()**1.5)), size=random();
      const width=Math.round(sr*(.002+.069*size*size)), level=strength*(.16+.96*random()**2);
      let body=0, low=0;
      const brightness=.75-.58*size;
      for(let i=0;i<width && i+first<out.length;i++) {
        const t=i/width;
        body+=brightness*(random()*2-1-body);
        low+=.13*(body-low);
        out[first+i]+=(body-low)*level*Math.min(t*12,1)*(1-t)*(1-t);
      }
    }
  }
  // The stalk bends under the leaves, then splits in a few short fibres.
  const snap=.083+.21*random();
  for(let j=0;j<6;j++){
    const at=Math.round((snap+random()**2*.084)*sr), width=Math.round(sr*(.009+.028*random()));
    const hz=340+random()**2*1700, pressure=.14+.46*random();
    let fibre=0;
    for(let i=0;i<width;i++){
      fibre+=.32*(random()*2-1-fibre);
      out[at+i]+=pressure*(fibre+.48*Math.sin(2*Math.PI*hz*i/sr))*(1-i/width)**3;
    }
  }
  for(let i=0;i<out.length;i++) out[i]=out[i]/(.61+Math.abs(out[i]));
  bank[variant]=buffer;
  return buffer;
}
