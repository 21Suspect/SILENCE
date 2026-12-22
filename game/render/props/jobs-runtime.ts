import * as THREE from 'three';
import { createBellAudio } from '../../audio/chapel-bell';
import { createSirenAudio, type Output } from '../../audio/hand-siren';
import { NOISE } from '../../sim/noise/noise-scale';
import { freshJobs, JOBS, jobReady, jobsSounding, sirenState, usedToday, type CaseSite, type JobId } from '../../sim/run/place-jobs';
import { caseSite } from '../../sim/run/field-cases';
import { POI_PLACEMENTS } from '../../sim/world/world-layout';
import type { ObjectiveAction, ObjectiveEvent, ObjectiveState } from '../../sim/objectives/objectives';
import type { SolidCollider } from '../../sim/world/collision';
import type { Interaction } from './interaction';
import type { Pois } from './pois';
import { bellRope, fireFinder, handSiren } from './job-props';

/**
 * The places with a job, in the world (rules: game/sim/run/place-jobs.ts): their three things, the holds that work them, what they
 * sound like and, for the host, the facts the reducer needs (where the toll is heard from, what the finder can see).
 */
/**
 * Where each thing stands in its asset's own frame, checked against the models and world-assets.json: the rope hangs from the
 * chapel's boarded ceiling (3.58) just inside the door, clear of the pews (which end at z 2.7) and of the leaves, which swing out;
 * the siren stands on the water tower's entrance side, clear of its legs (±1.95), braces and outlet pipe; the finder lies on the
 * lookout's own pedestal, the "fire finder" capsule, whose brass top is at 15.4. Tolls are heard from just outside the chapel's
 * front wall, so the Listener runs there and searches rather than laying siege to the building.
 */
export const JOB_SPOTS = {
  rope: { place: 'chapel', x: .32, z: 4.2, floor: .42, ceiling: 3.58 },
  belfry: { x: 0, y: 6.6, z: 4.2 },
  tolls: { x: 0, z: 6.4 },
  siren: { place: 'watertower', x: .4, z: 2.9 },
  finder: { place: 'lookout', x: -.9, y: 15.4, z: .4 },
} as const;
const PROMPT_REACH = 2.4, WIND_EVERY = .6;
const DRAW = { bell: 45, siren: 160, sight: 110 } as const;

export type JobsOptions = {
  scene: THREE.Scene;
  heightAt: (x: number, z: number) => number;
  pois: Pick<Pois, 'seats'>;
  interaction: Pick<Interaction, 'register' | 'progress' | 'focused'>;
  state: () => ObjectiveState;
  dispatch: (action: ObjectiveAction) => ObjectiveEvent[];
  setState: (state: ObjectiveState) => void;
  me: string;
  /** Winding is loud: it goes into the one noise stream like a footstep. */
  noise: (event: Extract<ObjectiveEvent, { type: 'noise' }>) => void;
  /** The siren as a running source the Listener goes to and stays at (the engine's machines). */
  onMachine?: (id: string, at: { x: number; y: number; z: number } | undefined, kind: 'siren') => unknown;
  audio: () => Output | undefined;
  /** Where the Listener is abroad, on the host; undefined while it sleeps. */
  listener?: () => { x: number; z: number } | undefined;
};

