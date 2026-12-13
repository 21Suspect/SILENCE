import { CAPTURE, type CaptureSound } from '../sim/player/capture';
import type { Impact } from './impacts';
import type { Surface } from '../sim/world/surface';

export type Landing = Surface | 'earth' | 'grass' | 'gravel' | 'wood' | 'stone' | 'metal' | 'rock' | 'tree';
export type CaptureContact = CaptureSound;

/** Contacts close to the camera stay dry. A nearby friend hears the actual
 * position of each contact, with the wall taking the edge off the sound. */
export function captureHearing(name: CaptureContact, distance: number, occluded = false) {
  const loud = name === 'land' || name === 'collision' || name === 'bite' || name === 'grab';
  const reach = (loud ? 52 : name === 'cast' ? 36 : 24) * (occluded ? .72 : 1);
  if (!(distance < reach)) return;
  const edge = Math.min(1, (reach-distance)/(reach*.31));
  const volume = edge*edge*(3-2*edge) * (occluded ? .34 : .88);
  return { volume, cutoff: occluded ? 1360 : 2800+13800/(1+distance*.19) };
}

const pan: Partial<Record<CaptureContact,readonly [number,number]>> = {
  hoist:[-.18,.05], gape:[.05,0], cast:[-.18,.39], release:[.39,-.44], land:[-.34,.06], recover:[.2,.13],
};
export function capturePan(name: CaptureContact, side: -1 | 1) {
  const [a,b]=pan[name] ?? [0,0];
  return {from:a*side,to:b*side,seconds:name==='release'?.39:name==='land'?.29:.18};
}

export type Action = {
  hit(kind: Impact, level: number, delay?: number, rate?: number): void;
  // Friction glides through a band of noise. A positive grain rate selects the
  // intermittent catches in the jacket, bark, teeth or dry leaves.
  rub(from: number, to: number, level: number, duration: number, attack: number, delay?: number, grainRate?: number, resonance?: number): void;
  thud(hz: number, level: number, duration: number, delay?: number): void;
  ground?(surface: Landing, level: number, delay: number, rate: number): void;
  wet?(level:number,delay:number,rate:number): void;
};

/** Use the speed into the actual surface. Compression of the jacket and body
 * supplies the weight on every surface, with a much smaller contact layer. */
export function landingForce(speed = 6.4) {
  return Math.min(1.16,Math.pow(Math.max(.12,Number.isFinite(speed)?speed:6.4)/6.4,.85));
}

function bodyContact(fx:Action,ground:Landing,personal:boolean,speed:number,wall:boolean,random:()=>number) {
  const {hit,rub,thud}=fx;
  const weight = landingForce(speed) * (.95+random()*.1);
  const timber=ground==='wood'||ground==='tree', hard=ground==='rock'||ground==='stone'||ground==='road'||ground==='metal';
  const water=ground==='water', leaf=ground==='grass'||ground==='forest';
  const pressure=weight*(water?.61:hard?1:timber?.98:.93);
  const tone=wall?121:97+random()*11;
  thud(tone,pressure*(personal?.415:.34),wall?.23:.32);
  rub(548+random()*150,249,pressure*.41,.36,.009);
  rub(1210,543,pressure*.149,.364,.023,.009);
  if (timber) hit('timber',weight*.24,.013,.78+random()*.13);
  else if (hard) hit(ground==='metal'?'frame':'stone',weight*.151,.017,.61+random()*.13);
  else if (water) {
    rub(582,1660,weight*.245,.46,.033);
    rub(1820,2980,weight*.094,.51,.078,.031);
  }
  if (wall) return;
  // The chest arrives first. Soft friction trails the real contact, with
  // no second crash or simulated footsteps after the hiker comes to rest.
  const at=.051+random()*.051;
  if (!water) fx.ground?.(ground,weight*(hard?.21:.162),at,.62+random()*.18);
  if (leaf||ground==='gravel'||ground==='path'||water) {
    rub(leaf?2210:2560,927,weight*(leaf?.5:.66),.31+random()*.075,.061,at,.77+random()*.24);
  }
  rub(water?1720:1090,440,weight*(water?.107:.072),.365,.08,at+.031);
  if (personal && weight>.38) thud(117+random()*12,.072*pressure,.158,.138+random()*.047);
}

/** The capture track owns the clock, including the instant the body collides
 * with the ground. Only closely spaced layers of a single contact are scheduled
 * here. The sound of the microphone itself belongs to the victim alone. */
export function captureCue(name: CaptureContact, fx: Action, personal: boolean, ground: Landing, speed=6.4, random=Math.random) {
  const {hit,rub,thud}=fx;
  switch(name) {
    case 'grab': {
      // The cry is already coming from the mouth. The first jolt is the camera
      // twisting, followed by the claws catching the harness as they close.
      const t=CAPTURE.clutch;
      rub(690,2430,.19,.17,.029);
      rub(2790,1100,.94,.18,.016,.018,1.12);
      if (personal) thud(137,.22,.21,.012);
      hit('case',.227,t,.72);
      hit('latch',.095,t+.025,.83);
      thud(126,.262,.23,t+.008);
      rub(1820,520,.23,.26,.026,t);
      break;
    }
    case 'hoist':
      // Weight comes off the feet. A taut strap creaks against a buckle.
      rub(660,1690,.128,.26,.061);
      rub(1290,2310,1.43,.23,.052,.006,.56);
      hit('latch',.154,.093,.65);
      if (personal) rub(428,230,.16,.29,.135,.022);
      break;
    case 'gape':
      // A quiet split in the cry. Short, wet teeth separating.
      hit('jaw',.18,0,.67);
      rub(1670,582,.93,.153,.022,.005,.63);
      rub(680,1430,.139,.174,.098,.007);
      break;
    case 'lunge':
      rub(460,2840,.20,.153,.109);
      if (personal) rub(290,585,.23,.142,.096,.014);
      break;
    case 'bite':
      // Teeth compress and shear over a short interval. Leave the hard
      // clapper and metal impacts to the equipment.
      fx.wet?.(.735,0,.81+random()*.13);
      rub(934,407,.117,.204,.023,.013);
      thud(107+random()*11,personal?.138:.11,.207,.021);
      rub(1720,620,.51,.193,.04,.027,.72+random()*.16);
      break;
    case 'unlock':
      fx.wet?.(.067,.006,1.14+random()*.13);
      rub(2410,1360,.62,.14,.012,.007,.58);
      break;
    case 'cast':
      thud(119,.158,.24);
      rub(480,1270,.173,.242,.062);
      rub(1620,2390,.73,.226,.083,0,.85);
      if (personal) hit('case',.21,.074,.72);
      break;
    case 'release':
      hit('latch',.142,0,.74);
      rub(2850,872,.135,.211,.059);
      if (personal) {
        // Wind catches the tumbling mic. The landing damps this layer even
        // when a wall stops the flight early.
        rub(287,151,.32,.73,.214);
        rub(1280,380,.103,.58,.13,.021);
        rub(239,610,.24,.461,.086,.227);
        rub(2360,865,.72,.367,.092,.218,1.31);
        rub(410,172,.154,.463,.144,.364);
      }
      break;
    case 'collision':
    case 'land':
      bodyContact(fx,ground,personal,speed,name==='collision',random);
      break;
    case 'recover':
      // The Listener eases back. The fallen recorder has no human cry or
      // second faked body impact as the legs settle.
      rub(418,298,personal?.049:.072,.358,.094,.061);
      break;
  }
}
