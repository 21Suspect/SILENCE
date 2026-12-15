import type * as THREE from 'three';
import {createBreathing, makeBreath, type Breath} from '../sim/player/breathing';
import { CAPTURE } from '../sim/player/capture';
import type { ItemKind } from '../sim/objectives/objectives';
import { biomeAt, waterHeightAt } from '../sim/world/world';
import { lairExclusion } from '../sim/world/lair';
import { surfaceAt } from '../sim/world/surface';
import { coastDistance, SEA_LEVEL } from '../sim/world/coastal-geography';
import { surfAtWaterline } from '../sim/world/surf';
import { WORLD_V2 } from '../sim/world/world-flags';
import { volumeGain, type Settings } from '../core/settings';
import { synthesizeEngine, engineHearing, engineRate, engineFlutter, type EngineKind } from './engines';
import { alignStep, walkerStep, type WalkingSurface as Surface } from './footsteps';
import { createSoundBank, closeWaterLoop, type Clip, type CreatureSound } from './sound-bank';
import { createFieldMix, contactEnvelope, peakCurve } from './field-mix';
import { createHandContact, type Contact } from './hand-contact';
import { createDepartureTrack, departureCue, type DepartureFrame } from './departure';
import { rescueFoley, type RescueCue } from './rescue-contacts';
import { impactBuffer, prepareImpacts, type Impact } from './impacts';
import { streamPoint } from './water-position';
import { captureCue, captureHearing, capturePan, type Action, type CaptureContact, type Landing } from './capture-audio';
import { gearContact, type GearContact } from './gear';
import { creatureTexture, type Texture } from './creature-textures';
import { foliagePlan, foliageBuffer, FOLIAGE_TAKES } from './creature-foliage';
import { createCreatureVoice, cueShape, phraseLength, lairPlan, lairCry } from './creature-cues';
import { perfOn } from '../core/perf-flags';
import { pullPlan, outboardPull, buildPull } from './generator-audio';
import { footfallPlan, creakPlan, createVoicePool, buildFootfall, buildCreak, buildScratch, buildCrash, createBrush, crackleBuffer, type Brush, type FootSurface, type Voice } from './creature-steps';

export type ForestAudioFrame = DepartureFrame & {
  position: THREE.Vector3;
  direction: THREE.Vector3;
  speed: number;
  sprinting: boolean;
  /** Shared with the waves so a nearby breaker sounds as it reaches the shore. */
  elapsed?: number;
  /** The player's stamina, 1 full .. 0 empty, and whether they are locked out of sprinting: this is what the breathing follows. */
  stamina?: number;
  winded?: boolean;
  /** The breath is held (game/sim/player/breath-hold.ts): no breathing is heard until it is let go. */
  breathHeld?: boolean;
  /** Seconds left in the current breath hold. */
  breathLeft?: number;
  crouching?: boolean;
  indoors?: boolean;
  /** The current hold prompt. A cancelled interaction must also interrupt its sound. */
  workId?: string;
  workProgress?: number;
  /** Visual transition under the capture or sleep card, 0..1. */
  blackout?: number;
  pressure?: number;
  /** Supplied by the engine on the exact stride frame used by hearing. */
  step?: boolean;
  darkness: number;
  surface: Surface;
  riverDistance: number;
};
type Point = { x: number; y: number; z: number };
type Emitter = { to: AudioNode; remaining: number; tail?: AudioNode[] };
type WaterSound = { buffer: AudioBuffer; loopEnd: number; source?: AudioBufferSourceNode };

export { CREATURE_TAKES, type CreatureSound } from './sound-bank';
export type CreatureCue = CreatureSound | 'step' | 'warning' | 'scratch' | 'crash';
export type { RescueCue } from './rescue-contacts';

