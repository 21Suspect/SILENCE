import * as THREE from 'three';
import { perfOn } from '../../core/perf-flags';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { POI_PLACEMENTS, LANDING_PAD } from '../../sim/world/world-layout';
import { initialState, applyAction, canCallRescue, firstEmptySlot, insertedFuses, FUSE_SLOTS, carries, generatorHours, GENERATOR_FUEL_HOURS, pullReady, hasRoomFor, isHeavy, hasPack, type ObjectiveState, type ObjectiveAction, type ObjectiveEvent, type ItemKind, type Slot } from '../../sim/objectives/objectives';
import { generatorPrompt, generatorTakesCan, fuseBoxPrompt, radioPrompt } from '../../sim/objectives/objective-text';
import worldAssets from '../../data/world-assets.json';
import type { Interaction } from './interaction';
import { patchInterior } from './prop-materials';
import { gearFallback } from './gear-fallback';
import { patchHandSpill } from './hand-spill';
import type { Pois } from './pois';
import { glowTexture } from './glow';
import { CASE_BED, caseLid, firstAidPouch, salvageCase, salvageModel } from './salvage-models';
import { caseSite, caseCrew, inClosedCase, type CaseId } from '../../sim/run/field-cases';
import { kitSites } from '../../sim/run/first-aid';
import { GEAR } from '../../sim/objectives/guide';
import { createCarryingHand } from './hand-pose';
import type { RepairPart } from '../../sim/objectives/objectives';

export type FirstAidOptions = {
  active: () => boolean;
  claimed: (site: CaseId) => boolean;
  take: (site: CaseId) => void;
};

export type ObjectivesRuntimeOptions = {
  scene: THREE.Scene; camera: THREE.PerspectiveCamera; heightAt: (x: number, z: number) => number;
  pois: Pick<Pois, 'hook' | 'object'>; interaction: Pick<Interaction, 'register'> & Partial<Pick<Interaction, 'dropPoint'>>;
  waterAt?: (x: number, z: number) => number | undefined;
  placements?: readonly { id: string; asset: string; x: number; z: number; yaw?: number }[];
  /** Who "I" am in the action log. A multiplayer host would hand each client its own. */
  localPlayer?: string;
  firstAid?: FirstAidOptions;
  load?: (url: string) => Promise<{ scene: THREE.Object3D }>;
  /** The run's starting state: the seed's parts (initialState(partsToItems(placeParts(...)))). Default: the old fixed five. Called again by reset(). */
  newState?: () => ObjectiveState;
  /** The draw for each pull of the generator's cord, in [0, 1) (default Math.random); a test hands in its own. */
  random?: () => number;
  boat?: { x: number; z: number };
  crouch?: { held(): boolean; label(): string };
  /** A guest submits actions to the host. The next accepted snapshot updates the pickups. */
  submit?: (action: ObjectiveAction) => boolean;
  /** The host fills in facts from the world before the reducer decides (where the Listener is, what the finder sees). */
  complete?: (action: ObjectiveAction) => ObjectiveAction;
};

const MODEL_URL: Partial<Record<ItemKind, string>> = { fuse: '/world/fuse.glb', jerry: '/world/jerrycan.glb', backpack: '/world/backpack.glb', bulbs: '/world/bulbs.glb', cable: '/world/cable_coil.glb' };
/** The two icon renderers under tools/assets/ui use the actual pickups. */
export const ITEM_NAME = GEAR;
export const ITEM_ICON: Record<ItemKind, string> = {
  fuse: '/ui/items/fuse.png', jerry: '/ui/items/jerry.png', backpack: '/ui/items/backpack.png',
  bulbs: '/ui/items/bulbs.webp', cable: '/ui/items/cable.webp', belt: '/ui/items/belt.webp',
  wheel: '/ui/items/wheel.webp', patch: '/ui/items/patch.webp', cord: '/ui/items/cord.webp',
};
const GLOW = /glow/i;

/**
 * Wires the pure reducer in objectives.ts to the world: pickups sit at the hooks the assets provide,
 * stations register their prompts, and a running generator lights the hut window, blinks the mast
 * beacon. Remote players would feed `dispatch` too; local input is just one more caller.
 */
