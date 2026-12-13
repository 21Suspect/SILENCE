/** Seconds from the host's confirmed strike. Each client poses the same catch
 * against this clock. No collision, camera or sound milestone is frame-counted. */
export const CAPTURE = {
  wrench: .23, clutch: .26, hoist: .53, gape: .86, lunge: 1.01, bite: 1.16,
  unlock: 1.42, cast: 1.50, release: 1.74, recover: 2.45, black: 3.32,
} as const;

export type CaptureStamp = {
  seconds: number; x: number; y: number; z: number; yaw: number; slot: number;
  side: -1 | 1; crouch: boolean; bike: boolean;
};

const cues = ['grab','hoist','gape','lunge','bite','unlock','cast','release','recover'] as const;
export type CaptureSound = typeof cues[number] | 'land' | 'collision';
type Impacts = { wall:{time:number}; ground:{time:number} };

/** Brief push toward the open jaw, then widen as the grip gives. */
export function captureFov(t: number) {
  const ramp = (a: number,b: number) => {
    const u = Math.min(1,Math.max(0,(t-a)/(b-a)));
    return u*u*(3-2*u);
  };
  return -5*ramp(CAPTURE.clutch,CAPTURE.gape) + 10*ramp(CAPTURE.lunge,CAPTURE.bite)
    + 6*ramp(CAPTURE.cast,CAPTURE.release) - 11*ramp(CAPTURE.recover,CAPTURE.black);
}

/** Consume events once even across a skipped frame. A reconnect late in an
 * attack mustn't play a whole pile of missed one-shots on the same tick. */
export function createCaptureTrack() {
  let index = 0, landed = false, struck = false;
  return {
    reset() { index = 0; landed = struck = false; },
    step(seconds: number, contact: Impacts|undefined, emit: (name: CaptureSound) => void) {
      while (index < cues.length) {
        const name = cues[index];
        const at = name === 'grab' ? 0 : CAPTURE[name];
        if (at > seconds) break;
        index++;
        if (seconds - at < .22) emit(name);
      }
      if(!contact||seconds<CAPTURE.release||seconds>=CAPTURE.black)return;
      const t=seconds-CAPTURE.release, wall=contact.wall.time, ground=contact.ground.time;
      // One strike for a tumble into a corner. A trunk can also break the
      // fall well before the pack hits the earth. Use physics time so a
      // returning guest never hears both of those at once.
      if(!struck&&wall<=t){
        struck=true;
        if(t-wall<.18 && (wall<ground||wall-ground>=.18))emit('collision');
      }
      if(!landed&&ground<=t){
        landed=true;
        if(t-ground<.18 && (ground<=wall||ground-wall>=.18))emit('land');
      }
    },
  };
}

/** The guest can catch up but never reverse the throw or fire a cue twice. */
export function catchUp(local: number, host: number) {
  if (!Number.isFinite(host) || host < local || local >= CAPTURE.black) return local;
  return Math.min(CAPTURE.black, host - local > .14 ? host : local + (host - local) * .32);
}