export function createPlaceJobs(o: JobsOptions) {
  const root = new THREE.Group(); root.name = 'Places with a job'; o.scene.add(root);
  const seats = new Map(o.pois.seats().map(s => [s.id, s]));
  /** A point of an asset's frame in the world, seated and tilted as the asset is drawn. */
  const frame = (id: string) => {
    const seat = seats.get(id);
    if (!seat) return;
    const s = seat.placement.scale ?? 1, yaw = seat.quaternion ?? new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, seat.placement.yaw);
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(seat.placement.x, seat.ground, seat.placement.z), yaw, new THREE.Vector3(s, s, s));
    return { seat, yaw, at: (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(matrix) };
  };
  const solids: SolidCollider[] = [], unregister: (() => void)[] = [], shown: { object: THREE.Object3D; at: THREE.Vector3; draw: number }[] = [];
  const stand = (object: THREE.Object3D, at: THREE.Vector3, draw: number) => { root.add(object); shown.push({ object, at, draw }); };

  const state = () => o.state();
  const ready = (id: JobId) => jobReady(state().jobs, id, state().clock);
  const prompt = (id: JobId, position: THREE.Vector3, verb: string, spent: () => string, action: 'ring-bell' | 'wind-siren' | 'sight-finder') => {
    unregister.push(o.interaction.register({
      id: `job:${id}`, position, range: PROMPT_REACH, keyOnly: true,
      label: () => ready(id) ? verb : spent(), enabled: () => true,
      work: () => ready(id) ? { seconds: JOBS[id].hold, verb } : undefined,
      activate: () => { if (ready(id)) o.dispatch({ type: action, player: o.me }); },
    }));
  };

  // --- the bell rope ----------------------------------------------------------------------------
  const chapel = frame(JOB_SPOTS.rope.place), bellAudio = createBellAudio();
  let rope: ReturnType<typeof bellRope> | undefined, belfry: THREE.Vector3 | undefined, tollsAt: THREE.Vector3 | undefined;
  if (chapel) {
    const spot = JOB_SPOTS.rope;
    rope = bellRope(spot.floor, spot.ceiling);
    rope.root.position.copy(chapel.at(spot.x, 0, spot.z));
    belfry = chapel.at(JOB_SPOTS.belfry.x, JOB_SPOTS.belfry.y, JOB_SPOTS.belfry.z);
    tollsAt = chapel.at(JOB_SPOTS.tolls.x, 0, JOB_SPOTS.tolls.z);
    stand(rope.root, rope.root.position, DRAW.bell);
    prompt('bell', chapel.at(spot.x, rope.hold, spot.z), 'ring the bell', () => 'The bell has rung today', 'ring-bell');
  }

  // --- the siren --------------------------------------------------------------------------------
  const tower = frame(JOB_SPOTS.siren.place), sirenAudio = createSirenAudio();
  let siren: ReturnType<typeof handSiren> | undefined, sirenAt: THREE.Vector3 | undefined, crankAt: THREE.Vector3 | undefined;
  if (tower) {
    const spot = JOB_SPOTS.siren, p = tower.at(spot.x, 0, spot.z), ground = o.heightAt(p.x, p.z);
    siren = handSiren();
    siren.root.position.set(p.x, ground, p.z);
    siren.root.rotation.y = tower.seat.placement.yaw;
    siren.root.updateMatrixWorld(true);
    sirenAt = new THREE.Vector3(p.x, ground + 1.2, p.z);
    crankAt = siren.root.localToWorld(new THREE.Vector3(...siren.hold));
    // Only the post stops a body; the drum above it must not hide the crank from someone behind it.
    solids.push({ kind: 'capsule', ax: p.x, az: p.z, bx: p.x, bz: p.z, radius: .17, minY: ground - .1, maxY: ground + 1.02, tag: 'hand siren' });
    stand(siren.root, siren.root.position, DRAW.siren);
    prompt('siren', crankAt, 'wind the siren', () => {
      const s = sirenState(state().jobs, state().clock);
      return !s ? 'The siren has sounded today' : s.wailing ? 'The siren is wailing' : 'The siren is wound';
    }, 'wind-siren');
  }

  // --- the fire finder --------------------------------------------------------------------------
  const lookout = frame(JOB_SPOTS.finder.place);
  let finder: ReturnType<typeof fireFinder> | undefined, finderAt: THREE.Vector3 | undefined;
  if (lookout) {
    const spot = JOB_SPOTS.finder;
    finder = fireFinder();
    finderAt = lookout.at(spot.x, spot.y, spot.z);
    // The map is turned to the world's north whichever way the tower stands.
    finder.root.position.copy(finderAt);
    stand(finder.root, finderAt, DRAW.sight);
    prompt('sight', finderAt.clone().setY(finderAt.y + finder.hold[1]), 'sight along the fire finder', () => 'You have looked from here today', 'sight-finder');
  }
  const sites: CaseSite[] = POI_PLACEMENTS.flatMap(p => { const s = caseSite(p); return s ? [{ id: s.id, x: s.x, z: s.z }] : []; });

  // --- each frame -------------------------------------------------------------------------------
  const REST = .7, SWEEP = 2.5;
  let heardBell: number | undefined, sourced = false, windIn = 0, bellClock: number | undefined, drop = 0;
  if (finder) finder.alidade.rotation.y = REST;
  const listener = new THREE.Vector3();

  function update(dt: number, camera: THREE.Vector3, running: boolean) {
    const s = state(), jobs = s.jobs, clock = s.clock, step = running ? dt : 0;
    let changed = false;
    for (const prop of shown) {
      const visible = prop.at.distanceToSquared(camera) < prop.draw * prop.draw;
      if (prop.object.visible !== visible) { prop.object.visible = visible; changed = true; }
    }
    listener.copy(camera);
    const progress = o.interaction.progress, held = progress > 0 ? o.interaction.focused?.id : undefined, out = o.audio();

    // The bell: heard from the moment the run says the rope was pulled, so a late joiner hears the rest.
    const rung = jobs?.used.bell;
    if (rung === undefined) { heardBell = undefined; bellClock = undefined; bellAudio.stop(); }
    else if (rung !== heardBell && out && belfry) {
      heardBell = rung;
      bellAudio.ring(out, belfry, listener, (clock - rung) * 60, JOBS.bell.tolls, JOBS.bell.gap);
    }
    if (belfry) bellAudio.update(belfry, listener);
    // The run's clock steps twice a second; the rope glides between.
    const since = rung === undefined ? -1 : (clock - rung) * 60;
    bellClock = since < 0 || since > (JOBS.bell.tolls - 1) * JOBS.bell.gap + 1 ? undefined
      : bellClock === undefined || Math.abs(bellClock - since) > .8 ? since : bellClock + step;
    if (rope) {
      const pulled = held === 'job:bell' ? progress * .34
        : bellClock !== undefined && bellClock < (JOBS.bell.tolls - .5) * JOBS.bell.gap ? .17 * (1 + Math.cos(Math.PI * 2 * bellClock / JOBS.bell.gap)) : 0;
      const next = drop + (pulled - drop) * Math.min(1, dt * 12);
      if (Math.abs(next - drop) > 1e-5) rope.pose(drop = next);
    }

    // The siren: the crank winds it, the spring turns it slowly back as it lets go.
    const wound = sirenState(jobs, clock);
    if (sirenAt) {
      sirenAudio.update(out, sirenAt, listener, wound ? wound.seconds - JOBS.siren.delay : undefined, step);
      const wailing = !!wound?.wailing;
      if (wailing !== sourced) { sourced = wailing; o.onMachine?.('siren', wailing ? sirenAt : undefined, 'siren'); }
    }
    if (siren && crankAt && sirenAt) {
      if (held === 'job:siren' && running) {
        siren.crank.rotation.x += dt * 6.5;
        if ((windIn -= dt) <= 0) {
          windIn = WIND_EVERY;
          o.noise({ type: 'noise', loudness: NOISE.sirenWind, source: 'siren-wind', x: sirenAt.x, z: sirenAt.z });
          sirenAudio.ratchet(out, crankAt, listener, 4);
        }
      } else {
        windIn = 0;
        if (wound?.wailing) siren.crank.rotation.x -= step * 1.4;
      }
    }

    // The alidade swings as the hiker sights along it, and stays where the looking ended.
    if (finder) {
      const to = held === 'job:sight' ? REST + progress * SWEEP : usedToday(jobs, 'sight', clock) ? REST + SWEEP : REST;
      finder.alidade.rotation.y += (to - finder.alidade.rotation.y) * Math.min(1, dt * 8);
    }
    return changed;
  }

  return {
    solids,
    update,
    /** Whether anything here is counting down or sounding: the run's clock then keeps real time. */
    get busy() { return jobsSounding(state().jobs, state().clock); },
    /** The host fills in what only the world knows before the reducer decides. */
    complete(action: ObjectiveAction): ObjectiveAction {
      if (action.type === 'ring-bell') return { ...action, ...(tollsAt ? { at: { x: tollsAt.x, z: tollsAt.z } } : {}) };
      if (action.type === 'sight-finder' && finderAt) {
        const at = o.listener?.();
        return { ...action, from: { x: finderAt.x, z: finderAt.z }, sites, ...(at ? { listener: { x: at.x, z: at.z } } : {}) };
      }
      return action;
    },
    /** Another hiker's crank, heard from where they stand at it. */
    windHeard() { if (crankAt) sirenAudio.ratchet(o.audio(), crankAt, listener, 4); },
    /** The cases seen from the lookout and not yet opened, for the paper map. Never what is in them. */
    marks() {
      const s = state();
      return (s.jobs?.seen ?? []).filter(id => !s.searched?.includes(id)).flatMap(id => sites.filter(q => q.id === id));
    },
    reset() { heardBell = undefined; bellClock = undefined; windIn = 0; bellAudio.stop(); sirenAudio.stop(); if (sourced) { sourced = false; o.onMachine?.('siren', undefined, 'siren'); } },
    /** For review (window.__WORLD__.jobs): each job without walking there or holding, and a way to make them ready again. */
    debug: {
      get state() { return state().jobs ?? freshJobs(); },
      ring: () => o.dispatch({ type: 'ring-bell', player: o.me }),
      wind: () => o.dispatch({ type: 'wind-siren', player: o.me }),
      sight: () => o.dispatch({ type: 'sight-finder', player: o.me }),
      /** Everything ready again, as after a dawn; the marks stay unless `forget`. */
      reset(forget = false) {
        const s = state();
        o.setState({ ...s, jobs: { ...freshJobs(), seen: forget ? [] : s.jobs?.seen ?? [] } });
      },
      spots: () => ({ bell: chapel?.at(JOB_SPOTS.rope.x, JOB_SPOTS.rope.floor, JOB_SPOTS.rope.z - 1.2), siren: tower?.at(JOB_SPOTS.siren.x + 1.4, 0, JOB_SPOTS.siren.z + .9), sight: lookout?.at(JOB_SPOTS.finder.x, 14.4, JOB_SPOTS.finder.z + 1.3) }),
    },
    dispose() {
      unregister.forEach(u => u());
      if (sourced) o.onMachine?.('siren', undefined, 'siren');
      bellAudio.dispose(); sirenAudio.dispose();
      o.scene.remove(root);
      const materials = new Set<THREE.Material>();
      root.traverse(x => { if (x instanceof THREE.Mesh) { x.geometry.dispose(); materials.add(x.material as THREE.Material); } });
      materials.forEach(m => m.dispose());
    },
  };
}
export type PlaceJobsRuntime = ReturnType<typeof createPlaceJobs>;

/** The field note a hiker reads after one of these, or undefined. */
export function jobNote(e: ObjectiveEvent, me: string): { text: string; seconds: number } | undefined {
  if (e.type === 'siren-wound') return { text: 'The siren is wound · it sounds in twelve seconds', seconds: 3.5 };
  if (e.type !== 'sighted' || e.player !== me) return;
  const n = e.found.length, cases = !n ? 'No new tool cases in sight' : `${['One tool case', 'Two tool cases', 'Three tool cases'][n - 1]} · marked on the map`;
  return { text: e.report ? `${cases}\nSomething moves · ${e.report.bearing}, ${e.report.range}` : cases, seconds: e.report ? 6 : 4 };
}