export function createObjectivesRuntime(o: ObjectivesRuntimeOptions) {
  const me = o.localPlayer ?? 'local', placements = o.placements ?? POI_PLACEMENTS;
  const fresh = o.newState ?? (() => initialState());
  let state = fresh(), shadowsDirty = false, glowApplied: boolean | undefined, disposed = false, clockNow = 0, seconds = 0, lastPull: number | undefined;
  const draw = o.random ?? Math.random;
  const listeners = new Set<(e: ObjectiveEvent) => void>(), warned = new Set<string>(), missing: string[] = [];
  const disposers: (() => void)[] = [];
  const root = new THREE.Group(); root.name = 'Objective pickups'; o.scene.add(root);
  const hand = createCarryingHand(o.scene, o.camera);

  const hookOf = (asset: string, name: string) => { const p = placements.find(q => q.asset === asset); return p ? o.pois.hook(p.id, name) : undefined; };
  const need = (asset: string, name: string) => { const v = hookOf(asset, name); if (!v) missing.push(`${asset}.${name}`); return v; };

  // --- pickups ----------------------------------------------------------------------------------
  const geometries: THREE.BufferGeometry[] = [], materials: THREE.Material[] = [];
  const placeholders = new Map<ItemKind, THREE.Group>();
  const placeholder = (kind: ItemKind) => {
    const cached = placeholders.get(kind);
    if (cached) return cached.clone(true);
    const group = new THREE.Group(), mesh = gearFallback(kind);
    patchHandSpill(o.scene,mesh.material);
    geometries.push(mesh.geometry); materials.push(mesh.material);
    group.add(mesh); placeholders.set(kind,group);
    return group;
  };
  const models = new Map<string, Promise<THREE.Object3D | undefined>>(), loadedModels: THREE.Object3D[] = [];
  let loader: GLTFLoader | undefined;
  const model = (url: string) => {
    let p = models.get(url);
    if (!p) {
      p = Promise.resolve().then(() => o.load ? o.load(url) : (loader ??= new GLTFLoader()).loadAsync(url)).then(g => {
        if (disposed) return undefined;
        g.scene.traverse(x => {
          if (!(x instanceof THREE.Mesh)) return;
          x.castShadow = true; x.receiveShadow = true;
          // Indoors (the cabin), a pickup takes the room's light, not the open sky's.
          for (const m of Array.isArray(x.material) ? x.material : [x.material]) if (m instanceof THREE.MeshStandardMaterial) {
            patchInterior(m); patchHandSpill(o.scene,m);
          }
        });
        loadedModels.push(g.scene); return g.scene;
      }, () => { if (!warned.has(url)) { warned.add(url); console.warn(`SILENCE: ${url} could not load; the placeholder stays.`); } return undefined; });
      models.set(url, p);
    }
    return p;
  };

  type Pickup = { id: string; kind: ItemKind; home: THREE.Vector3; position: THREE.Vector3; group: THREE.Group; yaw: number };
  const pickups = new Map<string, Pickup>();
  let index = 0;
  /**
   * Where an item lies at the start: on the prop hook the seed gave it (by the place's id), else on the ground at its x/z (the seed's
   * offset beside the place), else, for the old fixed items, on the first placement of its asset that has the hook.
   */
  const homeOf = (item: ObjectiveState['items'][string]): THREE.Vector3 | undefined => {
    if (item.poiId !== undefined) {
      const hooked = item.hook !== undefined ? o.pois.hook(item.poiId, item.hook) : undefined;
      if (hooked) return hooked;
      if (item.at) return new THREE.Vector3(item.at.x, item.at.y ?? o.heightAt(item.at.x, item.at.z), item.at.z);
      // The hook is missing (a model still being built): beside the place rather than nowhere, so the part can still be found.
      missing.push(`${item.poiId}.${item.hook ?? 'ground'}`);
      const place = placements.find(q => q.id === item.poiId);
      return place ? new THREE.Vector3(place.x + 2.5, o.heightAt(place.x + 2.5, place.z + 2.5), place.z + 2.5) : undefined;
    }
    return need(item.poi, item.kind === 'jerry' ? 'jerrycan' : item.kind);
  };
  /** A yaw per seeded part from its id, so every client lays the same things the same way and none lie in a row. */
  const yawOf = (id: string, seeded: boolean, fallback: number) => {
    if (!seeded) return fallback;
    let h = 2166136261; for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
    return (h >>> 0) / 4294967296 * Math.PI * 2;
  };
  const cases = new Map<CaseId, { lid: THREE.Mesh; at: THREE.Vector3; open: boolean; angle: number }>();
  const aidUpdates: (() => void)[] = [];
  const aid = o.firstAid, sites = aid ? kitSites(state.items) : [];
  if (sites.length || Object.values(state.items).some(i => i.inCase)) {
    const body = salvageCase(), plain = caseLid(), alarm = caseLid(true);
    for (const mesh of [body, plain, alarm]) { geometries.push(mesh.geometry); materials.push(mesh.material); }
    const pouch = sites.length ? firstAidPouch() : undefined;
    if (pouch) { geometries.push(pouch.geometry); materials.push(pouch.material); }
    for (const p of placements) {
      const site = caseSite(p); if (!site) continue;
      const { id, yaw, x, z } = site;
      const holder = body.clone(), lid = (Object.values(state.items).some(i => i.inCase === id && i.bell) ? alarm : plain).clone();
      const ground = o.heightAt(x, z), at = new THREE.Vector3(x, ground + .269, z);
      holder.position.set(x, ground, z); holder.rotation.y = yaw;
      holder.name = 'Tool case • ' + id;
      lid.position.set(0, .246, -.21); lid.rotation.x = Math.PI / 2;
      holder.add(lid); root.add(holder);
      const c = { lid, at, open: false, angle: 0 };
      cases.set(id, c);
      disposers.push(o.interaction.register({
        id: 'case:' + id, position: at, range: 2.45, label: 'Search tool case',
        enabled: () => !c.open, work: () => ({ seconds: 1.1, verb: 'search tool case · ' + caseCrew(id) }),
        activate: () => dispatch({ type: 'search', player: me, site: id }),
      }));
      if (aid && pouch && sites.includes(id)) {
        const supply = pouch.clone();
        supply.position.y = CASE_BED; supply.rotation.y = .094; supply.visible = false;
        holder.add(supply);
        const enabled = () => c.open && state.phase !== 'escaped' && aid.active() && !aid.claimed(id);
        // The crew can change independently of the objective snapshot. Only the
        // host's claim removes the kit, so a refused pickup remains available.
        const refresh = () => {
          const visible = enabled();
          if (supply.visible !== visible) { supply.visible = visible; shadowsDirty = true; }
        };
        aidUpdates.push(refresh);
        disposers.push(o.interaction.register({
          id: 'aid:' + id, position: new THREE.Vector3(x, ground + CASE_BED + .052, z), range: 2.45,
          label: 'Left click to take the first-aid pouch', enabled,
          activate: () => { if (enabled()) { aid.take(id); refresh(); } },
        }));
      }
    }
  }
  for (const [id, item] of Object.entries(state.items)) {
    const home = homeOf(item); if (!home) continue;
    const url = MODEL_URL[item.kind];
    const group = new THREE.Group(); group.name = `Pickup ${id}`; root.add(group);
    if (url) group.add(placeholder(item.kind));
    else {
      const mesh = salvageModel(item.kind as RepairPart);
      patchHandSpill(o.scene,mesh.material);
      geometries.push(mesh.geometry); materials.push(mesh.material); group.add(mesh);
      if (item.inCase && cases.has(item.inCase)) home.y += CASE_BED;
    }
    // Deterministic, so every client lays the same things the same way.
    const pickup: Pickup = { id, kind: item.kind, home, position: home.clone(), group, yaw: yawOf(id, item.poiId !== undefined, (index++ * 2.399) % (Math.PI * 2)) };
    pickups.set(id, pickup);
    if (url) void model(url).then(scene => {
      if (!scene || disposed) return;
      const scan = scene.clone(true);
      // The player may already be carrying the stand-in when its scan arrives.
      if (state.items[id]?.status !== 'world') scan.traverse(x => { if (x instanceof THREE.Mesh) x.castShadow = false; });
      group.clear(); group.add(scan);
    });
    disposers.push(o.interaction.register({
      id: `pickup:${id}`, position: pickup.position, range: 2.6,
      work: () => {
        if (!state.items[id]?.bell || !hasRoomFor(state, me, item.kind)) return;
        const crouch = o.crouch?.label() ?? 'Crouch';
        return o.crouch?.held() ? { verb: `take the cord quietly\nStay crouched until the cord comes free`, seconds: 2.7 } :
          { verb: `take the starter cord · rings the bell\nCrouch first with ${crouch} to muffle the bell`, seconds: .85 };
      },
      // A heavy thing (a jerry can) needs the hands: a free pack slot is no room for it (the reducer refuses 'hands-full').
      label: () => item.kind === 'backpack' ? 'Left click to take the backpack' : hasRoomFor(state, me, item.kind) ? 'Left click to pick up ' + ITEM_NAME[item.kind].toLowerCase() :
        ITEM_NAME[item.kind] + (!isHeavy(item.kind) && hasPack(state, me) ? ' · Backpack full' : ' · Hands full'),
      enabled: () => state.items[id]?.status === 'world' && !inClosedCase(state.items[id], state.searched) &&
        !(item.kind === 'backpack' && hasPack(state, me)),
      activate: () => { dispatch({ type: 'pickup', player: me, item: id, ...(state.items[id]?.bell && o.crouch?.held() ? { quiet: true } : {}) }); },
    }));
  }

  // --- stations ---------------------------------------------------------------------------------
  const cord = need('generator', 'pullcord'), fusebox = need('hut', 'fusebox'), radio = need('hut', 'radio'), beaconAt = need('mast', 'beacon'), windowAt = hookOf('hut', 'window');
  // The can or a fuse may be in hand or in the backpack: the reducer takes it from either.
  // A can goes in when there is room for it; while it runs, a nearly dry generator is refuelled rather than switched off (the can is in hand to be used).
  const refuels = () => generatorTakesCan(state, carries(state, me, 'jerry'));
  if (cord) disposers.push(o.interaction.register({
    id: 'generator:cord', position: cord, range: 2.6,
    // The prompt says what a click does and how much fuel is left (the gauge on the model, when it has one, shows the same).
    label: () => {
      const pour = refuels();
      if (!pour && !state.generator.running && !pullReady(lastPull, seconds)) return 'Starter rewinding';
      return generatorPrompt(state, pour);
    },
    // Clicking an empty one is allowed: a dry pull that goes nowhere is how the player learns it wants fuel.
    // Switching off stays possible after the call; starting it again does not (nothing left to power).
    enabled: () => state.generator.running || state.phase !== 'signalSent',
    activate: () => {
      if (refuels()) { dispatch({ type: 'refuel', player: me }); return; }
      if (state.generator.running) { dispatch({ type: 'stop-generator', player: me }); return; }
      // A deliberate tug: the cord has to wind back before the next pull. A pull that was refused (no fuel) does not start the wait.
      if (!pullReady(lastPull, seconds)) return;
      // Start winding on the input frame, even when a guest has to wait for
      // the host's decision. A dry attempt must not delay refuelling.
      if (generatorHours(state) > 0) lastPull = seconds;
      dispatch({ type: 'pull-start', player: me, roll: draw() });
    },
  }));
  if (fusebox) disposers.push(o.interaction.register({
    id: 'hut:fusebox', position: fusebox, range: 2.6,
    // Let an empty-handed visitor learn what fits and how many are missing.
    label: () => {
      if (carries(state, me, 'fuse')) return fuseBoxPrompt(state);
      const n = FUSE_SLOTS - insertedFuses(state);
      return `Relay box · needs ${n} fuse${n === 1 ? '' : 's'}`;
    },
    enabled: () => firstEmptySlot(state) >= 0 && state.phase !== 'escaped',
    activate: () => { if (carries(state, me, 'fuse')) dispatch({ type: 'insert-fuse', player: me, slot: firstEmptySlot(state) }); },
  }));
  if (radio) disposers.push(o.interaction.register({
    id: 'hut:radio', position: radio, range: 2.6, label: () => radioPrompt(state),
    // Shown from the start, dead, so the player learns what the radio is waiting for; it goes once the call is made.
    enabled: () => state.phase !== 'signalSent' && state.phase !== 'escaped',
    activate: () => {
      if (state.phase !== 'powered' || !canCallRescue(state.clock)) return;
      const hours = Math.max(state.clock, clockNow);
      dispatch({ type: 'time', hours });
      dispatch({ type: 'transmit', player: me, hours });
    },
  }));
  // One summary, not a warning per hook: assets that are still being built are expected to be short of hooks.
  if (missing.length) console.warn(`SILENCE: objectives skipped for missing hooks: ${missing.join(', ')}.`);

  // The fuel gauge: when the generator model has a hook named "gauge" (its dial), a thin dark needle swings over it with the fuel left.
  // The dial is taken to face -z, the side of the pull cord; the needle hangs from the generator's own object so it turns with it.
  const gaugeLocal = (worldAssets as unknown as Record<string, { hooks?: Record<string, number[]> }>).generator?.hooks?.gauge;
  const genPlace = placements.find(p => p.id === 'relay-generator') ?? placements.find(p => p.asset === 'generator');
  let needle: THREE.Mesh | undefined, needleAt = NaN;
  function updateNeedle() {
    if (!gaugeLocal || !genPlace) return;
    if (!needle) {
      const parent = o.pois.object(genPlace.id); if (!parent) return;
      const g = new THREE.BoxGeometry(.006, .034, .004); g.translate(0, .017, 0);
      const m = new THREE.MeshBasicMaterial({ color: 0x0c0b09 }); geometries.push(g); materials.push(m);
      needle = new THREE.Mesh(g, m); needle.name = 'Fuel gauge needle'; needle.position.set(gaugeLocal[0], gaugeLocal[1], gaugeLocal[2] - .012); parent.add(needle);
    }
    // Full at the right of the dial, empty at the left, 60 degrees either way.
    const angle = (Math.min(1, generatorHours(state) / GENERATOR_FUEL_HOURS) - .5) * 2.1;
    if (angle !== needleAt) { needleAt = angle; needle.rotation.z = angle; }
  }

  // --- what a running generator does to the world -------------------------------------------------
  const glowMap = glowTexture();
  const sprite = (at: THREE.Vector3 | undefined, color: number, size: number) => {
    if (!at) return undefined;
    const m = new THREE.SpriteMaterial({ map: glowMap, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, opacity: 0 });
    const s = new THREE.Sprite(m); s.position.copy(at); s.scale.setScalar(size); s.visible = false; s.name = 'Generator light'; root.add(s); materials.push(m); return s;
  };
  // A mast light has to read from hundreds of metres, so it is far larger than the bulb that makes it.
  const beacon = sprite(beaconAt, 0xff2a1a, 3), windowGlow = sprite(windowAt, 0xffc27a, 1.7);
  const glowing = new Map<THREE.MeshStandardMaterial, number>();
  function applyGlow(on: boolean) {
    const hut = placements.find(p => p.asset === 'hut'), object = hut && o.pois.object(hut.id);
    if (!object) return false; // not loaded yet; update() retries
    object.traverse(x => {
      if (!(x instanceof THREE.Mesh)) return;
      for (const m of Array.isArray(x.material) ? x.material : [x.material]) if (m instanceof THREE.MeshStandardMaterial && GLOW.test(m.name)) {
        if (!glowing.has(m)) glowing.set(m, m.emissiveIntensity);
        m.emissiveIntensity = on ? Math.max(1.6, glowing.get(m)!) : glowing.get(m)!;
      }
    });
    return true;
  }

  // --- state -> world ---------------------------------------------------------------------------
  const poiPoint = (poi: string | undefined) => {
    if (!poi) return undefined;
    if (poi === 'pad') return { x: LANDING_PAD.x, z: LANDING_PAD.z };
    if (poi === 'boat') return o.boat;
    const direct = poi === 'generator' ? cord : poi === 'hut' ? (fusebox ?? radio) : hookOf(poi, 'fuse') ?? hookOf(poi, 'jerrycan');
    if (direct) return direct;
    const p = placements.find(q => q.asset === poi); return p ? { x: p.x, z: p.z } : undefined;
  };
  const enrich = (e: ObjectiveEvent): ObjectiveEvent => {
    if (e.type !== 'noise' || e.x !== undefined) return e;
    const at = e.source === 'latch' ? cases.get(e.poi as CaseId)?.at : poiPoint(e.poi);
    return at ? { ...e, x: at.x, z: at.z } : e;
  };
  function sync(previous?: ObjectiveState) {
    let changed = false;
    for (const [site, c] of cases) {
      const open = !!state.searched?.includes(site);
      if (c.open !== open) { c.open = open; changed = true; }
    }
    for (const refresh of aidUpdates) refresh();
    for (const p of pickups.values()) {
      const item = state.items[p.id];
      // Guest snapshots are fresh objects even if only the clock or gauge changed.
      if (previous) {
        const old = previous.items[p.id];
        if (old && item && inClosedCase(old, previous.searched) === inClosedCase(item, state.searched) &&
            old.status === item.status && old.holder === item.holder && old.at?.x === item.at?.x &&
            old?.at?.y === item?.at?.y && old?.at?.z === item?.at?.z) continue;
      }
      changed = true;
      // A state adopted from somewhere else (a dev tool's) may not have this part at all: nothing to show then.
      if (!item) { p.group.visible = false; continue; }
      const carried = item.holder === me;
      const visible = (item.status === 'world' && !inClosedCase(item, state.searched)) || (item.status === 'held' && carried);
      if (item.status === 'world') {
        if (item.at && (item.at.y !== undefined || item.at.x !== p.home.x || item.at.z !== p.home.z)) {
          p.position.set(item.at.x, item.at.y ?? o.heightAt(item.at.x, item.at.z), item.at.z);
        } else p.position.copy(p.home);
        p.group.position.copy(p.position); p.group.rotation.set(0, p.yaw, 0);
        // A prompt aimed at the thing's very centre would sit inside the jerry can; aim a hand above its base.
        p.position.y += p.kind === 'jerry' ? .22 : .08;
      }
      p.group.visible = visible;
      p.group.traverse(x => { if (x instanceof THREE.Mesh) x.castShadow = item.status === 'world'; });
    }
    shadowsDirty ||= changed;
    const running = state.generator.running;
    if (glowApplied !== running) glowApplied = applyGlow(running) ? running : undefined;
  }
  function dispatch(action: ObjectiveAction): ObjectiveEvent[] {
    if (o.submit?.(action)) return [];
    const r = applyAction(state, o.complete?.(action) ?? action), changed = r.state.items !== state.items || r.state.generator.running !== state.generator.running || r.state.searched !== state.searched;
    state = r.state;
    const events = r.events.map(e => enrich(e.type === 'noise' && 'player' in action ? { ...e, hiker: action.player } : e));
    if (changed) sync();
    for (const e of events) { for (const l of listeners) l(e); }
    return events;
  }
  sync();

  return {
    get state() { return state; },
    get localPlayer() { return me; },
    dispatch,
    /** Adopt a snapshot (a host's, or a dev tool's) without replaying how it came about. */
    setState(next: ObjectiveState) {
      const previous = state; state = next; clockNow = state.clock;
      sync(perfOn('snapshotProps') ? previous : undefined);
    },
    /** A restarted run: the starting state again (the same parts, where the seed put them). */
    reset() { state = fresh(); clockNow = 0; lastPull = undefined; glowApplied = undefined; sync(); },
    /**
     * The run's clock, in absolute game hours (objectives.ts: the count of 24-hour days plus the hour, so it never goes back). It is
     * handed to the reducer at least every half real second, which is 1/120 of a game hour, and always when a jump moves it (`now`):
     * the reducer's helicopter and pad lights run on it. A reading behind the reducer's clock (a developer setting the day back) is
     * kept but not sent, as the reducer refuses a clock that runs backwards.
     */
    time(hours: number, now = false) {
      clockNow = Math.max(clockNow, hours);
      // Flush the cutoff on its exact frame. Even a guest request in the
      // half-second gap must see the host's decision about the final flight.
      if (clockNow > state.clock && (now || clockNow - state.clock >= 1 / 120 || canCallRescue(state.clock) !== canCallRescue(clockNow))) {
        dispatch({ type: 'time', hours: clockNow });
      }
    },
    /** Every event, with noise given a world position; this is what the creature AI will subscribe to. */
    subscribe(listener: (e: ObjectiveEvent) => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    /** An event the reducer did not produce (a boot on a ladder rung) goes to the same listeners, so the creature has one stream to hear. */
    emit(event: ObjectiveEvent) { const e = enrich(event); for (const l of listeners) l(e); },
    /** Put down what is in hand (or, with `slot`, in that backpack slot) just ahead of the player, on the floor they are standing on. */
    dropHeld(position: THREE.Vector3, forward: THREE.Vector3, slot: Slot = 'hand') {
      if (o.interaction.dropPoint) {
        const id = slot === 'hand' ? state.carrying[me] : state.packs[me]?.[slot];
        if (!id) return false;
        const at = o.interaction.dropPoint(position, forward, o.heightAt, o.waterAt, (x, z) => {
          for (const c of cases.values()) if (Math.hypot(x - c.at.x, z - c.at.z) < .57) return true;
          for (const p of pickups.values()) if (state.items[p.id]?.status === 'world' && Math.hypot(x - p.position.x, z - p.position.z) < .42) return true;
          return false;
        });
        if (!at) {
          for (const listener of listeners) listener({ type: 'refused', action: 'drop', player: me, reason: 'no-ground' });
          return false;
        }
        return dispatch({ type: 'drop', player: me, slot, at }).some(e => e.type === 'dropped');
      }
      const length = Math.hypot(forward.x, forward.z) || 1, x = position.x + forward.x / length * .8, z = position.z + forward.z / length * .8;
      const onDeck = position.y - o.heightAt(position.x, position.z) > .15;
      return dispatch({ type: 'drop', player: me, slot, at: { x, z, y: onDeck ? position.y : o.heightAt(x, z) } }).some(e => e.type === 'dropped');
    },
    /** Rearrange the local player's hand and backpack (game/ui/inventory.ts). */
    move(from: Slot, to: Slot) { return dispatch({ type: 'move', player: me, from, to }).some(e => e.type === 'moved'); },
    /** What the local player carries, for the inventory panel. */
    inventory() {
      const show = (id: string | null | undefined) => {
        const item = id ? state.items[id] : undefined;
        return item && id ? { id, kind:item.kind, name: ITEM_NAME[item.kind], icon: ITEM_ICON[item.kind] } : null;
      };
      return { hasPack: hasPack(state, me), hand: show(state.carrying[me]), slots: (state.packs?.[me] ?? []).map(show) };
    },
    /** Returns true when shadow casters changed. */
    update(time: number, handsHidden = false) {
      const dt = Math.min(.09, Math.max(0, time - seconds));
      for (const refresh of aidUpdates) refresh();
      for (const c of cases.values()) {
        const to = c.open ? 1 : 0;
        if (c.angle === to) continue;
        c.angle = THREE.MathUtils.clamp(c.angle + Math.sign(to - c.angle) * dt / .41, 0, 1);
        // Let the lid fold back so a hiker approaching from behind can still see the item.
        c.lid.rotation.x = THREE.MathUtils.lerp(Math.PI / 2, -1.32, THREE.MathUtils.smoothstep(c.angle, 0, 1));
        shadowsDirty = true;
      }
      seconds = time; updateNeedle();
      const held = state.carrying[me], p = held === undefined ? undefined : pickups.get(held);
      if (p) p.group.visible = !handsHidden && state.phase !== 'escaped';
      hand.update(p, time);
      const running = state.generator.running;
      if (running && glowApplied === undefined) glowApplied = applyGlow(true) ? true : undefined;
      if (beacon) {
        // A slow aircraft-warning flash: ~1.5 s period, short bright pulse, a dim ember between.
        const phase = (time % 1.5) / 1.5, pulse = phase < .24 ? Math.sin(phase / .24 * Math.PI) ** .6 : 0;
        beacon.visible = running; (beacon.material as THREE.SpriteMaterial).opacity = .05 + pulse * .95;
      }
      if (windowGlow) { windowGlow.visible = running; (windowGlow.material as THREE.SpriteMaterial).opacity = .62 + Math.sin(time * 13.1) * .06 + Math.sin(time * 4.7) * .05; }
      const changed = shadowsDirty; shadowsDirty = false; return changed;
    },
    stats() { return { pickups: pickups.size, phase: state.phase, listeners: listeners.size, hooksMissing: missing.slice() }; },
    dispose() {
      disposed = true; needle?.removeFromParent();
      hand.dispose();
      for (const d of disposers) d();
      o.scene.remove(root);
      // Restore any material we lit, so a later run of the same assets starts dark.
      for (const [m, base] of glowing) m.emissiveIntensity = base;
      geometries.forEach(g => g.dispose()); materials.forEach(m => m.dispose()); glowMap.dispose();
      for (const m of loadedModels) m.traverse(x => { if (x instanceof THREE.Mesh) { x.geometry.dispose(); for (const mat of Array.isArray(x.material) ? x.material : [x.material]) mat.dispose(); } });
      listeners.clear(); pickups.clear();
    },
  };
}

export type ObjectivesRuntime = ReturnType<typeof createObjectivesRuntime>;