/** Field recordings in public/audio/ambience (see tools/assets/audio/ambience.py). `owls` is not a bed: it is heard now and then, far off. */
const AMBIENCE = { day: ['day_1', 'day_2'], night: ['night_1', 'night_2'], wind: ['wind'] } as const;
type AmbienceGroup = keyof typeof AMBIENCE;
const groups = Object.keys(AMBIENCE) as AmbienceGroup[];
type AmbienceVoice = { name: string; source: AudioBufferSourceNode; gain: GainNode };
const smoothstep = (x: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class ForestAudio {
  onCreatureCue?: (kind: CreatureCue, at: Point) => void;
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  // The player's mix (Settings > Sound). Ambience and creature are groups the game's own gains feed into, and master sits last, so each
  // slider multiplies with the fades below (master.gain, the buses, hush) instead of replacing them.
  private userMaster: GainNode | null = null;
  private ambienceGroup: GainNode | null = null;
  private creatureGroup: GainNode | null = null;
  // Full-strength baseline; user sliders remain independent.
  private volume = { master: 1, ambience: 1, creature: 1 };
  private listening = false;
  private noise: AudioBuffer | null = null;
  private bank?: ReturnType<typeof createSoundBank>;
  private cancelImpacts?: () => void;
  private mix?: ReturnType<typeof createFieldMix>;
  private contact = createHandContact();
  private departure = createDepartureTrack();
  private focusUntil = 0;
  private caughtUntil = 0;
  private impactUntil = 0;
  private wakingUntil = 0;
  private indoors = false;
  private flight?: GainNode;
  private jaws?: { gain: GainNode; filter: BiquadFilterNode; at: number };
  private gaspAt = -Infinity;
  private ownBreaths = new Set<AudioScheduledSourceNode>();
  private planAt = 0;
  private alpine = 0;
  private waterAt = 0;
  private waterPresence = 0;
  private water: Partial<Record<'river'|'surf',WaterSound>> = {};
  private breathing=createBreathing();
  private breathBus: GainNode | null = null;
  private wasHolding = false;
  private nextPulse = 0;
  private surfVoices: {gain:GainNode;pan:PannerNode;side:number}[]=[];
  private riverGain: GainNode | null = null;
  private riverPanner: PannerNode | null = null;

  private sources = new Set<AudioScheduledSourceNode>();
  private disposed = false;
  private ambienceDirections = new Map<PannerNode, Point>();
  private stepSide = 1;
  private stepTake = 0;
  private guestTake = 0;
  private travelled = 0;
  private lastStep = -10;
  private age = 0;
  private lastStalkCue = -Infinity;
  private lastLair = -Infinity;
  private throat = createCreatureVoice();
  private shapes = new WeakMap<AudioBuffer, ReturnType<typeof cueShape>>();
  private revealBuffer: AudioBuffer | null = null;
  private samples = new Map<CreatureSound, AudioBuffer[]>();
  private rattles: AudioBuffer[] = [];
  private lastRattle = -1;
  private beds = new Map<string, AudioBuffer>();
  private buses: Record<AmbienceGroup, GainNode> | null = null;
  private voices: Partial<Record<AmbienceGroup, AmbienceVoice>> = {};
  private swapAt: Record<AmbienceGroup, number> = { day: 0, night: 0, wind: 0 };
  private owlAt = 90 + Math.random() * 120;
  private hushTarget = 0;
  private hushLevel = 0;
  private lastTake = new Map<CreatureSound, number>();
  private lastTexture = new Map<Texture,number>();
  private reveal?: { source: AudioBufferSourceNode; level: GainNode };
  private position: Point = { x: 0, y: 0, z: 0 };
  // Running engines (generator, pump): one looping voice each while it is on and within earshot. The loops are synthesized once per kind.
  private engines = new Map<string, { kind: EngineKind; position: Point; rate: number; voice?: { source: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode; pan: PannerNode } }>();
  private engineBuffers = new Map<EngineKind, AudioBuffer>();
  private rendering = new Set<EngineKind>();
  private machineWorker?: Worker;
  private workerFailed = false;
  // A generator that just caught: its running hum is held back until the last chuffs, so the start is one sound (generatorPull).
  private humHolds = new Map<EngineKind, Point & { until: number }>();
  private pulls = new Map<EngineKind, { voice:Voice; bus:GainNode }>();
  // The Listener's feet: at most a few voices at once (creature-steps.ts).
  // The claws lifting off have their own few voices: at a charge (some 70 a second with the landings) they must never take a landing's.
  private stepPool = createVoicePool(); private liftPool = createVoicePool(6);
  private nextFoliage = 0; private lastFoliage = 0;
  private brush: { voice: Brush; pan: PannerNode; next: number; moving: boolean } | null = null;

  async start(): Promise<void> {
    if (this.disposed) return;
    if (this.context) {
      await this.context.resume();
      return;
    }
    const context = new AudioContext({ latencyHint: 'interactive' });
    this.connectGraph(context);
    if (perfOn('stagedAudio')) this.cancelImpacts = prepareImpacts(context);
    this.bank = createSoundBank(context, WORLD_V2, perfOn('stagedAudio'), (clip,buffer)=>this.install(clip,buffer));
    await context.resume();
    if (!this.disposed) this.master!.gain.setTargetAtTime(.68, context.currentTime, .14);
  }

  /** Keep graph construction independent of network and gesture timing so an offline
   * listening pass can use the same panners, filters and compressor as the game. */
  private connectGraph(context: AudioContext) {
    this.context = context;
    const master = context.createGain();
    master.gain.value = 0;
    this.master = master;
    this.breathBus = context.createGain(); this.breathBus.connect(master);
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 16;
    compressor.ratio.value = 3.5;
    compressor.attack.value = .006;
    compressor.release.value = .21;
    // sources -> [ambience | creature group] -> master (the game's fades) -> compressor and ceiling -> player's master volume -> speakers.
    // Footsteps, breathing and the torch click feed master directly. The master slider sits after the compressor so it is a plain volume knob.
    const userMaster = context.createGain(), ambienceGroup = context.createGain(), creatureGroup = context.createGain();
    userMaster.gain.value = this.volume.master; ambienceGroup.gain.value = this.volume.ambience; creatureGroup.gain.value = this.volume.creature;
    ambienceGroup.connect(master); creatureGroup.connect(master);
    this.userMaster = userMaster; this.ambienceGroup = ambienceGroup; this.creatureGroup = creatureGroup;
    const pad = context.createGain(), ceiling = context.createWaveShaper();
    pad.gain.value = .5; ceiling.curve = peakCurve();
    master.connect(compressor).connect(pad).connect(ceiling).connect(userMaster).connect(context.destination);
    this.mix = createFieldMix(context, master, compressor, ambienceGroup);
    const length = context.sampleRate * 8;
    this.noise = context.createBuffer(1, length, context.sampleRate);
    const white = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) white[i] = Math.random() * 2 - 1;

    // The forest itself: real recordings on three buses. Nothing plays until its file has decoded.
    this.buses = { day: context.createGain(), night: context.createGain(), wind: context.createGain() };
    for (const [group, bus] of Object.entries(this.buses)) {
      bus.gain.value = 0;
      bus.connect(group === 'wind' ? this.mix.wind : group === 'day' ? this.mix.birds : this.mix.insects);
    }
  }

  private install(clip: Clip, buffer: AudioBuffer) {
    if (!this.context || this.disposed) return;
    const name = clip.name;
    if (clip.family === 'voice') {
      this.shapes.set(buffer, cueShape(clip.name,buffer));
      if (clip.name==='hiss' && /hiss_[34]\.mp3$/.test(clip.path)) this.rattles.push(buffer);
      const list = this.samples.get(clip.name) ?? [];
      list.push(buffer); this.samples.set(clip.name, list);
    } else if (clip.family === 'reveal') this.revealBuffer = buffer;
    else if (name === 'river' || name === 'surf') this.water[name] = {buffer,loopEnd:closeWaterLoop(buffer)};
    else this.beds.set(name, clip.family === 'step' ? alignStep(this.context, buffer) : buffer);
  }

  private track(source: AudioScheduledSourceNode, cleanup: AudioNode[] = [], emitter?: Emitter): void {
    this.sources.add(source);
    if (emitter) emitter.remaining++;
    source.onended = () => {
      this.sources.delete(source);
      this.ownBreaths.delete(source);
      source.disconnect();
      for (const node of cleanup) { this.ambienceDirections.delete(node as PannerNode); node.disconnect(); }
      if (emitter && --emitter.remaining === 0) {
        emitter.to.disconnect();
        if (emitter.tail) for (const node of emitter.tail) node.disconnect();
      }
    };
  }

  /** One source per recording. Surf keeps its stereo width along the beach, while the
   * stream is a single point at the nearest part of the river. Both start fully faded. */
  private waterLoop(kind: 'river' | 'surf', distance: number) {
    const sound = this.water[kind];
    if (!sound) return;
    const near = kind === 'surf' ? 110 : 64;
    // Keep a little extra range once playing. Crossing the same piece of bank
    // repeatedly should never build and drop a panner every frame.
    if (perfOn('fieldPanning') && distance > near) {
      if (sound.source && distance > near+23) {
        const now = this.context!.currentTime;
        if (kind === 'surf') {
          for (const v of this.surfVoices) v.gain.gain.setTargetAtTime(0,now,.057);
          this.surfVoices = [];
        } else {
          this.riverGain?.gain.setTargetAtTime(0,now,.057);
          this.riverGain = null; this.riverPanner = null;
        }
        sound.source.stop(now+.4); sound.source = undefined;
      }
      return;
    }
    if (sound.source) return;
    const buffer = sound.buffer;
    const context = this.context!, source = context.createBufferSource(), nodes: AudioNode[] = [];
    sound.source = source;
    source.buffer = buffer; source.loop = true; source.loopEnd = sound.loopEnd;
    const split = kind === 'surf' ? context.createChannelSplitter(2) : undefined;
    // Swells in the recording are about 3.7–4.4 s apart. Slow the wash a little
    // towards the visible 4.62 s breakers, keeping the high air in the foam.
    if (kind === 'surf') source.playbackRate.value=.9;
    if (split) { source.connect(split); nodes.push(split); }
    for (let c = 0; c < (split ? 2 : 1); c++) {
      const gain = context.createGain(), pan = context.createPanner();
      gain.gain.value = 0; pan.panningModel = 'HRTF'; pan.rolloffFactor = 0;
      if (split) {
        split.connect(gain, Math.min(c, buffer.numberOfChannels-1));
        this.surfVoices.push({ gain, pan, side: c === 0 ? -1 : 1 });
      } else {
        gain.channelCount = 1; gain.channelCountMode = 'explicit'; source.connect(gain);
        this.riverGain = gain; this.riverPanner = pan;
      }
      gain.connect(pan).connect(this.mix?.outside ?? this.ambienceGroup!); nodes.push(gain, pan);
    }
    this.track(source, nodes); source.start(0, Math.random() * source.loopEnd);
  }

  private spatial(point: Point | undefined, to: AudioNode): AudioNode {
    const context = this.context!;
    if (!point) return to;
    const pan = context.createPanner();
    pan.panningModel = 'HRTF';
    pan.distanceModel = 'inverse';
    pan.refDistance = 5;
    pan.maxDistance = 130;
    pan.rolloffFactor = 0.8;
    pan.positionX.value = point.x;
    pan.positionY.value = point.y;
    pan.positionZ.value = point.z;
    pan.connect(to);
    return pan;
  }

  /** One HRTF per contact. The rescue bell alone has fifteen layers at one position. */
  private emitter(position?: Point, to?: AudioNode) {
    if (!position || !this.master || this.context?.state !== 'running') return { to };
    const pan = this.spatial(position, to ?? this.master);
    return { to: pan, emitter: { to: pan, remaining: 0 } };
  }

  private impact(kind: Impact, level: number, delay: number, sink: { to?: AudioNode; emitter?: Emitter } = {}, rate = 1) {
    const c = this.context;
    if (!c || !this.master || c.state !== 'running') return;
    const source = c.createBufferSource(), gain = c.createGain();
    source.buffer = impactBuffer(c,kind); source.playbackRate.value = rate * (.95 + Math.random()*.1);
    gain.gain.value = level;
    source.connect(gain).connect(sink.to ?? this.master);
    this.track(source,[gain],sink.emitter);
    source.start(c.currentTime+delay);
  }

  private noiseHit(options: {
    duration: number; level: number; frequency: number; endFrequency?: number; grain?: boolean; resonance?: number;
    type?: BiquadFilterType; attack?: number; delay?: number; position?: Point; rate?: number; to?: AudioNode; emitter?: Emitter;
  }): void {
    if (!this.context || !this.noise || !this.master || this.context.state !== 'running') return;
    const context = this.context;
    const at = context.currentTime + (options.delay || 0);
    const source = context.createBufferSource();
    source.buffer = options.grain ? crackleBuffer(context) : this.noise;
    source.loop = !!options.grain;
    source.playbackRate.value = options.rate || 1;
    const filter = context.createBiquadFilter();
    filter.type = options.type || 'lowpass';
    filter.frequency.setValueAtTime(options.frequency, at);
    if (options.endFrequency) filter.frequency.exponentialRampToValueAtTime(options.endFrequency, at+options.duration);
    filter.Q.value = options.resonance ?? .7;
    const envelope = context.createGain();
    contactEnvelope(envelope.gain,at,options.attack ?? .008,options.duration,options.level);
    const to = options.to ?? this.master, outlet = this.spatial(options.position, to);
    source.connect(filter).connect(envelope).connect(outlet);
    if (to === this.breathBus) this.ownBreaths.add(source);
    this.track(source, [filter, envelope, ...(outlet === to ? [] : [outlet])], options.emitter);
    source.start(at, Math.random() * (options.grain ? .45 : 4));
    source.stop(at + options.duration + 0.025);
  }

  private tone(options: {
    frequency: number; endFrequency?: number; duration: number; level: number;
    delay?: number; attack?: number; position?: Point; type?: OscillatorType; to?: AudioNode; emitter?: Emitter;
  }): void {
    if (!this.context || this.context.state !== 'running' || !this.master) return;
    const context = this.context;
    const at = context.currentTime + (options.delay || 0);
    const source = context.createOscillator();
    source.type = options.type || 'sine';
    source.frequency.setValueAtTime(options.frequency, at);
    source.frequency.exponentialRampToValueAtTime(options.endFrequency || options.frequency, at + options.duration);
    const envelope = context.createGain();
    contactEnvelope(envelope.gain,at,options.attack ?? .012,options.duration,options.level);
    const to = options.to ?? this.master, outlet = this.spatial(options.position, to);
    source.connect(envelope).connect(outlet);
    this.track(source, [envelope, ...(outlet === to ? [] : [outlet])], options.emitter);
    source.start(at);
    source.stop(at + options.duration + 0.02);
  }

  /**
   * The player's own breath: an inhale and an exhale of band-passed noise, shaped by game/sim/player/breathing.ts (which decides the
   * timing, the colour of each half and the little differences between breaths). A friend's gasp has a position and bypasses
   * our breath hold. Both halves are scheduled at once and their nodes are dropped when the noise ends.
   */
  private playerBreath(breath:Breath,position?:Point,gasp=false,strength=1){
    if(!this.context||!this.noise||!this.master||this.context.state!=='running')return;
    const c=this.context,now=c.currentTime+.02;
    const sink = this.emitter(position,position ? undefined : this.breathBus ?? undefined);
    if (gasp) {
      // The intake catches at the back of the throat before the longer rush of air.
      this.noiseHit({ duration:.175, level:.094, attack:.021, frequency:427, endFrequency:923, type:'bandpass', ...sink });
      this.noiseHit({ duration:.217, level:.081, attack:.048, frequency:583, endFrequency:1520, type:'bandpass', delay:.048, ...sink });
    }
    for(const part of [breath.inhale,breath.exhale]){
      const start=now+part.delay,end=start+part.duration;
      const source=c.createBufferSource(),high=c.createBiquadFilter(),envelope=c.createGain();
      source.buffer=this.noise;
      const inhale = part === breath.inhale;
      high.type='highpass';high.frequency.value=part.highpass*(inhale?.5:.84);high.Q.value=.5;
      source.connect(high);
      const nodes:AudioNode[]=[high,envelope];
      // Narrow resonances of the throat and mouth, with the brightest air receding
      // behind them. A gasp begins constricted and opens as the chest fills.
      for(const band of [...part.bands,{frequency:inhale ? 461 : 329, q:2.1, gain:1.9}]){
        const filter=c.createBiquadFilter(),gain=c.createGain();
        const throat = band.frequency < 470, airy = band.frequency > 1800;
        filter.type='bandpass';filter.Q.value=band.q*1.6;
        // The colour glides over the breath: an inhale brightens, an exhale sinks as the air runs out.
        const center = band.frequency * (throat ? 1 : .86);
        filter.frequency.setValueAtTime(center*(gasp && inhale ? .69 : 1),start);
        filter.frequency.exponentialRampToValueAtTime(center*part.sweep,end);
        gain.gain.value=band.gain*(airy?.68:1.38)*strength;
        high.connect(filter).connect(gain).connect(envelope);nodes.push(filter,gain);
      }
      envelope.gain.value=0;envelope.gain.setValueCurveAtTime(part.curve,start,part.duration);
      envelope.connect(sink.to ?? this.master);
      if (!position) this.ownBreaths.add(source);
      // The noise buffer is 8 s long; start somewhere in its first five seconds so the segment (at most about two seconds) never runs off the end.
      this.track(source,nodes,sink.emitter);source.start(start,Math.random()*5);source.stop(end+.05);
    }
  }

  private footstep(surface: Surface, speed: number, crouching = false): void {
    if (!this.context || !this.master) return;
    if (surface === 'water') { this.foley('water'); return; }
    this.stepSide *= -1;
    const step = walkerStep(surface, speed, crouching, this.stepTake, this.stepSide);
    this.stepTake = step.take;
    const buffer = this.beds.get(step.name) ?? this.beds.get(step.alternate) ?? this.beds.get(step.fallback);
    if (buffer) {
      const source = this.context.createBufferSource(), gain = this.context.createGain(), pan = this.context.createStereoPanner();
      source.buffer = buffer; source.playbackRate.value = step.rate;
      gain.gain.value = step.level; pan.pan.value = this.stepSide * .11;
      const body = [gain, pan] as AudioNode[];
      if(surface === 'forest' || crouching) {
        const low = this.context.createBiquadFilter();
        low.type = 'lowpass'; low.frequency.value = crouching ? 2950 : 4400; low.Q.value = -.5;
        source.connect(low).connect(gain); body.push(low);
      } else source.connect(gain);
      gain.connect(pan).connect(this.master); this.track(source,body); source.start();
    } else this.noiseHit({ duration:.2, level:.1*step.weight, frequency:830 });
    // The litter brushing a boot, and the low impact conducted through the body as it lands.
    if (surface === 'forest' || surface === 'beach') {
      const soil = surface === 'forest';
      this.noiseHit({duration:.31, level:.059*step.weight, frequency:soil ? 1320 : 2340, endFrequency:soil ? 2420 : 1070, type:'bandpass',delay:.02, attack:.034});
      this.noiseHit({duration:.18, level:.09*step.weight, frequency:475});
      if (soil) this.noiseHit({ duration:.31, level:.36*step.weight, frequency:2600, endFrequency:1190, type:'bandpass',
        grain:true, rate:.76+Math.random()*.42, delay:.032 + Math.random()*.039, attack:.032 });
    }
    if (!crouching) {
      this.tone({frequency:92 + Math.random()*17, endFrequency:48, duration:.105, level:(.017+.022*step.effort)*step.weight, attack:.007});
      if (this.stepSide > 0) this.noiseHit({ duration:.35, level:.031+.045*step.effort, frequency:740, endFrequency:1700, type:'bandpass', delay:.068, attack:.092 });
    }
  }

  /** Nearby friends use the same local materials without moving the listener's left/right step sequence. */
  hikerStep(at: Point, loudness: number, indoors: boolean) {
    const c = this.context;
    if (!c || !this.master || c.state !== 'running') return;
    const ground = indoors ? 'wood' : surfaceAt(at.x,at.z);
    if (ground === 'water') { this.foley('water',at); return; }
    const quiet = loudness < .12;
    const step = walkerStep(ground === 'path' ? 'dirt' : ground, quiet ? .95 : loudness > .3 ? 5.6 : 1.8,
      quiet,this.guestTake,Math.random() < .5 ? 1 : -1);
    this.guestTake = step.take;
    const clip = this.beds.get(step.name) ?? this.beds.get(step.alternate) ?? this.beds.get(step.fallback);
    if (!clip) { this.foley('step',at); return; }
    const source = c.createBufferSource(), gain = c.createGain(), pan = this.spatial(at,this.master);
    source.buffer = clip; source.playbackRate.value = step.rate;
    gain.gain.value = step.level*.83;
    source.connect(gain).connect(pan); this.track(source,[gain,pan]); source.start();
  }

  /** The breath let out in a gasp (a hold run to its limit, or let go winded): one hard breath, as at empty stamina. */
  gasp(position?: Point): void {
    if (!position && this.context) this.gaspAt = this.context.currentTime;
    this.playerBreath(makeBreath(1), position, true);
  }

  /** One short contact at the rescued hiker. Cloth, the pack and a first aid
   * pouch are physical sounds. Only the player waking up hears the close breath. */
  rescueCue(kind: RescueCue, x: number, y: number, z: number, self: boolean): boolean {
    const c=this.context;
    if (!c || !this.master || !this.noise || c.state!=='running') return false;
    const distance=self?0:Math.hypot(x-this.position.x,y-this.position.y,z-this.position.z);
    const work=kind==='unpack'||kind==='unwrap'||kind==='press'||kind==='fasten';
    const reach=kind==='settle'?24:work||kind==='kit'?13:18;
    if (!(distance<reach)) return false;
    const gain=self?1:.87*(1-smoothstep(distance,reach*.68,reach));
    rescueFoley(this.action(this.emitter(self?undefined:{x,y,z})),kind,gain);
    if (kind==='revive' && self) {
      this.caughtUntil=this.impactUntil=this.focusUntil=0;
      this.wasHolding=false;
      this.breathBus?.gain.setTargetAtTime(1,c.currentTime,.032);
      for (const old of this.ownBreaths) old.stop(c.currentTime+.033);
      // A soft intake peaks as the picture opens, then one unhurried exhale.
      const wake=makeBreath(.82);
      this.gaspAt=c.currentTime+Math.max(0,wake.length-1.3);
      this.wakingUntil=c.currentTime+wake.inhale.duration+.24;
      this.playerBreath(wake,undefined,false,.55);
    }
    return true;
  }

  /** Friction and small catches at the hands while a hold is in progress. */
  private handling(kind: Contact, quiet: boolean) {
    const level = quiet ? .48 : 1.65, variation = .91 + .18 * Math.random();
    const rub = (frequency:number, strength:number, duration:number, attack:number, delay=0) =>
      this.noiseHit({ duration, attack, level:strength*level, frequency:frequency*variation, type:'bandpass',delay });
    const knock = (kind:Impact,strength:number,delay=0) => this.impact(kind,strength*level,delay,{},variation);
    switch(kind) {
      case 'touch': rub(935,.057,.18,.018); knock('case',.039); break;
      case 'latch': rub(3410,.09,.079,.003); knock('latch',.103,.018); rub(1730,.076,.092,.008,.069); break;
      case 'cloth': rub(920,.064,.26,.067); rub(3170,.034,.18,.026,.097); break;
      case 'drag': rub(508,.096,.32,.053); rub(2001,.053,.27,.12); break;
      case 'strain': rub(710,.081,.235,.093); rub(1630,.045,.153,.089,.057); break;
      case 'valve': knock('frame',.13); rub(708,.075,.306,.051); rub(3170,.061,.17,.04,.027); break;
      case 'rim': rub(1450,.079,.118,.008); knock('case',.09); knock('latch',.037,.018); break;
    }
  }

  private texture(kind:Texture) {
    const n=((this.lastTexture.get(kind)??-1)+1+Math.floor(Math.random()*2))%3;
    this.lastTexture.set(kind,n);
    return creatureTexture(this.context!,kind,n);
  }

  private action(sink: {to?:AudioNode;emitter?:Emitter}, liquid:Texture='crush'): Action {
    return {
      hit:(kind,level,delay=0,rate=1)=>this.impact(kind,level,delay,sink,rate),
      rub:(frequency,endFrequency,level,duration,attack,delay=0,rate,resonance)=>
        this.noiseHit({frequency,endFrequency,level,duration,attack,delay,rate,resonance,grain:!!rate,type:'bandpass',...sink}),
      thud:(frequency,level,duration,delay=0)=>
        this.tone({frequency,endFrequency:frequency*.43,level,duration,delay,attack:.004,...sink}),
      wet:(level,delay,rate)=>{
        const c=this.context!, src=c.createBufferSource(), gain=c.createGain();
        src.buffer=this.texture(liquid);
        src.playbackRate.value=rate;
        gain.gain.value=level;
        const air=c.createBiquadFilter();air.type='lowpass';air.Q.value=-.8;
        air.frequency.value=liquid==='crush'?2880:1410;
        src.connect(air).connect(gain).connect(sink.to??this.master!);
        this.track(src,[air,gain],sink.emitter);
        src.start(c.currentTime+delay);
      },
      ground:(surface,level,delay,rate)=>{
        const c=this.context!;
        const timber=surface==='wood'||surface==='tree';
        const hard=surface==='stone'||surface==='road'||surface==='rock'||surface==='metal';
        const gravel=surface==='gravel'||surface==='path';
        const n=Math.floor(Math.random()*(hard||!timber&&!gravel?3:10));
        const side=Math.random()<.5?'L':'R';
        const key=timber?'wood'+n:gravel?'gravel'+n:(hard?'Stone':'Sand')+side+(n+1);
        const clip=this.beds.get(key);
        if(!clip)return;
        const src=c.createBufferSource(), gain=c.createGain(), air=c.createBiquadFilter();
        const when=c.currentTime+delay;
        src.buffer=clip; src.playbackRate.value=rate;
        air.type='lowpass';air.frequency.value=hard?3940:gravel?2910:timber?1640:1360;air.Q.value=-.8;
        gain.gain.setValueAtTime(0,when);
        gain.gain.linearRampToValueAtTime(level,when+.021);
        gain.gain.linearRampToValueAtTime(0,when+.29);
        src.connect(air).connect(gain).connect(sink.to??this.master!);
        this.track(src,[air,gain],sink.emitter);
        src.start(when,Math.min(.032,clip.duration*.09));src.stop(when+.31);
      }
    };
  }

  gearCue(kind: GearContact, item?: ItemKind, position?: {x:number;y?:number;z:number}, ground?: Landing): boolean {
    const c=this.context;
    if (!c || !this.master || !this.noise || c.state!=='running') return false;
    const at=position?{x:position.x,y:position.y??this.position.y-1.17,z:position.z}:undefined;
    if (at && Math.hypot(at.x-this.position.x,at.z-this.position.z)>26) return false;
    const p=at??this.position;
    const under=ground??(kind==='dropped' ? this.indoors?'wood':surfaceAt(p.x,p.z) : 'dirt');
    gearContact(this.action(this.emitter(at),'pour'),kind,item,under);
    return true;
  }

  /** One world source per capture contact. The victim's recording turns with
   * the camera. Friends hear it move from the creature to the landing point. */
  capture(name: CaptureContact, position?: Point, occluded = false, side: -1 | 1 = 1, ground?: Landing, strength?: number): boolean {
    const c=this.context, out=this.creatureGroup;
    if (!c || !out || !this.master || !this.noise || c.state!=='running') return false;
    const now=c.currentTime, local=!position;
    const d=position ? Math.hypot(position.x-this.position.x,position.y-this.position.y,position.z-this.position.z) : 0;
    const hearing=captureHearing(name,d,occluded);
    if (!local && !hearing) {
      if (name==='grab' && this.jaws) this.jaws.gain.gain.setTargetAtTime(0,now,.004);
      return false;
    }
    if (name==='grab') {
      // The cry can be delivered before the replicated capture. Give it the
      // same wall and distance as the contact even in that order.
      const jaws=this.mouth();
      jaws.at=now;
      jaws.gain.gain.setTargetAtTime(local?1:hearing?.volume??0,now,.008);
      jaws.filter.frequency.setTargetAtTime(local?18300:hearing?.cutoff??900,now,.018);
    }
    if (local) {
      if (name==='grab') {
        this.caughtUntil=now+CAPTURE.black;
        this.focusUntil=this.caughtUntil;
        for (const source of this.ownBreaths) source.stop(now+.08);
      }
      // The throw can end early against a wall or run long down a slope.
      // Wait for contact before admitting the high forest sounds again.
      if (name==='bite') this.impactUntil=now+CAPTURE.black-CAPTURE.bite;
      if (name==='land'||name==='collision') {
        this.impactUntil=now+.9;
        this.flight?.gain.setTargetAtTime(0,now,.013);
        this.flight=undefined;
      }
    }
    const bus=c.createGain(), tail:AudioNode[]=[];
    if (position && hearing) {
      const filter=c.createBiquadFilter(), pan=this.spatial(position,out);
      bus.gain.value=hearing.volume;
      filter.type='lowpass'; filter.frequency.value=hearing.cutoff; filter.Q.value=-.8;
      bus.connect(filter).connect(pan); tail.push(filter,pan);
    } else {
      const p=capturePan(name,side);
      if (p.from!==p.to) {
        const pan=c.createStereoPanner();
        pan.pan.setValueAtTime(p.from,now); pan.pan.linearRampToValueAtTime(p.to,now+p.seconds);
        bus.connect(pan).connect(out); tail.push(pan);
      } else bus.connect(out);
      if (name==='release') this.flight=bus;
    }
    const sink={ to:bus, emitter:{to:bus,remaining:0,tail} };
    const at=position??this.position;
    const surface=ground??(name==='land' ? local && this.indoors ? 'wood' : surfaceAt(at.x,at.z) : 'forest');
    captureCue(name,this.action(sink),local,surface,strength);
    return true;
  }

  /** The Listener has only one throat. A witness behind a closed wall hears the
   * muffled mouth too, including when a guest receives the cry before the grab. */
  private mouth() {
    if (!this.jaws) {
      const c=this.context!, gain=c.createGain(), filter=c.createBiquadFilter();
      filter.type='lowpass'; filter.frequency.value=18300; filter.Q.value=-.8;
      filter.connect(gain).connect(this.creatureGroup!);
      this.jaws={gain,filter,at:-Infinity};
    }
    return this.jaws;
  }

  /** Cloth, impacts and the contact noise of working on metal, all on the existing user mix. */
  foley(kind: 'pack' | 'pickup' | 'fit' | 'stone' | 'landing' | 'throw' | 'step' | 'door' | 'case' | 'rescue-bell' | 'ladder' | 'water' | 'bicycle', position?: Point, ground?: Landing, strength?: number) {
    const sink = this.emitter(position);
    const tap = (frequency: number, level: number, duration: number, delay = 0) =>
      this.noiseHit({ duration, frequency, level, delay, attack: .003, type: 'bandpass', ...sink });
    const thud = (hz: number, level: number, duration: number, delay = 0) =>
      this.tone({ frequency: hz, endFrequency: hz * .68, duration, level, attack: .003, delay, ...sink });
    const hit = (kind:Impact,level:number,delay=0,rate=1) => this.impact(kind,level,delay,sink,rate);
    const grain = (hz: number, level: number, duration: number, delay: number, rate: number) =>
      this.noiseHit({ frequency: hz, endFrequency: hz*.58, type:'bandpass', level, duration, delay, attack: .038, rate, grain:true, ...sink });
    if (kind === 'case') {
      tap(3310, .18, .095); tap(668, .126, .29, .065); hit('latch',.23,.009);
      grain(2570,.45,.36,.061,.71);
      tap(1910, .155, .095, .38); hit('case',.27,.4);
    } else if (kind === 'rescue-bell') {
      // One spring striker bouncing against a small metal dome. The paired modes
      // beat as the casing rings out, the rebound dies away much faster.
      for (const [delay, level] of [[0, 1], [.112, .63], [.193, .26]]) {
        tap(3030, .13 * level, .071, delay);
        for (const [frequency, duration, gain] of [[803, 2.45, .113], [809, 2.1, .069], [1849, .92, .076], [3281, .36, .038]]) {
          this.tone({ frequency, duration: duration * (.6 + .4 * level), level: gain * level, delay, attack: .002, ...sink });
        }
      }
    } else if (kind === 'ladder') {
      tap(1710, .072, .14); hit('frame',.19,.01,.76); tap(388, .066, .21, .075);
    } else if (kind === 'water') {
      const splash = .83 + Math.random()*.32;
      this.noiseHit({ frequency:387, endFrequency:1470, duration:.39, level:.179*splash, attack:.032, type:'bandpass', ...sink });
      this.noiseHit({ frequency:1840, endFrequency:3840, duration:.42, level:.075*splash, attack:.084, delay:.034, type:'bandpass', ...sink });
      grain(3650,.53,.42,.074,1.08+Math.random()*.36);
      thud(182,.046,.23,.015);
    } else if (kind === 'bicycle') {
      hit('frame',.18); grain(3270,.4,.32,.018,.85); tap(747,.096,.29);
      hit('latch',.085,.098+Math.random()*.035,.91);
    } else if (kind === 'throw' || kind === 'pack') {
      this.noiseHit({frequency:560,endFrequency:1920,duration:.32,level:.12,attack:.083,type:'bandpass',...sink});
      tap(3500, .058, .17, .08);
      if (kind === 'pack') { grain(2860,.42,.25,.081,1.18); hit('latch',.078,.14); hit('case',.12,.19,.81); }
    } else if (kind === 'door') {
      // Latch throws, worn hinges bind, timber meets the stop at the end of the swing.
      tap(3140,.14,.088); hit('latch',.24,.029,.77);
      const speed = .53 + Math.random()*.13;
      grain(1440,.55,.49,.078,speed);
      grain(924,.43,.34,.32,speed*.87);
      this.noiseHit({frequency:435,endFrequency:281,duration:.48,level:.096,attack:.096,type:'bandpass',delay:.082,...sink});
      tap(630,.15,.23,.64); hit('timber',.246,.655,.87);
    } else if (kind === 'landing') {
      if (!this.context || this.context.state!=='running' || !this.master) return;
      const p=position??this.position;
      const floor=ground??(!position && this.indoors?'wood':surfaceAt(p.x,p.z));
      const speed=Math.min(5.3,Math.max(1.05,(strength??4.8)*.58));
      captureCue('land',this.action(sink),false,floor,speed);
    } else if (kind === 'step') {
      tap(630, .13, .27); thud(157,.036,.21);
      tap(2730, .046, .24, .075);
    } else if (kind === 'stone') {
      for (const [delay, level] of [[0, .53], [.121, .32], [.18, .12]]) {
        tap(3250, level*.79, .09, delay); hit('stone',level*1.36,delay,.88+Math.random()*.42);
      }
      grain(1730,.57,.29,.105,.76);
    } else {
      tap(2250, .128, .12); hit('case',.177,0,1.21);
      if (kind === 'pickup') grain(3700,.37,.31,.043,1.04);
      if (kind === 'fit') { tap(3300, .16, .19, .09); hit('frame',.31,.092,.88); }
    }
  }

  /** A small, dry switch sound; safe before the first audio gesture. */
  flashlightClick(position?: Point): void {
    if (!this.context || this.context.state !== 'running') return;
    const sink=this.emitter(position), pressure=.86+Math.random()*.25;
    this.noiseHit({ duration:.046, level:.117*pressure, frequency:2310, type:'bandpass', attack:.003, ...sink });
    this.impact('latch',.14,.005,sink,1.31*pressure);
    this.noiseHit({ duration:.045, level:.092*pressure, frequency:1340, delay:.031+Math.random()*.02, type:'bandpass', attack:.002, ...sink });
  }

  /** Localized spawn cue: HRTF bearing without losing audibility at range. */
  creatureReveal(position: Point): boolean {
    if (!this.context || this.context.state !== 'running' || !this.creatureGroup || !this.revealBuffer) return false;
    this.reveal?.source.stop();
    const source=this.context.createBufferSource(),gain=this.context.createGain();
    const now=this.context.currentTime;
    source.buffer=this.revealBuffer;
    const offset=Math.min(2.65,this.revealBuffer.duration*.25);
    gain.gain.setValueAtTime(0,now);
    gain.gain.linearRampToValueAtTime(.62,now+.22);
    gain.gain.setValueAtTime(.54,now+1.35);
    gain.gain.linearRampToValueAtTime(0,now+3.45);
    const panner=this.context.createPanner();panner.panningModel='HRTF';panner.rolloffFactor=0;panner.channelCount=1;panner.channelCountMode='explicit';
    panner.positionX.value=position.x;panner.positionY.value=position.y;panner.positionZ.value=position.z;
    // The torch can provoke a hiss during this fade. Keep a separate trim
    // so the reaction leaves the original fade and its end time intact.
    const level=this.context.createGain();
    source.connect(gain).connect(level).connect(panner).connect(this.creatureGroup);this.track(source,[gain,level,panner]);
    this.reveal={source,level};source.addEventListener('ended',()=>{if(this.reveal?.source===source)this.reveal=undefined;});
    source.start(now,offset);source.stop(now+3.5);return true;
  }

  private take(group: CreatureSound) {
    const takes=this.samples.get(group);
    if (!takes?.length) return;
    let index = Math.floor(Math.random() * takes.length);
    if (takes.length > 1 && index === this.lastTake.get(group)) index = (index + 1 + Math.floor(Math.random() * (takes.length - 1))) % takes.length;
    this.lastTake.set(group, index);
    return takes[index];
  }

  /**
   * One recorded take of a creature sound, from a point in the world. Takes never repeat back to back and
   * each is played a touch faster or slower, so the animal never makes exactly the same noise twice.
   * `reach` is the distance (m) at which it starts to fall away.
   */
  private sample(group: CreatureSound, position: Point, level: number, reach: number, strike=false): boolean {
    if (!this.context || this.context.state !== 'running' || !this.creatureGroup) return false;
    let clip: AudioBuffer;
    const rattle=strike && this.rattles.length>0;
    if (rattle) {
      this.lastRattle=(this.lastRattle+1)%this.rattles.length;
      clip=this.rattles[this.lastRattle];
    } else if (strike) clip=this.texture('rasp');
    else {
      const take=this.take(group);
      if (!take) return false;
      clip=take;
    }
    const c = this.context, source = c.createBufferSource(), gain = c.createGain(), pan = c.createPanner();
    const now = c.currentTime, shape = this.shapes.get(clip) ?? { offset:0, level:1 };
    // At arm's length it rattles air through the mouth as it grabs. Use the
    // rough sections of the two chittering takes, with a different bite point.
    const rate = rattle ? .64+Math.random()*.19 : strike ? .91 + Math.random() * .13 : group==='screech' ? .742+Math.random()*.082 : .96 + Math.random() * .08;
    const offset=rattle ? .26+Math.random()*.25 : shape.offset;
    const duration = phraseLength(group,clip,offset,rate);
    const until = now + (strike ? Math.min(duration,CAPTURE.gape-.074) : duration);
    source.buffer = clip; source.playbackRate.value = rate;
    const target = level * shape.level * (rattle?1.62:strike?.57:1);
    gain.gain.setValueAtTime(rattle || group==='call'?0:target,now);
    if (group==='call') gain.gain.linearRampToValueAtTime(target,now+.18);
    if (rattle) gain.gain.linearRampToValueAtTime(target,now+.041);
    if (strike && until-now > CAPTURE.hoist) {
      // The lens is caught at .26 s. Let the cry fall away around the hoist
      // so the jaw can open audibly before the second lunge.
      gain.gain.setValueAtTime(target,now+CAPTURE.clutch*.82);
      gain.gain.linearRampToValueAtTime(target*.33,now+CAPTURE.hoist);
    } else if (group==='call') gain.gain.setValueAtTime(target,Math.max(now,until-1.68));
    else gain.gain.setValueAtTime(target,Math.max(now,until-.23));
    gain.gain.linearRampToValueAtTime(0,until);
    pan.panningModel = 'HRTF'; pan.distanceModel = 'inverse'; pan.refDistance = reach; pan.maxDistance = 160; pan.rolloffFactor = 1;
    pan.positionX.value = position.x; pan.positionY.value = position.y; pan.positionZ.value = position.z;
    let output: AudioNode = this.creatureGroup;
    if (strike) {
      const mouth=this.mouth();
      if (now-mouth.at>.8) {
        mouth.gain.gain.setTargetAtTime(1,now,.009);
        mouth.filter.frequency.setTargetAtTime(18300,now,.018);
      }
      output=mouth.filter;
    }
    if (group==='call') {
      // The hollow far call already has the forest tail. Let a brief tear from
      // the hunting voice rise through it, filtered and on the same moving pan
      // so a warning can silence both in one breath.
      const cries=this.samples.get('screech');
      if (cries?.length) {
        const cry=c.createBufferSource(), band=c.createBiquadFilter(), breath=c.createGain();
        cry.buffer=cries[Math.floor(Math.random()*cries.length)];
        const rate=.85+Math.random()*.15;
        cry.playbackRate.setValueAtTime(rate,now+.11);
        cry.playbackRate.linearRampToValueAtTime(rate*1.14,now+.56);
        cry.playbackRate.linearRampToValueAtTime(rate*.76,now+1.94);
        band.type='bandpass'; band.frequency.value=1040; band.Q.value=1.04;
        breath.gain.setValueAtTime(0,now);
        breath.gain.linearRampToValueAtTime(2.1,now+.52);
        breath.gain.linearRampToValueAtTime(1.31,now+1.26);
        breath.gain.exponentialRampToValueAtTime(.015,now+2.6);
        cry.connect(band).connect(breath).connect(gain);
        this.track(cry,[band,breath]);
        cry.start(now+.11);cry.stop(now+2.68);
      }
    }
    if (!strike && group==='screech') {
      // When it rears, soften the shrill upper voice in the original call.
      // The lower throat stays audible through the trees.
      const falloff=c.createBiquadFilter();
      falloff.type='lowpass'; falloff.Q.value=-.8;
      falloff.frequency.value=1580+Math.random()*310;
      source.connect(falloff).connect(gain).connect(pan).connect(output);
      this.track(source,[falloff,gain,pan]);
    } else {
      source.connect(gain).connect(pan).connect(output);
      this.track(source,[gain,pan]);
    }
    if (group !== 'branch' && group !== 'knock_trunk') this.throat.start({source,pan,gain,origin:position,until},now);
    source.start(now,offset);source.stop(until+.01);
    this.onCreatureCue?.(group, position);
    return true;
  }

  /** A long call moves with the body even when the chased player is a guest. */
  followCreature(position: Point | undefined): void {
    if (this.context) this.throat.follow(position,this.context.currentTime);
  }

  /** Soft throat clicks from where it stands: close, unseen, and not trying to be heard. */
  stalkCue(position: Point): boolean {
    if (!this.context || this.context.state !== 'running') return false;
    const now = this.context.currentTime;
    if (now - this.lastStalkCue < 2.8) return false;
    if (!this.sample('clicks', position, .9, 5)) return false;
    this.lastStalkCue = now;
    return true;
  }

  /** It raps on the trunk beside it. */
  knock(position: Point): boolean { return this.sample('knock_trunk', position, .85, 7); }

  /** The roar: the grab at full strength right at the face, quieter when a hunt begins at range. */
  screech(position: Point, intensity = 1): void {
    const d=Math.hypot(position.x-this.position.x,position.y-this.position.y,position.z-this.position.z);
    const strike=intensity>=.95;
    if (strike && !captureHearing('grab',d)) return;
    if(this.context && d<19)
      this.focusUntil=Math.max(this.focusUntil,this.context.currentTime+1.1);
    this.sample('screech', position, .27 + .55 * intensity, 10, strike);
  }

  /** Pinned by the torch. */
  hiss(position: Point): void {
    if(this.context)this.focusUntil=this.context.currentTime+.81;
    if (this.sample('hiss', position, .82, 6) && this.reveal)
      this.reveal.level.gain.setTargetAtTime(.56,this.reveal.level.context.currentTime,.04);
  }

  /** A short intake followed by two hard mouth clicks, timed to leave the reaction window clear. */
  warning(position: Point): void {
    if (!this.context || this.context.state !== 'running' || !this.noise || !this.master) return;
    this.focusUntil = this.context.currentTime + 1.1;
    this.throat.cut(this.context.currentTime,.042);
    this.lastStalkCue = -Infinity;
    const sink = this.emitter(position,this.creatureGroup ?? undefined);
    const teeth = this.samples.get('clicks')?.[0];
    if (teeth && sink.to) {
      // A fragment of its own call precedes the closing jaws. Keep it short enough
      // that the player hears it stop to sample the air before the strike.
      const c=this.context, source=c.createBufferSource(), gain=c.createGain(), now=c.currentTime;
      source.buffer=teeth; source.playbackRate.value=1.27;
      gain.gain.setValueAtTime(.68,now);
      gain.gain.setValueAtTime(.68,now+.186);
      gain.gain.linearRampToValueAtTime(0,now+.266);
      source.connect(gain).connect(sink.to);
      this.track(source,[gain],sink.emitter);source.start(now);source.stop(now+.27);
    }
    this.noiseHit({ duration: .248, level: .234, frequency: 690, endFrequency:1640, type: 'bandpass', attack: .085, ...sink });
    this.noiseHit({ duration: .193, level: .145, frequency: 1920, endFrequency:2740, type: 'bandpass', attack: .1, ...sink });
    this.noiseHit({ duration: .173, level: .73, frequency: 2160, type:'bandpass', grain:true, rate:.73, attack:.041, delay:.055, ...sink });
    for (const delay of [.133, .212]) {
      this.noiseHit({ duration: .087, level: .45, frequency: 3610, attack: .002, ...sink, delay });
      this.impact('jaw',.264,delay,sink,delay<.2?1.12:.9);
    }
    this.onCreatureCue?.('warning', position);
  }

  cue(kind: 'branch' | 'breath' | 'call' | 'lair', position: THREE.Vector3): void {
    if (!this.context || this.context.state !== 'running') return;
    if (kind === 'lair') {
      const now=this.context.currentTime;
      if (now-this.lastLair<8 || !this.creatureGroup) return;
      const plan=lairPlan(Math.hypot(position.x-this.position.x,position.z-this.position.z));
      if (!plan) return;
      const clip=this.take('screech') ?? this.take('call');
      if (!clip) return;
      this.lastLair=now;
      const pan=this.creaturePanner(position);
      pan.rolloffFactor=0;
      const {cry,echo,gain,nodes,until}=lairCry(this.context,clip,pan,plan,now);
      this.track(cry); this.track(echo,nodes);
      this.throat.start({source:echo,pan,gain,origin:position,until},now,true);
      this.hush(.52);
      this.onCreatureCue?.('call',position);
    } else if (kind === 'branch') this.sample('branch', position, 1, 12);
    else if (kind === 'call') {
      // The birds briefly die back after the cry. Let the wind carry on in
      // the gap, then the ordinary proximity hush takes over as it closes.
      const d=Math.hypot(position.x-this.position.x,position.z-this.position.z);
      // A call from the lair can be 320 m away. Give just that distant
      // voice room under the birds without raising the close encounter.
      const reach=33+40*smoothstep(d,65,290);
      if (this.sample('call',position,.192,reach)) this.hush(.84-.29*smoothstep(d,65,125));
    } else {
      const to = this.creatureGroup ?? undefined;
      this.noiseHit({ duration: 2.3, level: 0.055, frequency: 680, type: 'bandpass', attack: 0.65, position, to });
      this.noiseHit({ duration: 2.1, level: 0.017, frequency: 1400, type: 'bandpass', attack: 0.8, position, delay: 0.1, to });
    }
  }

  /**
   * A running engine at a place, as a sound that goes on while it runs: `engine('generator', position, true, 'generator')` to start it
   * (or move it), `engine('generator', position, false)` to stop it. Positional, falling with distance (faintly there at 150 m, gone
   * past 260 m); one looping voice per running engine, started only while within earshot. Safe to call before the audio has started.
   */
  engine(id: string, position: Point, on: boolean, kind: EngineKind = 'generator', rate = 1): void {
    const at = this.engines.get(id);
    if (!on) { if (at?.voice) this.stopEngine(at); this.engines.delete(id); return; }
    if (at && at.kind !== kind && at.voice) this.stopEngine(at);
    if (at) { at.kind = kind; at.rate = rate; Object.assign(at.position, { x: position.x, y: position.y, z: position.z }); }
    else this.engines.set(id, { kind, rate, position: { x: position.x, y: position.y, z: position.z } });
  }
  prepareEngine(kind: EngineKind) {
    if (!this.context || this.disposed || this.engineBuffers.has(kind) || this.rendering.has(kind) ||
        this.workerFailed || !perfOn('machineWorker') || typeof Worker === 'undefined') return;
    const failed = () => {
      this.workerFailed = true; this.rendering.clear(); this.machineWorker?.terminate(); this.machineWorker = undefined;
    };
    try {
      if (!this.machineWorker) {
        const w = this.machineWorker = new Worker(new URL('./engine-worker.ts', import.meta.url), { type: 'module' });
        w.onerror = failed;
        w.onmessage = ({ data }: MessageEvent<{ kind: EngineKind; samples: Float32Array<ArrayBuffer> }>) => {
          if (!this.context || this.disposed) return;
          const b = this.context.createBuffer(1, data.samples.length, this.context.sampleRate);
          b.copyToChannel(data.samples, 0); this.engineBuffers.set(data.kind, b); this.rendering.delete(data.kind);
          if (!this.rendering.size) { w.terminate(); this.machineWorker = undefined; }
        };
      }
      this.rendering.add(kind);
      this.machineWorker.postMessage({ kind, rate: this.context.sampleRate });
    } catch { failed(); }
  }
  private engineBuffer(kind: EngineKind): AudioBuffer | undefined {
    let buffer = this.engineBuffers.get(kind);
    if (!buffer) {
      this.prepareEngine(kind);
      if (this.rendering.has(kind)) return;
      const c = this.context!, data = synthesizeEngine(kind, c.sampleRate);
      buffer = c.createBuffer(1, data.length, c.sampleRate); buffer.copyToChannel(data, 0); this.engineBuffers.set(kind, buffer);
    }
    return buffer;
  }
  private stopEngine(e: { voice?: { source: AudioBufferSourceNode; gain: GainNode } }): void {
    const v = e.voice; e.voice = undefined;
    if (!v || !this.context) return;
    const now = this.context.currentTime;
    v.gain.gain.cancelScheduledValues(now); v.gain.gain.setTargetAtTime(0, now, .1);
    try { v.source.stop(now + .6); } catch { /* already stopped */ }
  }
  private updateEngines(now: number): void {
    const context = this.context;
    if (!context || !this.ambienceGroup) return;
    for (const [kind, pull] of this.pulls) if (now >= pull.voice.end) this.pulls.delete(kind);
    for (const [kind, hold] of this.humHolds) if (now >= hold.until) this.humHolds.delete(kind);
    for (const [id, e] of this.engines) {
      const h = engineHearing(e.kind, Math.hypot(e.position.x - this.position.x, e.position.y - this.position.y, e.position.z - this.position.z));
      if (!h.audible) { if (e.voice) this.stopEngine(e); continue; }
      const hold = this.humHolds.get(e.kind);
      if (hold && !e.voice && Math.hypot(e.position.x - hold.x, e.position.z - hold.z) < 4) continue;
      if (!e.voice) {
        const buffer = this.engineBuffer(e.kind); if (!buffer) continue;
        const source = context.createBufferSource(), gain = context.createGain(), filter = context.createBiquadFilter(), pan = context.createPanner();
        source.buffer = buffer; source.loop = true; gain.gain.value = 0;
        filter.type = 'lowpass'; filter.Q.value = .5; filter.frequency.value = h.lowpass;
        pan.panningModel = 'HRTF'; pan.rolloffFactor = 0; pan.channelCount = 1; pan.channelCountMode = 'explicit';
        source.connect(filter).connect(gain).connect(pan).connect(this.mix?.machinery ?? this.ambienceGroup);
        this.track(source, [filter, gain, pan]);
        source.start(0, Math.random() * buffer.duration);
        e.voice = { source, gain, filter, pan };
      }
      const v = e.voice;
      v.gain.gain.setTargetAtTime(h.gain * engineFlutter(id, this.age), now, .12);
      v.filter.frequency.setTargetAtTime(h.lowpass, now, .15);
      v.source.playbackRate.setTargetAtTime(e.rate * engineRate(id, this.age), now, .25);
      v.pan.positionX.value = e.position.x; v.pan.positionY.value = e.position.y; v.pan.positionZ.value = e.position.z;
    }
  }

  /**
   * One pull of a generator's cord, from the generator at `position` (generator-audio.ts): the rope's zip and the engine turning over,
   * dying out when it does not catch, running up into the engine when it does. A caught pull holds the running hum (engine()) back and
   * lets it in under the last chuffs. Positional, falling with distance like the engine; false if nothing played (audio not running, too far).
   */
  generatorPull(position: Point, caught: boolean, pull = 1, kind: 'generator' | 'outboard' = 'generator'): boolean {
    const c = this.context;
    if (!c || c.state !== 'running' || !this.ambienceGroup || !this.noise) return false;
    const distance = Math.hypot(position.x - this.position.x, position.y - this.position.y, position.z - this.position.z);
    if (distance > 160) return false;
    const plan = kind === 'outboard' ? outboardPull(caught,pull) : pullPlan(caught, pull);
    const pan = c.createPanner(), when = c.currentTime + .02;
    const previous = this.pulls.get(kind);
    if (previous && previous.voice.end > when) {
      // Interrupt an old failed pull when the next tug begins. Hearing a sputter
      // from the last attempt over a successful start sounds like a second engine.
      previous.bus.gain.setTargetAtTime(0,c.currentTime,.009);
      for (const node of previous.voice.sources) node.stop(when+.046);
    }
    pan.panningModel = 'HRTF'; pan.distanceModel = 'inverse'; pan.refDistance = 5; pan.maxDistance = 200; pan.rolloffFactor = .9;
    const bus = c.createGain();
    pan.positionX.value = position.x; pan.positionY.value = position.y; pan.positionZ.value = position.z; pan.connect(bus).connect(this.mix?.machinery ?? this.ambienceGroup);
    const voice = buildPull(c, plan, pan, this.noise, when);
    voice.nodes.push(bus); this.playVoice(voice, pan);
    this.pulls.set(kind,{ voice, bus });
    if (caught && plan.humAt !== undefined) this.humHolds.set(kind,{ x: position.x, y: position.y, z: position.z, until: when + plan.humAt });
    else this.humHolds.delete(kind);
    return true;
  }
  /** A positional panner for one of the creature's own sounds, at `position`, into the creature group. */
  private creaturePanner(position: Point): PannerNode {
    const pan = this.context!.createPanner();
    pan.panningModel = 'HRTF'; pan.distanceModel = 'inverse'; pan.refDistance = 5; pan.maxDistance = 90; pan.rolloffFactor = 1;
    pan.positionX.value = position.x; pan.positionY.value = position.y; pan.positionZ.value = position.z;
    pan.connect(this.creatureGroup!);
    return pan;
  }
  /** Let a built voice go when its last source ends, with its panner. */
  private playVoice(voice: Voice, pan: PannerNode): void {
    voice.sources.forEach((source, i) => this.track(source, i === 0 ? [...voice.nodes, pan] : []));
  }

  /**
   * One footfall of the Listener, from where the foot landed, by the surface under it (creature-steps.ts: the thump of its weight, a
   * claw's strike, the ground's own sound, a scrape when it runs). `leg` is 0 to 7, `speed` its ground speed. False if nothing played
   * (too far, too many voices, audio not running). It is only a sound: it is never a noise the creature itself hears.
   */
  creatureStep(position: Point, leg: number, speed: number, surface: FootSurface, lift = false): boolean {
    const c = this.context;
    if (!c || c.state !== 'running' || !this.creatureGroup || !this.noise) return false;
    const plan = footfallPlan({ surface, speed, leg, lift, distance: Math.hypot(position.x - this.position.x, position.y - this.position.y, position.z - this.position.z) });
    if (!plan) return false;
    // A few hundredths early or late, so feet the gait plants on the same frame are never heard as one.
    const now = c.currentTime + Math.random() * .02;
    if (!(lift ? this.liftPool : this.stepPool).take(now, plan.duration + .03)) return false;
    const pan = this.creaturePanner(position);
    // Keep the quiet gait legible between the swishes, also on open
    // ground where nothing catches. A charge already carries on its own.
    if (!lift) pan.refDistance = 5 + 6*(1-smoothstep(speed,3,8));
    this.playVoice(buildFootfall(c, plan, pan, this.noise, name => this.beds.get(name), now), pan);
    if (!lift) this.onCreatureCue?.('step', position);
    return true;
  }

  /**
   * The legs' brush between the footfalls (creature-steps.ts createBrush), following the creature: call every frame while it is
   * within earshot, including off camera. Only brush leaves in the forest, since bare sand also counts as earth.
   */
  creatureMove(position: Point | null, speed = 0, surface: FootSurface = 'earth', forest = false): void {
    const c = this.context;
    if (!c || c.state !== 'running' || !this.creatureGroup || !this.noise) return;
    const now = c.currentTime;
    if (!position || speed<=.25) {
      if (this.brush && this.brush.moving) {
        this.brush.voice.set(0, surface, now); this.brush.moving = false; this.brush.next = now+.36;
      }
      if (this.brush && perfOn('fieldPanning') && (!position || now >= this.brush.next)) {
        const old = this.brush;
        old.voice.stop(now,()=>old.pan.disconnect()); this.brush = null;
      }
      return;
    }
    if (!this.brush) { const pan = this.creaturePanner(position); this.brush = { voice: createBrush(c, pan, this.noise), pan, next: 0, moving: false }; }
    if (now >= this.nextFoliage && now >= this.focusUntil) {
      const plan = foliagePlan(speed,surface,forest,Math.hypot(position.x-this.position.x,position.z-this.position.z));
      if (plan) {
        this.nextFoliage = now+plan.next;
        this.lastFoliage = (this.lastFoliage+1+Math.floor(Math.random()*(FOLIAGE_TAKES-1)))%FOLIAGE_TAKES;
        // A bent stem springs back where it was struck, even after the legs have moved on.
        const pan=this.creaturePanner(position), source=c.createBufferSource(), gain=c.createGain(), air=c.createBiquadFilter();
        source.buffer=foliageBuffer(c,this.lastFoliage);
        source.playbackRate.value=plan.rate;
        gain.gain.value=plan.level;
        air.type='lowpass'; air.frequency.value=plan.cutoff; air.Q.value=-.8;
        pan.refDistance=12;
        source.connect(air).connect(gain).connect(pan);
        this.track(source,[air,gain,pan]);
        source.start(now);
      }
    }
    const b = this.brush;
    b.pan.positionX.value = position.x; b.pan.positionY.value = position.y; b.pan.positionZ.value = position.z;
    if (!b.moving || now >= b.next) { b.voice.set(speed, surface, now); b.next = now + .06 + Math.random() * .08; b.moving = true; }
  }

  /** A creak of its body, now and then, when it runs (creature-steps.ts). Returns the seconds before the next is due, or undefined if none played. */
  creatureCreak(position: Point, speed: number): number | undefined {
    const plan = creakPlan(speed);
    if (!plan || !this.context || this.context.state !== 'running' || !this.creatureGroup || !this.noise) return undefined;
    const pan = this.creaturePanner(position);
    this.playVoice(buildCreak(this.context, plan, pan, this.noise, this.context.currentTime), pan);
    return plan.next;
  }

  /** It scratches at a shut door: three drags of claws catching on the grain, from the door. */
  creatureScratch(position: Point): void {
    if (!this.context || this.context.state !== 'running' || !this.creatureGroup || !this.noise) return;
    const pan = this.creaturePanner(position);
    this.playVoice(buildScratch(this.context, pan, this.noise, this.context.currentTime), pan);
    this.onCreatureCue?.('scratch', position);
  }

  /** A door forced or a bar broken: the leaf thrown back against the wall, splinters, the boards ringing. */
  doorCrash(position: Point): void {
    if (!this.context || this.context.state !== 'running' || !this.creatureGroup || !this.noise) return;
    const pan = this.creaturePanner(position);
    this.playVoice(buildCrash(this.context, pan, this.noise, this.context.currentTime), pan);
    this.onCreatureCue?.('crash', position);
  }


  update(dt: number, info: ForestAudioFrame): void {
    if (!this.context || this.context.state !== 'running' || this.disposed) return;
    this.age += dt;
    this.position = info.position;
    const context = this.context;
    const now = context.currentTime;
    const listener = context.listener;
    listener.positionX.value = info.position.x;
    listener.positionY.value = info.position.y;
    listener.positionZ.value = info.position.z;
    listener.forwardX.value = info.direction.x;
    listener.forwardY.value = info.direction.y;
    listener.forwardZ.value = info.direction.z;
    listener.upX.value = 0;
    listener.upY.value = 1;
    listener.upZ.value = 0;
    this.ambience(dt, info, now);
    const pressure = info.pressure ?? 0;
    this.indoors = !!info.indoors;
    const escape = this.departure(info,info.position);
    if (escape?.cue && this.noise && this.master) {
      const source = escape.cue==='step' ? undefined : info.gate;
      departureCue(this.action(this.emitter(source)),escape.cue);
    }
    const blackout = Math.max(info.blackout??0,escape?.blackout??0);
    const awake = !escape && blackout < .99 && now>=this.caughtUntil;
    const gallery = info.gate && (info.indoors || info.workId==='exit:gallery') ?
      .46*(1-smoothstep(Math.hypot(info.gate.x-info.position.x,info.gate.z-info.position.z),2.6,6)) : 0;
    this.mix?.update(now, { darkness: info.darkness, hush: this.hushLevel, alpine: this.alpine, pressure, indoors: info.indoors, held: info.breathHeld || now<this.wakingUntil,
      warning: now < this.focusUntil, impact:now<this.impactUntil,blackout,
      tunnel: Math.max(gallery,escape?.tunnel??0), shore:escape?.shore });
    const touch = this.contact(awake ? info.workId : undefined, info.workProgress);
    if (touch) this.handling(touch, !!info.breathHeld && info.workId === 'pickup:cord');
    if (this.wasHolding !== !!info.breathHeld) {
      this.wasHolding = !!info.breathHeld;
      // Kill the already scheduled exhale too. A short hold followed by release must
      // never resume that old exhale over the new one.
      this.breathBus?.gain.setTargetAtTime(this.wasHolding ? 0 : 1, now, .012);
      if (this.wasHolding) {
        for (const source of this.ownBreaths) source.stop(now + .065);
        this.noiseHit({ duration:.15, level:.075, frequency:1630, type:'bandpass', attack:.03 });
        this.noiseHit({ duration:.102, level:.057, frequency:530, type:'bandpass', attack:.025, delay:.057 });
      } else if (now - this.gaspAt > .3 && awake) {
        this.noiseHit({ duration:.42, level:.068, frequency:815, type:'bandpass', attack:.071 });
        this.noiseHit({ duration:.35, level:.034, frequency:1850, type:'bandpass', attack:.035, delay:.041 });
      }
    }
    if (now >= this.nextPulse && awake && (pressure > .17 || info.breathHeld)) {
      const strain = info.breathHeld ? 1 - smoothstep(info.breathLeft ?? 8, 0, 3.5) : 0;
      const stress = Math.min(1, pressure * .76 + (info.breathHeld ? .22 : 0) + strain * .51);
      this.nextPulse = now + .97 - .5 * stress + (Math.random() - .5) * .067;
      for (const delay of [0, .165 - stress*.039]) {
        this.tone({ frequency: delay ? 83 : 98, endFrequency: 37, level: (.027 + .06 * stress) * (delay ? .57 : 1), duration: .174, attack: .012, delay });
        this.noiseHit({ duration: .153, frequency: delay ? 236 : 193, level: .048 + stress*.044, delay });
      }
      if (strain > .45) this.noiseHit({duration:.166, frequency:427, level:.055*strain, attack:.046, delay:.194, type:'bandpass'});
    }
    this.updateEngines(now);
    // Diffuse forest ambience follows translation, but not head rotation. It
    // surrounds the listener anywhere on the map instead of collecting behind them.
    for(const [pan,offset] of this.ambienceDirections){
      pan.positionX.value=info.position.x+offset.x;
      pan.positionY.value=info.position.y+offset.y;
      pan.positionZ.value=info.position.z+offset.z;
    }
    // At arm's length even a rested hiker can hear their own breath. This shapes
    // the local mix only. The simulation owns whether the Listener heard it.
    const breath=this.breathing.update(dt,{stamina:Math.min(info.stamina??1,.5-pressure*.27),winded:info.winded??false});
    if(breath.breath&&!info.breathHeld&&awake&&now-this.gaspAt>1.3)this.playerBreath(breath.breath);
    if (now >= this.waterAt) this.waterPosition(info,now);
    if (info.step !== undefined) {
      if (info.step) this.footstep(info.surface, info.speed, info.crouching);
    } else if (info.speed > 0.08) {
      this.travelled += info.speed * dt;
      if (this.travelled > 0.82 && this.age - this.lastStep > 0.28) {
        this.travelled %= 0.82;
        this.lastStep = this.age;
        this.footstep(info.surface, info.speed, info.crouching);
      }
    } else this.travelled = Math.min(this.travelled, 0.55);
  }

  private waterPosition(info: ForestAudioFrame, now: number) {
    // Even the stream has 120 ms of lag on its panner. It needs no more than
    // 20 updates a second, while footsteps and the Listener run every frame.
    this.waterAt = now + (perfOn('fieldPanning') ? .05 : 0);
    if (this.age < this.planAt && !this.water.river && !this.water.surf) return;
    const { x,z } = info.position, point = streamPoint(x,z);
    const d = WORLD_V2 && (this.age>=this.planAt || this.water.surf) ? coastDistance(x,z) : Infinity;
    if (this.age >= this.planAt) {
      this.planAt = this.age + .5;
      // The bare chute reaches below the tree line, where the island's
      // height-based biome alone would bring back the forest insects.
      this.alpine = WORLD_V2 ? Math.max(biomeAt(x,z).alpine,lairExclusion(x,z)) : 0;
      this.bank?.update({age:this.age,darkness:info.darkness,river:point.distance,shore:Math.abs(d)});
    }
    this.waterLoop('river',point.distance);
    this.waterLoop('surf',Math.abs(d));
    if (this.riverPanner) {
      this.riverPanner.positionX.setTargetAtTime(point.x, now, 0.12);
      this.riverPanner.positionY.setTargetAtTime(waterHeightAt(point.z), now, 0.12);
      this.riverPanner.positionZ.setTargetAtTime(point.z, now, 0.12);
    }
    const river = point.gain * (1 - smoothstep(point.distance,35,55));
    this.riverGain?.gain.setTargetAtTime(river * 1.21, now, 0.5);
    // At the water's edge the wash takes over from the canopy. Ease it in with
    // the same transition as the water rather than cutting the birds in a step.
    this.waterPresence = Math.max(this.riverGain ? Math.sqrt(river) : 0,
      this.surfVoices.length ? 1-smoothstep(Math.abs(d),14,65) : 0);
    if(this.surfVoices.length){
      let nx=coastDistance(x+1,z)-coastDistance(x-1,z),nz=coastDistance(x,z+1)-coastDistance(x,z-1);
      const length=Math.hypot(nx,nz)||1;nx/=length;nz/=length;
      const level=(1-smoothstep(Math.abs(d),12,100))*.29;
      for(const voice of this.surfVoices){
        const sx=x-nx*(d-3)-nz*voice.side*18, sz=z-nz*(d-3)+nx*voice.side*18;
        const crest=level>0?surfAtWaterline(sx,sz,info.elapsed??this.age):0;
        voice.gain.gain.setTargetAtTime(level*(.76+crest*.48),now,.21);
        voice.pan.positionX.setTargetAtTime(sx-nx*10,now,.25);
        voice.pan.positionZ.setTargetAtTime(sz-nz*10,now,.25);
        voice.pan.positionY.setTargetAtTime(SEA_LEVEL+.3,now,.25);
      }
    }
  }

  /** The creature is near: the birds stop. Call every frame it is close, with 0..1; it lets go by itself. */
  hush(level: number): void { this.hushTarget = Math.max(this.hushTarget, Math.min(1, Math.max(0, level))); }

  /**
   * Day and night beds cross over with the light, wind rises and falls in gusts, and no bed is ever heard the same
   * way twice: each starts somewhere at random in its recording and, every minute or two, hands over to the other
   * recording of its kind (again from a random point) through a slow cross-fade.
   */
  private ambience(dt: number, info: ForestAudioFrame, now: number): void {
    const buses = this.buses, context = this.context;
    if (!buses || !context) return;
    for (const group of groups) {
      const current = this.voices[group];
      if (current && this.age < this.swapAt[group]) continue;
      const loaded = AMBIENCE[group].filter(name => this.beds.has(name));
      if (!loaded.length) continue;
      const others = loaded.filter(name => name !== current?.name), name = (others.length ? others : loaded)[Math.floor(Math.random() * (others.length || loaded.length))];
      if (current && name === current.name && group !== 'wind') { this.swapAt[group] = this.age + 30; continue; }   // its partner has not decoded yet
      const buffer = this.beds.get(name)!, source = context.createBufferSource(), gain = context.createGain(), fade = current ? 14 : 4;
      source.buffer = buffer; source.loop = true;
      const trim = name === 'night_2' ? .69 : name === 'day_1' ? .78 : 1;
      gain.gain.setValueAtTime(0, now); gain.gain.linearRampToValueAtTime(trim, now + fade);
      // The beds are diffuse. HRTF on both sides of each recording skewed the bright
      // birds up to 7.8 dB into one ear. Reserve that processing for point sources.
      const split=context.createChannelSplitter(2), nodes:AudioNode[]=[gain,split];
      source.connect(gain).connect(split);
      const bearing=group==='day'?.45:group==='night'?2.6:4.1;
      for(let channel=0;channel<2;channel++){
        const pan=context.createPanner(), angle=bearing+channel*Math.PI;
        pan.panningModel=perfOn('fieldPanning')?'equalpower':'HRTF';pan.rolloffFactor=0;
        this.ambienceDirections.set(pan,{x:Math.sin(angle)*45,y:group==='wind'?18:6,z:Math.cos(angle)*45});
        pan.positionX.value=info.position.x+Math.sin(angle)*45;
        pan.positionY.value=info.position.y+(group==='wind'?18:6);
        pan.positionZ.value=info.position.z+Math.cos(angle)*45;
        split.connect(pan,Math.min(channel,buffer.numberOfChannels-1));pan.connect(buses[group]);nodes.push(pan);
      }
      this.track(source,nodes);
      source.start(now, Math.random() * buffer.duration);
      if (current) { current.gain.gain.cancelScheduledValues(now); current.gain.gain.setValueAtTime(current.gain.gain.value, now); current.gain.gain.linearRampToValueAtTime(0, now + fade); current.source.stop(now + fade + .1); }
      this.voices[group] = { name, source, gain };
      this.swapAt[group] = this.age + 75 + Math.random() * 90;
    }
    this.hushLevel += (this.hushTarget - this.hushLevel) * (1 - Math.exp(-dt / (this.hushTarget > this.hushLevel ? 1.2 : 6)));
    this.hushTarget *= Math.exp(-dt / 3);
    const night = smoothstep(info.darkness, .35, .78), quiet = 1 - this.hushLevel;
    const gust = .55 + Math.sin(this.age * .071) * .2 + Math.sin(this.age * .19 + 2.2) * .13 + Math.sin(this.age * .023 + 1) * .12;
    buses.day.gain.setTargetAtTime((1 - night) * .71 * (1 - this.hushLevel * .9) * (1 - this.waterPresence * .46), now, .6);
    buses.night.gain.setTargetAtTime(night * .7 * (.31 + .69 * quiet * quiet), now, .6);
    buses.wind.gain.setTargetAtTime(.44 * gust * (.75 + .25 * night), now, .8);
    // An owl, far off, on some nights: a stretch of the recording from a random point, then gone.
    if (this.age > this.owlAt) {
      this.owlAt = this.age + 200 + Math.random() * 260;
      const buffer = this.beds.get('owls');
      if (buffer && night > .8 && this.hushLevel < .2 && this.ambienceGroup) {
        const source = context.createBufferSource(), gain = context.createGain(), pan = context.createPanner(), length = 9 + Math.random() * 6, a = Math.random() * Math.PI * 2, d = 70 + Math.random() * 40;
        source.buffer = buffer; pan.panningModel = 'HRTF'; pan.rolloffFactor = 0;
        pan.positionX.value = info.position.x + Math.sin(a) * d; pan.positionY.value = info.position.y + 14; pan.positionZ.value = info.position.z + Math.cos(a) * d;
        gain.gain.setValueAtTime(0, now); gain.gain.linearRampToValueAtTime(.35, now + 1.5); gain.gain.setValueAtTime(.35, now + length - 2); gain.gain.linearRampToValueAtTime(0, now + length);
        source.connect(gain).connect(pan).connect(this.mix?.outside ?? this.ambienceGroup); this.track(source, [gain, pan]);
        source.start(now, Math.random() * Math.max(0, buffer.duration - length), length);
      }
    }
  }

  get outputs() {
    if (this.context && this.master && this.ambienceGroup) return { context: this.context, effects: this.master, ambience: this.mix?.machinery ?? this.ambienceGroup };
  }
  /** The player's volume sliders, in percent. Applies at once (a short ramp, no clicks) if audio is running, otherwise as it starts. */
  setVolumes(v: Pick<Settings, 'masterVolume' | 'ambienceVolume' | 'creatureVolume'>): void {
    this.volume = { master: volumeGain(v.masterVolume), ambience: volumeGain(v.ambienceVolume), creature: volumeGain(v.creatureVolume) };
    const now = this.context?.currentTime ?? 0;
    this.userMaster?.gain.setTargetAtTime(this.volume.master, now, .04);
    this.ambienceGroup?.gain.setTargetAtTime(this.volume.ambience, now, .04);
    this.creatureGroup?.gain.setTargetAtTime(this.volume.creature, now, .04);
  }

  /** The pause menu's Sound page is open: the game is paused but the forest keeps running, so a slider can be heard while it moves. */
  listen(on: boolean): void {
    this.listening = on;
    if (this.context && !this.disposed) void (on ? this.context.resume() : this.context.suspend());
  }

  suspend(): void {
    if (this.listening && document.hasFocus() && !document.hidden) return;   // paused on the Sound page; leaving the window still silences it
    if (this.context?.state === 'running') void this.context.suspend();
  }
  resume(): void { if (this.context?.state === 'suspended' && !this.disposed) void this.context.resume(); }
  dispose(): void {
    this.disposed = true;
    this.flight=undefined; this.jaws=undefined; this.rattles=[];
    this.cancelImpacts?.();
    this.bank?.dispose(); this.bank = undefined; this.mix = undefined;
    this.water = {};
    this.machineWorker?.terminate(); this.rendering.clear();
    for (const source of this.sources) { try { source.stop(); } catch { /* already stopped */ } }
    this.sources.clear(); this.ownBreaths.clear();
    if (this.context) void this.context.close();
    this.context = null;
    this.noise = null; this.engines.clear(); this.engineBuffers.clear(); this.humHolds.clear(); this.pulls.clear();
    this.stepPool.clear(); this.liftPool.clear(); this.brush = null;
    this.userMaster = null; this.ambienceGroup = null; this.creatureGroup = null;
    this.riverPanner = null;this.surfVoices=[];this.samples.clear();this.revealBuffer=null;this.reveal=undefined;this.riverGain=null;this.ambienceDirections.clear();this.buses=null;this.voices={};this.beds.clear();
  }
}
