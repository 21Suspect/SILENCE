import { SIDE, FACE, type Kit } from './salvage-kit';
import { finish, BLACK, IRON, STEEL } from './salvage-finish';

const INSTRUMENT = finish(0x181e23,.6,.35,.01,.14);
const SEAT = finish(0x2d332f,.9,.03,0,.39);
const SUIT = finish(0xb64323,.8,.025,.02,.4);
const WEB = finish(0x342f22,.8,.01,0,.49);
const SAFETY = finish(0xf5c661,.59,.03,.015,.25);
const HELMET = finish(0xe4ddca,.43,.07,.07,.17);
const HEADSET = finish(0x515e53,.5,.18,.1,.13);
const VISOR = finish(0x12212c,.22,.38,.01,.034);

/** Only the opaque skin underneath the GLB glass is removed. Follow the
 * windscreen's lower seal at each mould station from nose to pillar. */
export function behindGlass(x:number,y:number,z:number) {
  if (z>1.849 && z<2.601) return Math.abs(x)>.363 && y>1.452 && y<2.025;
  if (z<2.7 || z>3.84 || y<1.244) return false;
  const d=4-z;
  const edge=d<.5 ? 1.245+(d-.16)*.627 : d<1 ? 1.458+(d-.50)*.342 : 1.629+(d-1)*.142;
  return y>edge;
}

export function* flightDeck(k: Kit) {
  // Line the lower moulding and close the gap beneath the instruments.
  k.box([.72,.056,.8],[0,1.94,2.24],INSTRUMENT,.017);
  k.box([1.13,.062,1.02],[0,1.143,2.371],INSTRUMENT);
  k.box([1.21,.361,.667],[0,1.24,2.966],INSTRUMENT,.06);
  k.box([.858,.26,.525],[0,1.245,3.319],INSTRUMENT,.041);
  k.box([.663,.144,.25],[0,1.245,3.573],INSTRUMENT,.042);
  k.box([.262,.232,.611],[0,1.289,2.529],INSTRUMENT,.022);
  k.box([.19,.049,.35],[0,1.418,2.604],BLACK,.012);
  for(const s of [-1,1]) {
    k.box([.104,.356,.824],[s*.593,1.277,2.218],BLACK,.019);
    k.box([.451,.491,.146],[s*.272,1.362,1.974],SEAT,.036);
    k.box([.315,.286,.123],[s*.273,1.723,1.98],SEAT,.038);
    k.box([.318,.214,.296],[s*.274,1.431,2.85],BLACK,.028,[-.33,0,0]);
    k.box([.364,.036,.321],[s*.274,1.547,2.83],INSTRUMENT,.016,[-.211,0,0]);
    for (const t of [-1,1]) k.disc(.063,.021,[s*.274+t*.074,1.455,2.698],STEEL,FACE,12);
  }
  yield;
  const x = .275;
  k.box([.345,.384,.247],[x,1.345,2.145],SUIT,.085,[-.105,0,0]);
  k.disc(.10,.147,[x,1.541,2.167],BLACK,undefined,10);
  for(const s of [-1,1]){
    k.box([.054,.369,.042],[x+s*.093,1.349,2.264],WEB,.009,[.105,0,s*.103]);
    k.box([.085,.04,.039],[x+s*.125,1.477,2.269],SAFETY,.008);
    k.pipe([[x+s*.085,1.438,2.157],[x+s*.18,1.441,2.192],[x+s*.22,1.242,2.269],
      [x+s*.182,1.266,2.458],[x+s*.146,1.356,2.591]],.065,SUIT,12,10);
    k.disc(.064,.046,[x+s*.225,1.382,2.217],SAFETY,undefined,10);
    k.box([.103,.091,.149],[x+s*.141,1.369,2.61],BLACK,.039);
  }
  yield;
  // A sealed flight helmet with ear defenders and a folded microphone.
  k.lathe([[-.152,0],[-.148,.059],[-.107,.097],[-.039,.112],[.075,.114],[.133,.075],[.142,0]], [x,1.70,2.193], BLACK, undefined,20);
  k.lathe([[-.038,.106],[-.024,.139],[.064,.14],[.111,.125],[.143,.086],[.159,.027],[.159,0]], [x,1.705,2.184], HELMET, undefined,20);
  k.lathe([[.080,.133],[.080,.136],[.097,.131],[.097,.128]], [x,1.705,2.184], SUIT, undefined,20);
  k.box([.247,.111,.135],[x,1.699,2.287],VISOR,.05);
  k.box([.213,.022,.118],[x,1.76,2.282],INSTRUMENT,.009);
  for(const s of [-1,1]){
    k.disc(.084,.052,[x+s*.122,1.673,2.17],BLACK,SIDE,12,.011);
    k.disc(.073,.035,[x+s*.161,1.673,2.17],HEADSET,SIDE,14,.01);
    k.disc(.026,.012,[x+s*.181,1.673,2.17],IRON,SIDE,8);
  }
  k.pipe([[x+.168,1.67,2.204],[x+.142,1.618,2.268],[x+.09,1.611,2.321],[x+.046,1.616,2.332]],.007,BLACK,9,6);
  k.box([.053,.03,.031],[x+.043,1.616,2.332],INSTRUMENT,.013);
}
