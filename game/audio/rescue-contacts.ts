import { RESCUE, type Fallen, type RescueEvent } from '../sim/run/rescue';
import type { Action } from './capture-audio';

export type RescueContact = 'shoulder' | 'settle' | 'unpack' | 'unwrap' | 'press' | 'fasten';
export type RescueCue = RescueEvent['kind'] | RescueContact;
const aid = [[.085,'unpack'], [.279,'unwrap'], [.594,'press'], [.874,'fasten']] as const;

type Track = {
  serial: number; contact: number;
  start: number; stage: number; last: number;
};

/** Work from the host's actual hold and the last body transition. A dropped
 * connection, interrupted lift or cancelled hold never leaves a scheduled hit. */
export function createRescueContacts() {
  const slots = new Map<number,Track>();
  function track(d: Fallen) {
    let t = slots.get(d.slot);
    if (!t || t.serial !== d.serial) {
      t = {serial:d.serial, contact:Infinity, start:-Infinity, stage:-1, last:-Infinity};
      slots.set(d.slot,t);
    }
    return t;
  }
  return {
    move(d: Fallen, now: number) {
      // The pack takes the weight just before the end of rescue-hikers' .53s
      // shoulder lift or .68s set-down, allowing for the onset of the sound.
      track(d).contact = now + (d.carrier ? .438 : .602);
    },
    advance(d: Fallen, now: number, allowWork: boolean): RescueContact | undefined {
      const t = track(d);
      if (now >= t.contact) {
        const late = now - t.contact;
        t.contact = Infinity;
        if (late < .19) return d.carrier ? 'shoulder' : 'settle';
      }
      if (!d.help || !allowWork || d.carrier) return;
      const age = now - d.help.start;
      if (!(age >= 0 && age < RESCUE.seconds)) return;
      if (t.start !== d.help.start) { t.start = d.help.start; t.stage = -1; }
      for (let i=aid.length-1;i>t.stage;i--) {
        const [phase,kind] = aid[i], late = age - phase * RESCUE.seconds;
        if (late < 0) continue;
        t.stage = i;
        // Don't play missed phases after a network stall. Repeated taps below
        // a quarter second are silent, and restarting can't rattle the pouch.
        if (late > .21 || now - t.last < (i===0 ? .98 : .42)) return;
        t.last = now;
        return kind;
      }
    },
    reset() { slots.clear(); },
  };
}

/** Close cloth and small hard parts. Keep the impact at the body, even if a
 * different hiker is holding the pack. */
export function rescueFoley(fx: Action, kind: RescueCue, gain: number, random = Math.random) {
  const cloth=.91+random()*.18;
  const hit: Action['hit']=(material,level,delay,rate)=>fx.hit(material,level*gain,delay,rate);
  const rub: Action['rub']=(from,to,level,duration,attack,delay,rate)=>
    fx.rub(from*cloth,to*cloth,level*gain,duration,attack,delay,rate&&rate*cloth);
  switch(kind) {
    case 'kit':
      // A zip running up to its stop and the clasp tapping the pouch.
      rub(1460,3490,.91,.232,.078,0,1.43);
      rub(1780,3210,.078,.189,.074);
      hit('latch',.132,.16,1.21); hit('case',.068,.213,1.04);
      break;
    case 'carry':
      rub(617,1930,.111,.34,.094);
      rub(890,2050,.76,.32,.073,.028,.63);
      rub(1620,583,.077,.248,.085,.141);
      hit('latch',.061,.213,.78);
      break;
    case 'shoulder':
      hit('frame',.129,0,.62);
      rub(1620,553,.119,.243,.049);
      hit('case',.075,.076,.68);
      break;
    case 'drop':
      // The helper first frees the straps. The softer contact follows
      // only if the hiker actually reaches the ground.
      rub(1146,495,.116,.281,.052);
      rub(1850,775,.67,.308,.065,.093,.75);
      hit('latch',.043,.093,.71);
      break;
    case 'settle':
      fx.thud(103*cloth,.126*gain,.183);
      hit('case',.156,.009,.61);
      rub(1330,310,.105,.246,.024);
      rub(2270,844,.58,.23,.051,.035,.68);
      hit('latch',.058,.096,.76);
      break;
    case 'unpack':
      rub(702,1420,.092,.271,.063);
      rub(1360,2210,.62,.173,.046,.051,.77);
      hit('case',.08,.085,.89);
      break;
    case 'unwrap':
      rub(1320,3590,.86,.27,.078,0,1.31);
      rub(2150,3180,.073,.231,.086);
      rub(2700,1720,.52,.138,.049,.153,.94);
      break;
    case 'press':
      rub(1060,413,.102,.286,.061);
      rub(1960,934,.6,.246,.037,.029,.62);
      hit('case',.092,.047,.61);
      break;
    case 'fasten':
      rub(2250,644,.53,.238,.082,0,.78);
      rub(1180,889,.06,.228,.047,.037);
      hit('latch',.048,.127,.74);
      break;
    case 'down':
      // The fall already had a hard impact. The last of the air and a
      // slipping strap mark the transition to waiting for help.
      rub(634,273,.159,.43,.037);
      rub(1430,696,.49,.25,.041,.046,.68);
      hit('case',.063,.118,.63);
      break;
    case 'revive':
      rub(2050,758,.63,.243,.033,.008,.87);
      rub(1260,420,.103,.261,.048,.009);
      hit('case',.086,.084,.79);
      break;
  }
}
