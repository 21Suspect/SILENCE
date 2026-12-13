import type { ItemKind } from '../sim/objectives/objectives';
import type { Action, Landing } from './capture-audio';

export type GearContact = 'picked-up' | 'fitted' | 'pad-fitted' | 'fuse-inserted' | 'banked' | 'withdrawn' |
  'dropped' | 'refueled' | 'pad-refueled' | 'moved' | 'signal-sent' | 'pad-lights' | 'generator-stopped' | 'pump-started';

/** The item determines how it moves. Heavy tools have one damped knock,
 * flexible pieces drag, small hardware shifts in its wrapper. */
export function gearContact(fx: Action, kind: GearContact, item: ItemKind='fuse', ground: Landing='dirt',random=Math.random) {
  const {hit,rub,thud}=fx;
  const rate=.88+random()*.24,shift=.017+random()*.037;
  const flexible=item==='belt'||item==='cord'||item==='cable'||item==='backpack';
  const heavy=item==='jerry'||item==='wheel';
  const casing=item==='wheel'?'frame':item==='jerry'?'case':item==='patch'?'plate':item==='bulbs'?'carton':'latch';
  if (kind==='dropped') {
    const mass=heavy?1:item==='patch'?.8:item==='backpack'?.67:flexible?.48:.35;
    const hard=ground==='wood'||ground==='stone'||ground==='road'||ground==='rock'||ground==='metal';
    thud(143*rate,.129*mass,.19);
    rub(930,442,.15*mass,.201,.01,.004);
    if(ground==='water') {
      rub(840,2240,.22*mass,.323,.039,.019);
      rub(3010,1800,.57*mass,.27,.059,.063,1.14);
    } else {
      fx.ground?.(ground,.17*mass,.016,.78*rate);
      if(!flexible)hit(casing,(hard?.222:.147)*(.56+.44*mass),shift,rate);
      if(item==='cord')hit('case',.068,shift+.035,1.05*rate);
      if(item==='jerry')fx.wet?.(.048,.047,.87*rate);
      if(heavy&&hard)hit('case',.094,shift+.087,rate*.88);
    }
    return;
  }
  if(kind==='refueled'||kind==='pad-refueled') {
    hit('case',.145,0,.71*rate);
    rub(407,231,.13,.296,.057,shift);
    fx.wet?.(.079,.067,.78*rate);
    rub(1280,538,.069,.294,.083,.107);
    hit('latch',.119,.339+shift,.85*rate);
    return;
  }
  switch(kind) {
    case 'signal-sent':
      hit('latch',.11,0,rate*1.13);
      rub(2720,1530,.067,.298,.051,shift);
      rub(3380,1870,.52,.157,.021,.132,1.27);
      hit('case',.068,.217+shift,rate*1.21);
      return;
    case 'pad-lights':
      // The switch moves first. A heavier relay closes behind the panel.
      hit('latch',.137,0,rate*.85);
      hit('frame',.149,.068+shift,rate*.76);
      return;
    case 'generator-stopped':
      hit('case',.139,0,rate*.81);
      hit('latch',.091,shift,rate*1.06);
      return;
    case 'pump-started':
      hit('frame',.178,0,rate*.84);
      thud(112*rate,.129,.19,shift);
      rub(652,213,.124,.237,.048,.045+shift);
      return;
  }
  if(kind==='fitted'||kind==='pad-fitted'||kind==='fuse-inserted'){
    rub(flexible?721:1510,660,.097,.173,.032);
    if(item==='patch'||item==='wheel'){
      const plate=item==='patch';
      rub(plate?838:2410,543,.103,.19,.014,shift);
      hit(casing,plate?.19:.216,.04+shift,(plate?.88:.81)*rate);
      hit(plate?'plate':'case',.103,.166+shift,1.07*rate);
    }else if(item==='belt'||item==='cord'){
      // The rubber belt pulls taut. The braid leaves its heavier grip behind.
      const belt=item==='belt';
      rub(belt?750:1060,belt?1850:2720,.113,belt?.234:.306,.091,shift);
      rub(2510,940,.54,.22,.047,.014,belt?.89:.57);
      hit('case',belt?.151:.122,(belt?.182:.129)+shift,(belt?.65:.99)*rate);
    }else{
      if(item==='cable')rub(1270,524,.41,.243,.054,shift,.8);
      if(item==='bulbs')hit('carton',.097,.012,rate);
      hit('latch',.14,.081+shift,(item==='cable'?.84:1)*rate);
      if(item==='fuse')hit('case',.091,.118+shift,.89*rate);
    }
    return;
  }
  if(kind==='moved'){
    // Swapping slots reports no item type. The pack itself is the common sound.
    rub(1190,567,.082,.204,.039);
    rub(2200,1060,.48,.19,.031,shift,.72*rate);
    return;
  }
  const store=kind==='banked';
  const speed=item==='cord'?.64:item==='belt'?.83:item==='patch'?.55:item==='bulbs'?1.28:1;
  rub(store?1660:613,store?561:1420,.11,.249,.044+random()*.034);
  rub(2360,1120,flexible||item==='bulbs'?.72:.42,.266,.042,shift,rate*speed);
  if(!flexible||item==='backpack')hit(casing,heavy?.164:.108,(store?.13:.052)+shift,rate);
  if(item==='jerry') {
    rub(340,511,.113,.242,.053,.08);
    fx.wet?.(.039,.083,.9*rate);
  }
  if(item==='cable')hit('latch',.079,.092+shift,rate*.71);
  if(item==='belt')rub(662,281,.105,.17,.047,.062+shift);
  if(item==='cord')hit('case',.074,.146+shift,1.1*rate);
  if(item==='bulbs')hit('carton',.062,.116+shift,rate*1.18);
  if(item==='backpack'||store)hit('case',.102,.171+shift,.82*rate);
}
