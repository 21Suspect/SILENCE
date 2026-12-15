import type { CreatureSound } from './sound-bank';

type Shape = { offset: number; level: number };
/** A delayed branch break used to show a direction before there was any sound.
 * Keep enough lead-in for the edge of the transient without announcing it early. */
export function cueShape(kind: CreatureSound, clip: AudioBuffer): Shape {
  if (kind !== 'branch' && kind !== 'call' && kind !== 'hiss') return { offset: 0, level: 1 };
  const x = clip.getChannelData(0), window = Math.max(1, Math.round(clip.sampleRate * .005));
  let energy = 0, loudest = 0, n = 0;
  // Only for the mix estimate. Eight samples apart is dense enough for a 5 ms envelope.
  for (let i=0; i<x.length; i+=window) {
    let square = 0;
    for (let j=i; j<Math.min(i+window,x.length); j+=8) { square += x[j]*x[j]; n++; }
    energy += square; loudest = Math.max(loudest,square);
  }
  let offset = 0;
  const fraction = kind === 'call' ? .027 : .083;
  for (let i=0; i<Math.min(x.length,clip.sampleRate*.8); i+=window) {
    let square = 0;
    for (let j=i; j<Math.min(i+window,x.length); j+=8) square += x[j]*x[j];
    if (square >= loudest * fraction * fraction) {
      offset = Math.max(0, i / clip.sampleRate - (kind === 'call' ? .082 : .016));
      break;
    }
  }
  // The six hisses differ by roughly 11 dB RMS. Ease only part of the difference
  // so a short hard breath still has its own character.
  const level = kind === 'hiss' && energy > 0 ? Math.max(.54,Math.min(1.47,Math.pow(.1 / Math.sqrt(energy/n),.79))) : 1;
  return { offset, level };
}

const phrases: Partial<Record<CreatureSound, number>> = {
  clicks: 2.4, hiss: 2.25, screech: 3.35, call: 3.94,
};

/** The last bit of an old call must not cover the next stop to listen. */
export function phraseLength(kind: CreatureSound, clip: AudioBuffer, offset: number, rate: number) {
  return Math.min(phrases[kind] ?? Infinity, (clip.duration - offset) / rate);
}

/** The mountain carries a cry across the whole basin. Range is horizontal
 * like the encounter tests, while the HRTF keeps the den's real elevation. */
export function lairPlan(distance: number) {
  if (!(distance>=0 && distance<=950)) return;
  const far=Math.max(0,(distance-150)/800);
  return { level:.114/(1+.64*far), cutoff:1750-660*far, echo:.27+.13*far };
}

/** A single ragged cry and a darker return from the ridge. Both reach the
 * same point panner so the echo cannot suggest a second approaching animal. */
export function lairCry(c: BaseAudioContext, clip: AudioBuffer, pan: PannerNode, plan: NonNullable<ReturnType<typeof lairPlan>>, now: number) {
  const gain=c.createGain(), air=c.createBiquadFilter(), cry=c.createBufferSource(), echo=c.createBufferSource();
  const rock=c.createBiquadFilter(), bounce=c.createGain();
  const rate=.8+Math.random()*.11, delay=1.16+Math.random()*.31;
  cry.buffer=echo.buffer=clip;
  for (const source of [cry,echo]) {
    const start=source===cry?now:now+delay;
    source.playbackRate.setValueAtTime(rate,start);
    source.playbackRate.linearRampToValueAtTime(rate*1.16,start+.48);
    source.playbackRate.linearRampToValueAtTime(rate*.96,start+.88);
    source.playbackRate.linearRampToValueAtTime(rate*1.07,start+1.14);
    source.playbackRate.linearRampToValueAtTime(rate*.71,start+2.6);
  }
  air.type=rock.type='lowpass'; air.Q.value=rock.Q.value=-.8;
  air.frequency.value=plan.cutoff; rock.frequency.value=830; bounce.gain.value=plan.echo;
  cry.connect(air);
  echo.connect(rock).connect(bounce).connect(air);
  air.connect(gain).connect(pan);
  const until=now+4.95;
  gain.gain.setValueAtTime(0,now);
  gain.gain.linearRampToValueAtTime(plan.level,now+.36);
  gain.gain.setValueAtTime(plan.level,now+1.23);
  gain.gain.linearRampToValueAtTime(plan.level*.64,now+2.65);
  gain.gain.linearRampToValueAtTime(0,until);
  cry.start(now);echo.start(now+delay);
  cry.stop(until);echo.stop(until+.01);
  return { cry, echo, gain, nodes:[air,rock,bounce,gain,pan], until };
}

type Point = { x: number; y: number; z: number };
type Voice = { source: AudioBufferSourceNode; gain: GainNode; pan: PannerNode; origin: Point; body?: Point; until: number };

/** Feet and a branch cracking stay where they landed. The animal's throat moves with
 * its body. A new cry interrupts the previous one, as does leaving the scene. */
export function createCreatureVoice() {
  let current: Voice | undefined;
  let actor: Point | undefined;
  function cut(now: number, seconds = .09) {
    if (!current) return;
    const voice = current; current = undefined;
    if (now >= voice.until) return;
    const param = voice.gain.gain;
    if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(now);
    else { const level = param.value; param.cancelScheduledValues(now); param.setValueAtTime(level, now); }
    param.linearRampToValueAtTime(0, now + seconds);
    voice.source.stop(now + seconds + .02);
  }
  function follow(position: Point | undefined, now: number) {
    if (current && now >= current.until) current = undefined;
    if (!position) {
      actor = undefined;
      if (current?.body) cut(now);
      return;
    }
    actor ??= { x: 0, y: 0, z: 0 };
    if (current?.body) {
      if (Math.hypot(actor.x-position.x,actor.z-position.z)>9) cut(now);
      else {
        const { pan, origin, body } = current;
        pan.positionX.value = position.x + origin.x - body.x;
        pan.positionY.value = position.y + origin.y - body.y;
        pan.positionZ.value = position.z + origin.z - body.z;
      }
    }
    actor.x = position.x; actor.y = position.y; actor.z = position.z;
  }
  return {
    follow, cut,
    start(voice: Voice, now: number, fixed = false) {
      cut(now);
      const p = voice.origin;
      current = { ...voice, origin: { x:p.x, y:p.y, z:p.z },
        body: !fixed && actor && Math.hypot(actor.x-p.x,actor.z-p.z)<6 ? {...actor} : undefined };
    },
  };
}
