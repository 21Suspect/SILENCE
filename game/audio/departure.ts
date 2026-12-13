import type { Exit } from '../sim/objectives/objectives';
import type { Action } from './capture-audio';

type Point = { x:number; y:number; z:number };
export type DepartureFrame = { exit?:Exit|null; escapeSeconds?:number; escapeRide?:boolean; gate?:Point };
const smooth = (t:number,a:number,b:number) => {
  const x = Math.max(0,Math.min(1,(t-a)/(b-a)));
  return x*x*(3-2*x);
};

// The gate swings from .10 to 1.55 s. After that the camera walks 2.32 m.
// Advance one contact at a time so a delayed frame never fires a stack of steps.
const contacts = [[0,'bolt'],[.11,'hinge'],[.78,'drag'],[1.49,'stop'],
  [2.12,'step'],[2.73,'step'],[3.29,'step'],[3.94,'step']] as const;
type Contact = typeof contacts[number][1];

export function createDepartureTrack() {
  let index=0;
  return (f: DepartureFrame, eye: Point) => {
    const s=f.escapeSeconds;
    if (s===undefined || s<0 || f.exit!=='mine' && f.exit!=='boat') { index=0; return; }
    // A teammate far away sees only the card. Reduced motion at the gate
    // keeps the lock and hinge audible, without the walk into the tunnel.
    const ride=!!f.escapeRide, mine=f.exit==='mine';
    const gate=f.gate, near=mine && gate && Math.hypot(gate.x-eye.x,gate.y-eye.y,gate.z-eye.z)<15;
    let cue:Contact|undefined;
    while (index<contacts.length && s>=contacts[index][0]) {
      const [at,name]=contacts[index++];
      if (near && (ride || name!=='step') && s-at<.22) cue=name;
    }
    const delay=ride?3.2:0;
    return {
      cue,
      blackout:smooth(s,delay,delay+2.1),
      tunnel:near ? .53+.26*smooth(s,0,.92)+.21*smooth(s,1.53,3.35) : 0,
      shore:!mine && ride ? smooth(s,.08,2.4) : 0,
    };
  };
}

export function departureCue(fx:Action,kind:Contact,random=Math.random) {
  const {hit,rub,thud}=fx;
  const rate=.93+.14*random();
  switch(kind) {
    case 'bolt':
      hit('frame',.244,0,.73);
      hit('plate',.216,.061,.77);
      thud(133,.162,.26,.058);
      rub(1930,541,.167,.279,.019,.016);
      break;
    case 'hinge':
      // Narrow bands of friction catch and release under the weight of the plate.
      rub(179,223,.52,1.05,.31,0,undefined,8);
      rub(781,1034,.472,.76,.211,.098,undefined,21);
      rub(293,501,.224,.95,.25);
      rub(1420,744,.49,.72,.127,.046,.53);
      rub(544,879,.096,.63,.162,.192);
      hit('frame',.109,.29,.51);
      rub(1060,670,.47,.49,.108,.389,.39);
      break;
    case 'drag':
      rub(974,635,.43,.61,.094,0,undefined,23);
      rub(217,118,.57,.721,.184,.023,undefined,7.3);
      rub(482,185,.197,.91,.166);
      rub(1340,476,.53,.62,.129,.054,.43);
      rub(674,377,.108,.56,.091,.272);
      hit('plate',.102,.448,.62);
      break;
    case 'stop':
      hit('plate',.288,0,.68);
      thud(103,.196,.343);
      hit('frame',.11,.046,.76);
      rub(561,198,.146,.463,.041);
      // A much quieter return from the stone wall behind the door.
      hit('plate',.064,.132,.63);
      rub(498,225,.12,.713,.067,.144);
      break;
    case 'step':
      fx.ground?.('gravel',.248,0,.85*rate);
      thud(154*rate,.062,.172);
      rub(921,311,.077,.21,.019);
      rub(1770,1190,.42,.23,.043,.039,.71*rate);
      rub(746,286,.048,.348,.039,.094);
      break;
  }
}
