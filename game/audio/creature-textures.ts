/** Short, unvoiced noises for the Listener. A catch is a constricted rasp.
 * The bite changes texture as the jaw closes over wet, yielding material. */
export type Texture = 'rasp' | 'crush' | 'pour';
const banks=new WeakMap<BaseAudioContext,Map<string,AudioBuffer>>();
const clamp=(x:number)=>Math.max(0,Math.min(1,x));

/** An uneven flow of air squeezed between two moving plates. The pressure
 * briefly stutters twice on the way out. Neither plate sustains a pitch. */
function rasp(out: Float32Array, sr: number, random: ()=>number) {
  const scale=.9+.21*random(), split=.26+random()*.15;
  let left=0,body=0,head=0,edge=0,grit=0,period=0,phase=0,depth=.7;
  for(let i=0;i<out.length;i++){
    const t=i/out.length;
    if (i>=period) {
      phase=0;
      period=i+Math.floor(sr*(.009+.046*random()**1.5));
      depth=.32+random()*.61;
    }
    const p=(period-i)/(period-i+phase++);
    const scrape=1-depth*clamp((p-.52)*8)*clamp((1-p)*9);
    const drive=(random()*2-1)*(.18+.82*scrape);
    const bend=scale*(1.22-.63*t+.17*Math.sin(12*t));
    const a=2*Math.PI*318*bend/sr,b=2*Math.PI*1042*bend/sr;
    left+=a*(drive-body-.46*left);body+=a*left;
    head+=b*(drive-edge-.78*head);edge+=b*head;
    grit=grit*.52+drive*.48;
    const catchAt=1-.71*Math.exp(-((t-split)**2)/.0017);
    const pressure=clamp(t/.072)*(1-.55*t)*catchAt*clamp((1-t)*2.1);
    const y=body*1.6+edge*.38+grit*.24;
    out[i]=pressure*y/(.5+Math.abs(y));
  }
}

/** Fibres fail in small clusters as the pressure travels through the bite.
 * A short run of wetter, softer catches follows the first compression. */
function crush(out: Float32Array, sr: number, random: ()=>number) {
  let lo=0,body=0;
  for(let i=0;i<out.length;i++) {
    lo=lo*.92+(random()-.5)*.24;
    body=body*.87+lo*.13;
    out[i]=(lo-body*.8)*.26;
  }
  for(const [center,spread,count,force] of [[.019,.008,4,.78],[.052,.013,6,.86],[.122,.017,5,.88],[.164,.018,6,.59]]) {
    const head=center*(.84+random()*.27);
    for(let i=0;i<count;i++) {
      const a=Math.round(sr*Math.abs(head+spread*(random()*2-1)));
      const width=Math.round(sr*(.002+random()**2*.016));
      const level=(.32+.68*random())*force;
      let v=0,low=0;
      for(let j=0;j<width&&a+j<out.length;j++){
        const t=j/width;
        v=v*.51+(random()-.5)*.82;
        low=low*.72+v*.28;
        out[a+j]+=level*(v*.65+low*.84)*clamp(t*10)*(1-t)**1.85;
      }
    }
  }
  for(let i=0;i<out.length;i++){
    const t=i/out.length;
    out[i]=Math.tanh(out[i]*1.57)*clamp(t/.045)*clamp((1-t)*2.2);
  }
}

/** Small air pockets. For the bite use only a short, muted layer beneath
 * the fibres. A pouring can has a longer release and a brighter bubbling edge. */
function liquid(out: Float32Array, sr: number, random: ()=>number, water:boolean) {
  const n=out.length;
  const count=water?138:21;
  for(let k=0;k<count;k++){
    const phase=random()**1.25, at=Math.floor(phase*n*.9);
    const size=.47+random()*.53, strength=size*(.35+random()*.65);
    const center=water?386+random()*1735:255+random()*1210;
    const width=Math.min(n-at,Math.floor(sr*(water?.004+random()*.012:.008+random()*.015)));
    const bend=water?.31:random()*.65-.36;
    const phaseStep=2*Math.PI*center/sr;
    let wave=0,rough=0;
    for(let j=0;j<width;j++){
      const p=j/width,weight=clamp(p*11)*(1-p)**3;
      wave+=phaseStep*(1+p*bend+random()*.09);
      rough=rough*.45+(random()-.5);
      out[at+j]+=strength*weight*(Math.sin(wave)+rough*(water?1.26:.55));
    }
  }
  let air=0;
  for(let i=0;i<n;i++){
    const p=i/n, edge=clamp(p/.051)*(1-p)**.64;
    air=air*.72+(random()-.5)*.6;
    const flow=water ? .83+.17*Math.sin(13*p+Math.sin(22*p)) : 1;
    out[i]=edge*flow*Math.tanh(out[i]*1.63+air*(water?1.16:.14));
  }
}

/** A few compact variants are cached on the context. Replaying only changes
 * the take and rate, including if two players are heard in the same frame. */
export function creatureTexture(c: BaseAudioContext, kind: Texture, variant: number) {
  let bank=banks.get(c);
  if(!bank){bank=new Map();banks.set(c,bank);}
  const id=kind+(variant%3), ready=bank.get(id);
  if(ready)return ready;
  const sr=Math.min(c.sampleRate,24000);
  const duration=kind==='rasp'?.81:kind==='crush'?.233:.36;
  const b=c.createBuffer(1,Math.round(duration*sr),sr), out=b.getChannelData(0);
  let seed=34171+variant*1951;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  if(kind==='rasp')rasp(out,sr,random);
  else if(kind==='crush'){
    const layer=new Float32Array(out.length);
    liquid(layer,sr,random,false);
    crush(out,sr,random);
    for(let i=0;i<out.length;i++) {
      const gap=(i/out.length-.39)/.071;
      out[i]=(out[i]*.8+layer[i]*.34)*(1-.62*Math.exp(-gap*gap));
    }
  } else liquid(out,sr,random,true);
  let peak=.001;
  for(let i=0;i<out.length;i++)peak=Math.max(peak,Math.abs(out[i]));
  for(let i=0;i<out.length;i++)out[i]*=.81/peak*clamp((out.length-i-1)/(.015*sr));
  bank.set(id,b);
  return b;
}
