import type { ItemKind } from '../../sim/objectives/objectives';
import { kit, FACE, SIDE } from './salvage-kit';
import { finish, BLACK, BRASS, DIAL, IVORY, SIGNAL, STEEL } from './salvage-finish';

/** The grip, footprint and main colours match the full-size GLBs. This is one
 * indexed mesh, shared by every copy of a kind, while its scan is arriving. */
export function gearFallback(kind: ItemKind) {
  const k = kit();
  if (kind === 'fuse') {
    k.disc(.019,.15,[0,.0205,0],DIAL,FACE,16);
    for(const sign of [-1,1]) {
      k.disc(.0205,.03,[0,.0205,sign*.071],BRASS,FACE,16,.0015);
      k.disc(.0193,.009,[0,.0205,sign*.051],SIGNAL,FACE,16);
      k.box([.022,.003,.035],[0,.0205,sign*.102],BRASS,.001);
    }
  } else if (kind === 'backpack') {
    const canvas = finish(0x4a4836,.9,.01,0);
    k.box([.32,.44,.2],[0,.22,0],canvas,.052);
    k.box([.265,.23,.065],[0,.16,.11],canvas,.027);
  } else if (kind === 'bulbs') {
    const carton = finish(0x9c7653,.86,.01,0);
    k.box([.236,.014,.122],[0,.007,0],carton);
    k.box([.228,.078,.002],[0,.053,0],carton);
    for(const x of [-.057,0,.057])k.box([.002,.078,.114],[x,.053,0],carton);
    for(const sign of [-1,1]) {
      k.box([.004,.095,.122],[.116*sign,.0475,0],carton);
      k.box([.228,.095,.004],[0,.0475,.059*sign],carton);
      // The sprung flaps form the widest part of the box and two lamps
      // are packed cap up. Match the silhouette when the carton streams in.
      const dx=sign===1 ? .004 : -.046,dy=sign===1 ? .054 : .029;
      const dz=sign===1 ? .017 : -.034,h=sign===1 ? .059 : .05;
      k.box([.003,Math.hypot(dx,dy)+.002,.114],[.116*sign+dx/2,.095+dy/2,0],carton,0,[0,0,Math.atan2(-dx,dy)]);
      k.box([.228,Math.hypot(dz,h)+.002,.003],[0,.095+h/2,.059*sign+dz/2],carton,0,[Math.atan2(dz,h),0,0]);
      for(const x of [-.0855,-.0285,.0285,.0855]) {
        const flipped=x===(sign===1 ? .0855 : -.0285),z=.0285*sign;
        k.disc(.011,.02,[x,flipped ? .094 : .024,z],BRASS,undefined,10);
        k.lathe([[.019,.011],[.04,.018],[.062,.025],[.078,.019],[.088,.009],[.09,0]],
          [x,flipped ? .104 : .014,z],IVORY,flipped?[Math.PI,0,0]:undefined,10);
      }
    }
  } else if (kind === 'cable') {
    // Repeat the helix and uneven wind of the full coil. A flat torus leaves
    // the outer fingers hanging clear while it streams.
    const turns=7, count=turns*24;
    k.pipe(Array.from({length:count},(_,i)=>{
      const f=i/(count-1),a=f*Math.PI*2*turns,r=.17+.012*Math.sin(3.3*a);
      return [r*Math.cos(a),Math.max(.011,.012+.05*f+.008*Math.sin(1.7*a)),r*Math.sin(a)];
    }),.011,BLACK,count,8);
    const tip=.17+.012*Math.sin(2*Math.PI*turns*3.3),end=tip+.18;
    k.pipe([[tip,.057,0],[tip+.06,.048,.03],[tip+.13,.023,.05],[end,.018,.04]],.011,BLACK,12,8);
    k.box([.06,.035,.035],[end+.035,.0175,.04],BLACK,.006);
    for(const z of [.032,.048])k.disc(.0025,.02,[end+.075,.0175,z],BRASS,SIDE,6);
    const ties=finish(0x59644d,.92,.01,0);
    for(const a of [0,2.1,4.2])k.box([.051,.077,.025],[.17*Math.cos(a),.04,.17*Math.sin(a)],ties,.005,[0,-a,0]);
  } else if (kind === 'jerry') {
    const paint = finish(0x59613f,.64,.12,.19);
    k.box([.34,.472,.158],[0,.236,0],paint,.027);
    for(const sign of [-1,1]){
      for(const skew of [-1,1])k.box([.027,.451,.017],[0,.247,.081*sign],paint,.007,[0,0,skew*.594]);
      k.box([.015,.423,.013],[.166*sign,.24,0],paint,.005);
    }
    k.disc(.035,.03,[.1,.482,0],paint,undefined,16,.004);
    k.disc(.042,.016,[.1,.504,0],paint,undefined,16,.004);
    k.disc(.006,.06,[.136,.51,0],STEEL,FACE,8);
    k.pipe([[.064,.504,0],[.05,.522,0],[.095,.528,0],[.13,.52,0]],.0055,STEEL,12,6);
    for(const x of [-.115,-.055,.005]) {
      k.pipe([[x,.464,-.05],[x,.51,-.045],[x,.516,0],[x,.51,.045],[x,.464,.05]],.0065,paint,20);
    }
  } else throw new Error('No streamed model for '+kind);
  return k.mesh('Spare '+kind);
}
