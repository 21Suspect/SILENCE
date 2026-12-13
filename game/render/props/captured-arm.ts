import { MathUtils, type Euler } from 'three';
import { CAPTURE } from '../../sim/player/capture';

const { smoothstep, lerp }=MathUtils;

// The claws and sleeves need the same shoulder axis, including the moment
// the nearer arm gives way to the jaw. Return the effort for elbow and wrist.
export function poseCapturedArm(out:Euler,t:number,s:number,side:number,bike=0) {
  const grab=smoothstep(t,0,CAPTURE.clutch),lift=smoothstep(t,CAPTURE.clutch,CAPTURE.hoist);
  const limp=smoothstep(t,CAPTURE.bite,CAPTURE.cast),swing=smoothstep(t,CAPTURE.cast,CAPTURE.release);
  const near=s===side,late=near?0:.064;
  const brace=smoothstep(t,.055+late,.45+late)*(1-smoothstep(t,near?.96:CAPTURE.bite,near?1.17:CAPTURE.cast));
  const kick=Math.sin(t*15+s*1.35)*lift*(1-limp);
  const flinch=smoothstep(t,CAPTURE.lunge,CAPTURE.bite)*(1-limp);
  out.set(lerp(-.18+.82*bike,.06,grab)+.56*brace+.14*kick-(near?.65:.24)*swing,
    s*(.16*brace+.12*limp),s*(.12+.29*brace+.19*limp+.17*flinch),'ZYX');
  return {brace,kick,flinch};
}
