/**
 * A bot that plays a whole run to one selected exit (tools/playtest/escape.mjs runs it on many seeds).
 *
 * It uses the game's own pieces and none of the renderer: the real world (terrain, trees, buildings' colliders, stairs), world-v2's
 * objectives runtime with its real prompts (every action is a click on whatever the camera is looking at: world2.activate), the
 * run's clock, the real HUD text, and the stamina model's speeds. Like a player it wakes by the bed, takes the backpack and torch, reads the
 * notice board, uses the seed to look up the hidden sites, searches cases, picks up parts, fits the fuses, fuels
 * and starts the relay generator, calls the helicopter, switches the generator off, readies the landing pad, lights it before dawn
 * and boards. Every step is checked: the action was accepted (no `refused` event), the prompt under the crosshair was the one
 * meant, the HUD keeps the chosen plan without revealing a destination, every part has a place the map knows, and the run
 * is not lost. The first thing that goes wrong is the report; a hard failure (the part cannot be reached, the action is refused)
 * ends the run there.
 *
 * The creature is out unless `creature: true`; then the existing night simulation (bot.mjs, world.mjs) runs beside the errands and
 * being caught is counted (the run moves to the next dawn and the player wakes by the bed, everything kept).
 *
 * One world per process (the seed is read when the game's modules load): escape.mjs starts one process per seed.
 */
import * as THREE from 'three';
import { game, heightAt, darknessAt, createHeadlessWorld } from './world.mjs';
import { createWalker, planCoarse, FRAME } from './walk.mjs';

const O = await import('../../game/sim/objectives/objectives.ts');
const T = await import('../../game/sim/objectives/objective-text.ts');
const { goal, pickupAlert, planStatus, routeClue, routeProgress, routeOf, clockText: watchText } = await import('../../game/sim/objectives/guide.ts');
const { createBreathHold } = await import('../../game/sim/player/breath-hold.ts');
const { caseCrew, foundInCases, isCase } = await import('../../game/sim/run/field-cases.ts');
const P = await import('../../game/sim/world/places.ts');
const { WORLD_SEED } = await import('../../game/sim/world/world-flags.ts');
const { waterDepthAt } = await import('../../game/sim/world/water-depth.ts');
const LAD = await import('../../game/sim/player/ladders.ts');
const V = game.v2, R = game.run, L = game.layout;

// A repeatable search strategy for --search. Only the walker chooses an order.
// An earned slip changes which crew's cases it tries first.
const rounds = {
  boat: ['trailhead-board', 'watertower', 'ruin', 'pumphouse'],
  belt: ['trailhead-board', 'watertower', 'ruin', 'logging-camp'],
  wheel: ['well', 'graves', 'shrine'],
};
const caseSites = P.PLACES.map(p => p.id).filter(isCase);
export function nextCase(job, searched = [], clue) {
  const available = id => !searched.includes(id);
  const onSlip = id => available(id) && clue?.includes(caseCrew(id));
  return rounds[job].find(onSlip) ?? caseSites.find(onSlip) ??
    rounds[job].find(available) ?? caseSites.find(available);
}

class Fatal extends Error { constructor(kind, detail) { super(`${kind}: ${detail}`); this.kind = kind; this.detail = detail; } }
class Caught extends Error {}
class Lost extends Error {}

const mulberry = seed => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const clockText = abs => {
  const minutes = Math.floor(abs * 60 + 1e-8), day = Math.floor((minutes - R.RUN.dawnHour * 60) / 1440) + 1;
  return `day ${day} ${watchText(abs)}`;
};
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const fmt = p => `(${p.x.toFixed(0)}, ${p.z.toFixed(0)})`;

/**
 * @param seed     the world seed this process was started with (SILENCE_WORLD_SEED); a mismatch is an error
 * @param pace     'sprint' (while stamina and carried weight permit), 'walk' or 'adapt' (walk after being caught)
 * @param luck     'seeded' (the cord's draws come from a seeded generator) or 'worst' (every pull rolls the worst: six pulls)
 * @param creature play the Listener too (counts catches)
 */
export async function playEscape({ seed, pace = 'sprint', luck = 'seeded', creature = false, bank = true, trace = false, route = 'helicopter', quietCord = false, search = false, drop = false, missFlight = false } = {}) {
  if (WORLD_SEED !== seed) throw new Error(`this process holds world seed ${WORLD_SEED}, not ${seed} (set SILENCE_WORLD_SEED before importing)`);
  const realRandom = Math.random, draw = mulberry(seed * 977 + 13);
  let pulling = false;
  // Bad generator luck must not change the entire island's random stream or creature behaviour.
  Math.random = () => luck === 'worst' && pulling ? .9999 : draw();
  const warnings = [], realWarn = console.warn;
  console.warn = (...a) => { warnings.push(a.join(' ').slice(0, 300)); };

  const result = { seed, route, pace, luck, creature, search, cases: [], ok: false, escaped: false, steps: 0, hours: 0, metres: 0, seconds: 0, issues: [], caught: 0, timeline: [], notes: [], parts: [] };
  const machines = new Map(), breath = createBreathHold();
  let wantsHold = false, watchAt;
  const world = await createHeadlessWorld({
    creatureSeed: seed, creature, opening: 'night', collectTorch: true,
    routes: { current: () => route, choose: () => {} },
    breath: { held: () => breath.state.held, label: () => '[C]' },
    watch: until => { watchAt = until; },
    onMachine(id, at, kind) {
      if (at) machines.set(id, { at, kind });
      else machines.delete(id);
      return kind === 'generator';
    },
  });
  const { world2, collisions } = world;
  const dbg = world2.debug, me = world2.localPlayer, objectives = dbg.objectives, interaction = dbg.interaction;
  const S = () => world2.objectiveState;

  // ---- clock -----------------------------------------------------------------------------------------------------------
  const run = R.createRun();
  let hours = R.RUN.startHour, seconds = 0, step = { n: 0, name: 'start' };
  const absHours = () => (run.day - 1 + (hours < R.RUN.dawnHour ? 1 : 0)) * 24 + hours;
  const eventLog = [];
  objectives.subscribe(e => { if (e.type !== 'noise') eventLog.push({ ...e, step: step.n }); });
  const refusals = () => eventLog.filter(e => e.type === 'refused');

  const issue = (kind, detail, fatal = false) => {
    const row = { kind, step: step.n, stepName: step.name, at: clockText(absHours()), detail };
    result.issues.push(row);
    if (trace) console.error(`ISSUE ${kind} @${step.name}: ${detail}`);
    if (fatal) throw new Fatal(kind, detail);
  };

  // ---- the creature, when asked for ----------------------------------------------------------------------------------
  const steps = game.noiseScale.createFootfalls(), { NOISE } = game.noiseScale;
  let creatureTick, grab;
  if (creature) {
    const { encounters, view, dayNoise } = world;
    const forward = new THREE.Vector3(), lastFoot = new THREE.Vector3(), audible = new Map();
    const threat = result.threat = { secondsNear: 0, nearest: null, firstContact: null, sounds: {} };
    let started = false, previousMode, nextSample = 0, soundCount = 0, wasVisible = false;
    // Keep an opt-in record of the lead it followed, including off-screen travel.
    // A close approach requires an awake physical body, not a ping on the map.
    const traceHunt = (body, pos) => {
      const mode = [body.phase, body.script, body.behaviour, body.visible].join('/');
      const sounds = world.sounds;
      if (mode === previousMode && soundCount === sounds.length && seconds < nextSample) return;
      const { brain } = encounters.visibilityStatus();
      const at = p => p && [Math.round(p.x), Math.round(p.z)];
      const row = { t: +seconds.toFixed(1), at: clockText(absHours()), step: step.n, mode, player: at(pos), body: at(body),
        metres: +flat(body, pos).toFixed(1), sight: body.directSight, source: brain.lead?.source,
        target: at(brain.intent?.target ?? brain.target), stuck: body.blocked };
      if (sounds.length !== soundCount) row.cues = sounds.slice(soundCount).map(e => e.kind);
      console.error('hunt ' + JSON.stringify(row));
      previousMode = mode; nextSample = seconds + 5; soundCount = sounds.length;
    };
    world2.noise.subscribe(e => {
      if (e.x === undefined || e.z === undefined) return;
      encounters.hear({ loudness: e.loudness, source: e.source, x: e.x, z: e.z, sustained: e.sustained, hiker: me });
      dayNoise.record({ x: e.x, z: e.z, loudness: e.loudness, sustained: e.sustained, hours: absHours() });
    });
    creatureTick = (dt, pos, yaw, moved, events) => {
      if (!started) { lastFoot.copy(pos); started = true; }
      world.setClock(seconds);
      // The runtime will not remove a creature the camera can still see. As
      // in the engine, wake only after the blackout has been seen by the AI.
      const screen = grab && game.lives.grabTimeline(grab.time);
      if (screen?.respawn && !grab.woke) {
        const r = run.caught();
        if (r.outcome === 'lost') throw new Lost('caught on the last night');
        hours = r.wakeHour; dayNoise.dawn(); world2.time(absHours(), true);
        collisions.replace('creature', []); wasVisible = false;
        walker.teleport(world2.wakePoint()); lastFoot.copy(pos); yaw = walker.yaw;
        if (!encounters.relocate(pos, seconds, true)) throw new Fatal('wake-failed', 'the Listener could not let go during blackout');
        grab.woke = true;
      }
      for (const e of events) {
        if (e.type === 'dusk') { const l = dayNoise.loudest(); encounters.dusk(l ? { x: l.x, z: l.z } : null); }
        if (e.type === 'dawn') dayNoise.dawn();
      }

      for (const [id, { at, kind }] of machines) {
        const loudness = kind === 'helicopter' ? NOISE.island : NOISE.generator;
        encounters.source(id, { x: at.x, z: at.z, loudness });
        // The engine refreshes the day's noise every seven seconds, including
        // machines that keep running through dawn or while a hiker is taken.
        const left = (audible.get(id) ?? 0) - dt;
        if (left <= 0) dayNoise.record({ x: at.x, z: at.z, loudness, sustained: true, hours: absHours() });
        audible.set(id, left <= 0 ? 7 : left);
      }
      for (const id of audible.keys()) if (!machines.has(id)) { encounters.source(id, null); audible.delete(id); }
      const speed = moved / dt, indoors = V.indoorsAt(pos.x, pos.z);
      const surfaceY = game.world.riverSurfaceAt(pos.x, pos.z), inWater = surfaceY !== undefined && pos.y < surfaceY + .10;
      const sprinting = walker.stamina.state.sprinting;
      if (!world2.climbing && steps.advance(dt, speed, false) && !inWater) {
        const surface = indoors ? 'wood' : game.surface.stepSurfaceOf(game.surface.surfaceAt(pos.x, pos.z));
        const loudness = game.noiseScale.footstepNoise({ speed, sprinting, crouching: false, surface });
        if (loudness > 0) world2.noise.emit({ type: 'noise', source: 'footstep', loudness, x: pos.x, z: pos.z });
      }
      world.camera.getWorldDirection(forward);
      view.position.copy(world.camera.position); view.forward.copy(forward); view.right.set(Math.cos(yaw), 0, -Math.sin(yaw)); view.up.crossVectors(view.right, view.forward).normalize();
      const protectedNow = !!grab || R.openingGrace(run.day, hours, seconds, seed) || (S().pad.lit && flat(pos, L.LANDING_PAD) < 6.5);
      const senses = { hiker: me, vx: (pos.x - lastFoot.x) / dt, vz: (pos.z - lastFoot.z) / dt, sprinting, crouching: false,
        flashlightOn: false, inWater, onLadder: world2.climbing, indoors, untouchable: protectedNow, blackout: screen?.black === 1, day: run.day, breathHeld: breath.state.held };
      encounters.update(dt, seconds, pos, forward, darknessAt(hours), hours, senses); lastFoot.copy(pos);
      const body = encounters.probe();
      if (body.visible || wasVisible) collisions.replace('creature', encounters.solidColliders());
      wasVisible = body.visible;
      if (!grab && body.visible && !body.grabbing && !world2.climbing && flat(body, pos) < 6) {
        const separated = game.collision.moveCharacter(pos, 0, 0, 1.69, heightAt, collisions);
        pos.x = separated.x; pos.z = separated.z; walker.syncCamera();
      }
      if (trace) traceHunt(body, pos);
      if (!grab && body.visible && body.behaviour !== 'asleep') {
        const distance = flat(body, pos);
        threat.nearest = Math.min(threat.nearest ?? Infinity, distance);
        if (distance < 24 && !protectedNow) {
          threat.secondsNear += dt;
          threat.firstContact ??= { seconds: Math.round(seconds), at: clockText(absHours()), step: step.name };
        }
      }
      if (!grab && encounters.takeStrike()) {
        // Taken: the run moves to the next dawn, everything carried is kept, and the player wakes by the bed.
        result.caught++;
        result.notes.push(`caught at ${clockText(absHours())} ${fmt(pos)} during "${step.name}"`);
        wantsHold = working = false; watchAt = undefined;
        world2.letGo(); interaction.update(false); steps.reset(); breath.reset();
        grab = { time: 0, woke: false };
        walker.wait(game.lives.GRAB.done);
        if (!grab.woke || encounters.grabbing) throw new Fatal('wake-failed', 'the Listener was still holding on at dawn');
        grab = undefined;
        throw new Caught();
      }
    };
  }

  // ---- the world's frame -------------------------------------------------------------------------------------------------
  let walker, working = false;
  const tick = (dt, moved) => {
    if (S().phase === 'escaped') return;
    if (grab) grab.time += dt;
    const rate = R.runClockRate(run.day, hours, machines.size, S().repairs.pulls);
    seconds += dt; hours = (hours + dt * rate / 60) % 24;
    const events = run.advance(hours);
    for (const e of events) { if (e.type === 'lost') throw new Lost('the sixth dawn came'); }
    world2.time(absHours());
    const lungs = breath.update(dt, wantsHold, walker.stamina.state.exhausted);
    if (lungs.gasp) world2.noise.emit({ type: 'noise', source: 'gasp', x: walker.pos.x, z: walker.pos.z, loudness: lungs.noise });
    world2.update({ dt, time: seconds, player: walker.pos, darkness: darknessAt(hours), active: !grab, simulate: true, work: working });
    if (watchAt !== undefined) {
      const body = world.encounters?.probe();
      if (run.day < R.RUN.days && (!body?.visible || flat(body, walker.pos) >= 32) && watchAt > absHours()) {
        hours = watchAt % 24;
        events.push(...run.advance(hours));
        world2.time(watchAt, true);
        result.watch = clockText(watchAt);
      }
      watchAt = undefined;
    }
    if (S().phase !== 'escaped') creatureTick?.(dt, walker.pos, walker.yaw, moved, events);
  };
  const wake = V.bedWakePoint();
  const walking = () => pace === 'walk' || (pace === 'adapt' && result.caught > 0);
  walker = createWalker({ world, tick, canSprint: () => !walking() && O.canSprint(S(), me), start: { x: wake.x, z: wake.z } });
  const pos = walker.pos;

  // ---- looking things up ---------------------------------------------------------------------------------------------------
  const hook = (id, name) => dbg.hook(id, name);
  const need = (id, name) => { const v = hook(id, name); if (!v) throw new Fatal('missing-hook', `${id}.${name} does not exist`); return v; };
  const sites = dbg.sites();
  /** Where an item lies, as the runtime lays it (the prompt aims a hand above the base). */
  const itemPoint = item => {
    if (item.poiId !== undefined) {
      const h = item.hook !== undefined ? hook(item.poiId, item.hook) : undefined;
      if (h) return h.clone().setY(h.y + (item.kind === 'jerry' ? .22 : .08));
      if (item.at) return new THREE.Vector3(item.at.x, (item.at.y ?? heightAt(item.at.x, item.at.z)) + (item.kind === 'jerry' ? .22 : .08), item.at.z);
    }
    if (item.at) return new THREE.Vector3(item.at.x, (item.at.y ?? heightAt(item.at.x, item.at.z)) + .08, item.at.z);
    const h = hook(item.poi, item.kind === 'backpack' ? 'backpack' : item.kind === 'jerry' ? 'jerrycan' : item.kind);
    return h?.clone();
  };
  const idOfPart = part => Object.entries(S().items).find(([, i]) => i.part === part)?.[0];

  // ---- checks ------------------------------------------------------------------------------------------------------------------
  let selected;
  const hud = () => pickupAlert(S(), flat(pos, L.LANDING_PAD), world2.touchdown) ?? planStatus(S(), selected);
  /** Only the walker knows its next stop. Check the same standing goal and repair list a player sees. */
  function checkHud(expect, why) {
    const h = hud(), lines = selected ? routeProgress(S(), me, selected).map(({ label, state }) => label + ' ' + state) : [];
    const text = [h.title, h.detail, ...lines].join(' | ');
    if (!h.title?.trim()) issue('hud-empty', `the objective title is empty (${why})`);
    if (/undefined|NaN|null|\[object/.test(text)) issue('hud-garbage', `HUD text has a bad value: ${text}`);
    if (selected && (!lines.length || lines.some(line => !line.trim()))) issue('hud-empty', `empty checklist entry: ${JSON.stringify(lines)}`);
    if ('target' in h || 'id' in h || /around the |next (step|stop)|search here|\d+ m [NWSE]/i.test(text)) issue('hud-spoiler', `the plan exposed a destination: ${text}`);
    if (expect && !expect.test(text)) issue('hud-mismatch', `${why}: the plan reads "${text}", expected something matching ${expect}`);
    return h;
  }
  const kindsCarriedCount = kind => [S().carrying[me], ...(S().packs[me] ?? [])].filter(id => id && S().items[id]?.kind === kind).length;
  const kindsCarried = () => ['fuse', 'jerry', 'bulbs', 'cable'].filter(k => O.carries(S(), me, k));
  const expectAfterRefusal = (before, action) => {
    const fresh = refusals().slice(before);
    if (fresh.length) throw new Fatal('refused', `${action} was refused: ${fresh.map(e => `${e.action} -> ${e.reason}`).join(', ')}`);
  };

  /**
   * Click what the camera is looking at. `prefix` is the interaction id it should be (a prefix); `key` for the interact key (doors).
   * Throws Fatal when the prompt is not the one meant (after `tries` other spots) or the action is refused.
   */
  function click(target, prefix, { key = false, name = prefix } = {}) {
    for (let attempt = 0; attempt < 5; attempt++) {
      walker.lookAt(target);
      interaction.update(true);
      const got = interaction.focused?.id, text = interaction.text;
      if (got && got.startsWith(prefix)) {
        const before = eventLog.length, refusedBefore = refusals().length;
        let done;
        try {
          if (got === 'pickup:cord' && quietCord) {
            if (walker.stamina.state.exhausted) walker.wait(3);
            wantsHold = true; walker.wait(FRAME);
          }
          const hold = interaction.focused.work?.();
          pulling = got === 'generator:cord';
          done = world2.activate(key);
          pulling = false;
          if (hold) { working = true; walker.wait(hold.seconds + .2); }
        } finally { working = false; wantsHold = false; pulling = false; }
        walker.wait(.4);
        expectAfterRefusal(refusedBefore, name);
        if (!done) throw new Fatal('no-prompt', `${name}: activating ${prefix} did nothing`);
        return eventLog.slice(before);
      }
      // Not the prompt meant: another one is nearer the crosshair, or nothing is in view from here. Try another spot.
      if (attempt === 4) throw new Fatal('wrong-prompt', `${name}: looking at ${fmt(target)} the prompt was ${got ? `${got} ("${text}")` : 'nothing'}, not ${prefix}`);
      const r = walker.reach(target, { reach: 1.8 - attempt * .2, avoid: [{ x: pos.x, z: pos.z, r: .7 }] });
      if (!r.ok) throw new Fatal('wrong-prompt', `${name}: no spot found where the prompt is ${prefix}; here it was ${got ?? 'nothing'}; ${r.reason}`);
    }
    return [];
  }
  const sawEvent = (events, type, name) => { if (!events.some(e => e.type === type)) throw new Fatal('no-effect', `${name}: expected a ${type} event, got ${events.map(e => e.type).join(', ') || 'none'}`); };

  // ---- doors ----------------------------------------------------------------------------------------------------------------------
  const buildingAt = p => { const d = V.doorAt(p.x, p.z); return d?.id; };
  /** Open the door of a building (a player pushes through it); the cabin's and the hut's start ajar. */
  function ensureDoor(buildingId) {
    const info = dbg.doors.get(buildingId);
    if (!info) return;
    if (info.target >= .75 && info.open >= .75) return;
    const handle = new THREE.Vector3(info.handle.x, info.handle.y, info.handle.z);
    const r = walker.reach(handle, { reach: 1.9 });
    if (!r.ok) throw new Fatal('door-unreachable', `the door of ${buildingId} cannot be reached: ${r.reason}`);
    click(handle, 'door:', { key: true, name: `open the ${buildingId} door` });
    walker.wait(1.6);
    const after = dbg.doors.get(buildingId);
    if (!after || after.target < .75) throw new Fatal('door-stays-shut', `the ${buildingId} door was not open after using it (open ${after?.open}, target ${after?.target})`);
  }
  // ---- ladders (a deer stand's fuse is up one) --------------------------------------------------------------------------
  const ground = p => heightAt(p.x, p.z);
  const ladderAt = (p, yTolerance) => dbg.ladders.find(l => flat(l.exit, p) < 7 && Math.abs(l.exit.y - p.y) < yTolerance);
  function climb(l, forward) {
    const top = new THREE.Vector3(l.top.x, l.top.y, l.top.z);
    if (forward > 0) {
      const r = walker.reachGoal((x, y, z) => LAD.ladderReachable(l, { x, y, z }), l.bottom, [], 1);
      if (!r.ok) throw new Fatal('ladder-unreachable', `the foot of ladder ${l.id} ${fmt(l.bottom)} cannot be reached: ${r.reason}`);
    }
    click(forward > 0 ? top : top, 'ladder:', { name: `take ladder ${l.id}` });
    for (let i = 0; i < 2400; i++) {
      const st = world2.climb({ dt: FRAME, forward, player: pos, enabled: true });
      if (!st) break;
      walker.externalFrame(st);
    }
    if (world2.climbing) throw new Fatal('ladder-stuck', `still on ladder ${l.id} after the climb`);
    const want = forward > 0 ? l.exit.y : l.bottom.y;
    if (Math.abs(pos.y - want) > 1.2) throw new Fatal('ladder-failed', `ladder ${l.id}: after the climb the feet are at y ${pos.y.toFixed(1)}, not near ${want.toFixed(1)}`);
    result.ladders = (result.ladders ?? 0) + 1;
  }
  /** Walk to where `target` can be used, up a ladder when it is on a platform, through a door when it is inside a building. */
  function getTo(target, opts = {}) {
    // On a platform with the target on the ground (or elsewhere): down the ladder first.
    const elevated = p => p.y - ground(p) > 1.6;
    if (trace) console.error(`getTo ${fmt(target)} y ${target.y.toFixed(1)} ground ${ground(target).toFixed(1)}; here ${fmt(pos)} y ${pos.y.toFixed(1)} ground ${ground(pos).toFixed(1)}`);
    if (elevated(pos) && !(elevated(target) && flat(pos, target) < 8)) {
      const l = dbg.ladders.find(q => flat(q.exit, pos) < 3 && Math.abs(q.exit.y - pos.y) < 1);
      if (l) climb(l, -1);
      else if (elevated(pos)) {
        // A tower's stairs: walk down them to the ground.
        const r = walker.reachGoal((x, y, z) => y - heightAt(x, z) < .5, pos, [], 0);
        if (!r.ok) throw new Fatal('cannot-descend', `from ${fmt(pos)} y ${pos.y.toFixed(1)} there is no way down: ${r.reason}`);
      }
    }
    if (elevated(target) && !(elevated(pos) && flat(pos, target) < 8)) {
      const l = ladderAt(target, 2.5);
      if (l) { const r0 = walker.goTo(l.bottom.x, l.bottom.z, { radius: 14 }); if (!r0.ok) throw new Fatal('unreachable', r0.reason); climb(l, 1); }
    }
    const inside = V.indoorsAt(target.x, target.z), here = V.indoorsAt(pos.x, pos.z);
    const room = inside ? buildingAt(target) : here ? buildingAt(pos) : undefined;
    if (room && (!here || !inside || buildingAt(pos) !== buildingAt(target))) {
      // Crossing a wall: open the door of the building first (from outside when going in, from inside when leaving).
      if (!here) { const d = V.doorAt(target.x, target.z); void d; const r0 = walker.goTo(target.x, target.z, { radius: 14 }); if (!r0.ok) throw new Fatal('unreachable', r0.reason); }
      ensureDoor(room);
    }
    let r = walker.reach(target, opts);
    if (!r.ok && (inside || here) && room) { ensureDoor(room); r = walker.reach(target, opts); }
    if (!r.ok) throw new Fatal('unreachable', r.reason);
  }

  // ---- actions ----------------------------------------------------------------------------------------------------------------------
  function moveHandToPack() {
    const slot = (S().packs[me] ?? []).indexOf(null);
    if (slot < 0) throw new Fatal('pack-full', 'no free backpack slot to put the hand\'s item in');
    const before = refusals().length;
    if (!world2.moveItem('hand', slot)) throw new Fatal('refused', `moving the hand's item to pack slot ${slot} failed (${refusals().slice(before).map(e => e.reason).join(',')})`);
  }
  function openCase(box) {
    const events = click(interaction.position(box), box, { name: 'search tool case' });
    sawEvent(events, 'case-opened', box);
    const found = events.find(e => e.type === 'case-opened');
    const here = { seconds: Math.round(seconds), metres: Math.round(walker.stats.walked) };
    result.cases.push({ ...here, site: found.site, found: found.found, note: found.note });
    if (!result.firstCase) result.firstCase = here;
    if (!result.firstFind && found.found && routeOf(found.found) === route) result.firstFind = here;
  }
  // Use the same hand or inventory key as a player. A wall may force us to turn
  // before dropping, but the object must remain in that slot until then.
  function dropProbe(id, item) {
    const kind = O.isHeavy(item.kind) ? 'heavy' : item.status;
    const drops = result.drops ??= {};
    if (drops[kind]) return;
    const slot = item.status === 'held' ? 'hand' : S().packs[me].indexOf(id);
    const yaw = walker.yaw;
    for (let turn = 0; turn < 4; turn++) {
      if (turn) walker.lookAt({ x: pos.x - Math.sin(yaw + turn * Math.PI / 2), y: pos.y, z: pos.z - Math.cos(yaw + turn * Math.PI / 2) });
      if (!world2.drop(slot)) {
        if (S().items[id].status !== item.status) throw new Fatal('lost-drop', `${id} disappeared after a refused drop`);
        continue;
      }
      const { at, status } = S().items[id];
      if (status !== 'world' || !at || !Number.isFinite(at.y) || flat(at, pos) > 1.4) throw new Fatal('bad-drop', `${id} at ${JSON.stringify(at)}`);
      walker.wait(.25);
      const events = click(interaction.position('pickup:' + id), 'pickup:' + id, { name: 'recover ' + id });
      sawEvent(events, 'picked-up', 'recover ' + id);
      if (events.some(e => e.type === 'rescue-bell')) issue('bell-repeated', 'the bell rang on a dropped cord');
      drops[kind] = { id, turn, at };
      return;
    }
    throw new Fatal('no-drop', `no clear ground for ${id} near ${fmt(pos)}`);
  }
  function pickup(id) {
    let item = S().items[id];
    if (item.status !== 'world') throw new Fatal('not-lying', `${id} is ${item.status}, not on the ground`);
    const target = interaction.position('pickup:' + id) ?? itemPoint(item);
    if (!target) throw new Fatal('no-position', `${id} has no position`);
    if (O.isHeavy(item.kind) && S().carrying[me] !== undefined) moveHandToPack();
    // The ground part must lie on land and not in a wall: the checks a player cannot make but a bug would break.
    if (!item.hook && item.at) {
      if (waterDepthAt(target.x, target.z) > .05) issue('part-in-water', `${id} lies in water at ${fmt(target)}`);
    }
    const box = 'case:' + item.inCase;
    const unopened = item.inCase && !S().searched?.includes(item.inCase);
    getTo(unopened ? interaction.position(box) : target, { reach: 1.9 });
    if (!item.hook && item.at && collisions.nearby(target.x, target.z, .05).some(c => c.minY < target.y && c.maxY > target.y - .1 && game.collision.solidContact(c, target.x, target.z, 0).depth > 0)) issue('part-inside-solid', `${id} at ${fmt(target)} lies inside a collider`);
    if (unopened) {
      if (interaction.entries().find(e => e.id === 'pickup:' + id)?.enabled) issue('case-spoiler', `${id} was offered before opening the case`);
      openCase(box);
    }
    const events = click(interaction.position('pickup:' + id) ?? target, `pickup:${id}`, { name: `pick up ${id}` });
    sawEvent(events, 'picked-up', `pick up ${id}`);
    if (item.bell) {
      const bell = events.find(e => e.type === 'rescue-bell');
      if (bell?.quiet !== quietCord) issue('wrong-bell', `expected quiet=${quietCord}, got ${bell?.quiet}`);
      result.quietCord = bell?.quiet;
    }
    item = S().items[id];
    if (item.status !== 'held' && item.status !== 'packed' && item.status !== 'worn') throw new Fatal('no-effect', `${id} is ${item.status} after being picked up`);
    if (drop && item.status !== 'worn') dropProbe(id, item);
  }
  function deliverFuses() {
    const box = need('relay-hut', 'fusebox');
    getTo(box, { reach: 1.9 });
    while (O.carries(S(), me, 'fuse') && O.insertedFuses(S()) < O.FUSE_SLOTS) {
      const events = click(box, 'hut:fusebox', { name: 'fit a fuse' });
      sawEvent(events, 'fuse-inserted', 'fit a fuse');
    }
  }
  function refuelRelay() {
    const cord = need('relay-generator', 'pullcord');
    getTo(cord, { reach: 1.9 });
    const events = click(cord, 'generator:cord', { name: 'fuel the relay generator' });
    sawEvent(events, 'refueled', 'fuel the relay generator');
  }
  function startRelay() {
    const cord = need('relay-generator', 'pullcord');
    getTo(cord, { reach: 1.9 });
    let pulls = 0;
    for (; pulls < 8 && !S().generator.running; pulls++) {
      click(cord, 'generator:cord', { name: 'pull the cord' });
      walker.wait(1.1);
    }
    if (!S().generator.running) throw new Fatal('generator-wont-start', `the generator did not catch in ${pulls} pulls`);
    result.pulls = pulls;
    if (pulls > 6) issue('too-many-pulls', `${pulls} pulls to start (the sixth must always catch)`);
  }
  function callHeli() {
    const radio = need('relay-hut', 'radio');
    getTo(radio, { reach: 1.9 });
    const events = click(radio, 'hut:radio', { name: 'transmit on the radio' });
    sawEvent(events, 'signal-sent', 'transmit on the radio');
    result.calledAt = clockText(absHours());
  }
  function stopRelay() {
    const cord = need('relay-generator', 'pullcord');
    // A can in the hands would go into the generator instead (generatorTakesCan): the way off the island never carries one here.
    getTo(cord, { reach: 1.9 });
    const events = click(cord, 'generator:cord', { name: 'switch the generator off' });
    sawEvent(events, 'generator-stopped', 'switch the generator off');
  }
  const padSpot = () => ({ box: need('landing-pad', 'cable_in'), lever: need('landing-pad', 'switch'), cord: need('pad-generator', 'pullcord') });
  function deliverPad() {
    const { box, lever, cord } = padSpot();
    const lamps = [0, 1, 2, 3, 4, 5, 6, 7].map(k => hook('landing-pad', `light${k}`)).filter(Boolean).map(v => v.clone().setY(v.y + .25)).sort((a, b) => flat(pos, a) - flat(pos, b));
    const bulbsAt = lamps[0] ?? box.clone().lerp(lever, .5);
    if (O.carries(S(), me, 'bulbs') && !S().pad.bulbs) {
      getTo(bulbsAt, { reach: 1.9 });
      sawEvent(click(bulbsAt, 'pad:bulbs', { name: 'fit the bulbs' }), 'pad-fitted', 'fit the bulbs');
    }
    if (O.carries(S(), me, 'cable') && !S().pad.cable) {
      getTo(box, { reach: 1.9 });
      sawEvent(click(box, 'pad:cable', { name: 'lay the cable' }), 'pad-fitted', 'lay the cable');
    }
    if (O.carries(S(), me, 'jerry') && S().pad.fuel < O.PAD_RESERVE) {
      getTo(cord, { reach: 1.9 });
      sawEvent(click(cord, 'pad:refuel', { name: 'fuel the pad generator' }), 'pad-refueled', 'fuel the pad generator');
    }
  }
  /** Put something in the pad's crate and take it out again using only physical prompts. */
  function bankProbe() {
    const crate = sites.padCrate;
    if (!crate) { issue('no-crate', 'the pad has no crate'); return; }
    const id = S().carrying[me] ?? (S().packs[me] ?? []).find(Boolean);
    if (!id) return;
    const part = S().items[id].part;
    getTo(crate, { reach: 1.9 });
    sawEvent(click(crate, 'bank:pad:put', { name: `bank ${id}` }), 'banked', `bank ${id}`);
    const board = T.boardLines(S()).find(l => PART_NAME[part] && l.startsWith(PART_NAME[part] + ':'));
    if (!board || !/banked in the crate at the landing pad/.test(board)) issue('board-bank', `after banking ${id} the board says "${board}"`);
    checkHud(undefined, 'after banking');
    walker.wait(.3);
    retrieve(id);
  }
  function retrieve(id) {
    const handle = interaction.position('bank:pad:take');
    // The crate lid has a clear sight line. The take prompt sits lower
    // on its front, within its own collider, and permits aiming through it.
    getTo(sites.padCrate, { reach: 1.9 });
    sawEvent(click(handle, 'bank:pad:take', { name: `take ${id} out` }), 'withdrawn', `take ${id} out`);
    if (!['held', 'packed'].includes(S().items[id].status)) throw new Fatal('no-effect', `${id} is ${S().items[id].status} after taking it out of the crate`);
  }
  const PART_NAME = { 'call-fuse-1': 'Fuse 1', 'call-fuse-2': 'Fuse 2', 'call-fuse-3': 'Fuse 3', 'call-fuel': 'Fuel for the generator', 'pad-bulbs': 'Bulbs', 'pad-cable': 'Cable', 'pad-fuel': 'Fuel for the pad lights' };

  // ---- the board ------------------------------------------------------------------------------------------------------------------
  function readBoard() {
    const spot = sites.board; if (!spot) throw new Fatal('no-board', 'the cabin has no notice board');
    if (V.indoorsAt(pos.x, pos.z)) ensureDoor('cabin');
    getTo(spot, { reach: 2.6 });
    walker.lookAt(spot); interaction.update(true);
    const got = interaction.focused?.id;
    if (got !== 'board') throw new Fatal('wrong-prompt', `reading the board: the prompt under the crosshair was ${got ?? 'nothing'} ("${interaction.text}")`);
    if (!world2.activate(false) || S().boardRead !== true) throw new Fatal('board-unread', 'reading the board did not register');
    walker.wait(.5);
    checkHud(/choose your escape/i, 'reading the board before choosing an escape');
    world2.closeBoard();
    // The checklist may not disclose unopened stores. Check the physical placement
    // independently using the layout data that only this diagnostic walker sees.
    const lines = T.boardLines(S()).filter(l => !l.startsWith(T.BOARD_HEADING));
    for (const part of Object.keys(PART_NAME)) {
      const line = lines.find(l => l.startsWith(PART_NAME[part] + ':'));
      const id = idOfPart(part), item = id && S().items[id];
      if (!line) { issue('board-missing', `the board has no line for ${part}`); continue; }
      if (/around the /i.test(line)) issue('board-spoiler', `board discloses an unexplored item: ${line}`);
      const place = item && P.placeOf(item.poiId ?? item.poi);
      if (!place) { issue('unknown-place', `no place for ${part}`); continue; }
      const at = item && itemPoint(item), actual = at && P.placeAt(at.x, at.z);
      result.parts.push({ part, place: place.id, at: at ? fmt(at) : '?' });
      if (!actual || actual.id !== place.id) issue('part-place-mismatch', `${part}: expected ${place.id} but found ${actual?.name ?? 'open woods'}`);
    }
    return lines;
  }
  /** Check that every possible find is on land and reachable. */
  function preflight() {
    const cabin = L.POI_PLACEMENTS.find(p => p.id === 'cabin'), door = V.cabinWakePoint();
    for (const [id, item] of Object.entries(S().items)) {
      if (item.kind === 'backpack' || routeOf(item.kind) !== route) continue;
      const at = itemPoint(item); if (!at) { issue('no-position', `${id} has no position`); continue; }
      if (waterDepthAt(at.x, at.z) > .05) issue('part-in-water', `${id} at ${fmt(at)} lies in water`);
      const plan = planCoarse(door, at);
      if (!plan) issue('unreachable-on-foot', `${id} at ${fmt(at)} cannot be reached from the cabin on foot without swimming or climbing cliffs`);
      else { const row = result.parts.find(p => p.part === item.part); if (row) row.route = Math.round(plan.length); }
    }
    void cabin;
  }

  // ---- what to do next ------------------------------------------------------------------------------------------------------------------
  const lyingParts = pred => Object.entries(S().items).filter(([, i]) => i.part && i.status === 'world' && pred(i));
  const groundItem = (id, item) => interaction.position('pickup:' + id) ?? itemPoint(item);
  const nearest = list => list.map(([id, i]) => ({ id, d: flat(pos, groundItem(id, i) ?? pos) })).sort((a, b) => a.d - b.d)[0]?.id;
  // After a missed flight the first can to reappear may be the one
  // originally used at the relay. The two cans are interchangeable.
  const padParts = () => {
    const wanted = lyingParts(i => i.part.startsWith('pad'));
    if (S().pad.fuel < O.PAD_RESERVE && !O.carries(S(), me, 'jerry') && !wanted.some(([, i]) => i.kind === 'jerry')) {
      const can = lyingParts(i => i.kind === 'jerry')[0];
      if (can && O.generatorHours(S()) > 0) wanted.push(can);
    }
    return wanted;
  };
  /** The hours to dawn the pad's work needs, roughly: a generous walk over what is left, at 2.5 m/s. */
  function padEstimateHours() {
    const points = [pos];
    for (const [id, i] of padParts()) points.push(groundItem(id, i));
    points.push(need('landing-pad', 'switch'));
    let d = 0; for (let i = 1; i < points.length; i++) d += flat(points[i - 1], points[i]) * 1.4;
    return d / (walking() ? 1.8 : 3) / 60 + .15;
  }

  let padFirst = false;
  // Only collect parts from cases the walker opened. Once a station is ready
  // the diagnostic walker can take over for the repair.
  function scoutCase() {
    const s = S(), r = s.repairs;
    if (route === 'mine' && r.drainedAt === null && (r.belt || O.carries(s, me, 'belt'))) return;
    const wanted = (route === 'boat' ? ['cord', 'patch'] : ['belt', 'wheel']).filter(k => !r[k] && !O.carries(s, me, k));
    if (!wanted.length) return;
    const visible = Object.entries(foundInCases(s.items, s.searched)).find(([, item]) => wanted.includes(item.kind));
    if (visible) return { name: 'take ' + visible[0], run: () => pickup(visible[0]) };
    const job = route === 'boat' ? 'boat' : wanted.includes('belt') ? 'belt' : 'wheel';
    const site = nextCase(job, s.searched, routeClue(s, route));
    const next = interaction.entries().find(e => e.enabled && e.id === 'case:' + site);
    if (!next) throw new Fatal('not-found', site ? 'no searchable case at ' + site : 'all cases searched for ' + wanted.join(', '));
    return { name: 'search ' + next.id, run: () => {
      getTo(next.position, { reach: 1.9 });
      openCase(next.id);
    } };
  }
  // Follow a diagnostic target. Never give the bot a part, a finished repair
  // or a teleport. Waiting consumes simulation time and the Listener can interrupt work.
  function followGuide() {
    const g = goal({ state: S(), me, player: pos, route, torch: world.flashlight.owned, briefed: true,
      locate: id => interaction.position(id) });
    if (!g.id || !g.target) throw new Fatal('no-guidance', g.title);
    if (g.id.startsWith('pickup:')) return { name: g.title, run: () => pickup(g.id.slice(7)) };
    return { name: g.title, run: () => {
      getTo(g.target, { reach: 2.2 });
      if (g.id === 'exit:stern' && S().repairs.lastPull !== null) walker.wait(O.STARTER_SECONDS + .2);
      if (g.id === 'exit:gallery' && S().repairs.wheel && O.draining(S())) walker.wait((S().repairs.drainedAt - S().clock) * 60 + .6);
      const effects = click(g.target, g.id);
      if (!effects.length) throw new Fatal('no-effect', g.title + ' did not complete');
    } };
  }
  function decide() {
    const s = S();
    if (!O.hasPack(s, me)) return { name: 'take the backpack', expect: /choose your escape/i, run: () => pickup(Object.keys(s.items).find(k => s.items[k].kind === 'backpack')) };
    if (!world.flashlight.owned) return { name: 'take the flashlight', expect: /choose your escape/i, run: () => {
      const bench = interaction.position('flashlight');
      getTo(bench, { reach: 1.9 });
      click(bench, 'flashlight');
      if (!world.flashlight.owned) throw new Fatal('no-torch', 'the porch pickup did not give the flashlight');
    } };
    if (s.boardRead === false) return { name: 'read the notice board', expect: /notice board/i, run: () => { readBoard(); selected = route; preflight(); } };
    if (route !== 'helicopter') return (search && scoutCase()) || followGuide();
    const cached = Object.entries(s.items).find(([, i]) => i.status === 'banked' && i.bank === 'pad');
    if (cached) return { name: 'return to the pad crate', run: () => retrieve(cached[0]) };
    if (s.phase !== 'signalSent') {
      const left = O.FUSE_SLOTS - O.insertedFuses(s), hours = O.generatorHours(s);
      const fuses = lyingParts(i => i.kind === 'fuse');
      // A fuse in hand goes to the box; with more to find the player takes them all in one trip (the pack has room).
      if (O.carries(s, me, 'fuse') && left > 0 && (fuses.length === 0 || O.insertedFuses(s) + kindsCarriedCount('fuse') >= O.FUSE_SLOTS)) return { name: 'fit the fuses', expect: /fuses.*carried/i, run: deliverFuses };
      if (left > 0 && fuses.length) return { name: `fetch ${nearest(fuses)}`, expect: /fuse/i, run: () => pickup(nearest(fuses)) };
      if (left > 0 && !O.carries(s, me, 'fuse')) throw new Fatal('no-fuses', `${left} fuse slots are empty and none lies anywhere`);
      const padWork = padParts().length > 0 || ['bulbs', 'cable'].some(k => O.carries(s, me, k)) && !O.padReady(s) || (O.carries(s, me, 'jerry') && s.pad.fuel < O.PAD_RESERVE);
      if (!padWork) padFirst = false;
      if (O.carries(s, me, 'jerry') && hours <= 0 && !s.generator.running && !padFirst) return { name: 'fuel the relay generator', expect: /relay fuel carried/i, run: refuelRelay };
      // Starting the generator and then walking off to the pad would burn its 4 h: when dawn is too near for the pad's work, that first.
      if (left === 0 && !s.generator.running && padWork && (padFirst || O.nextDawn(absHours()) - absHours() < padEstimateHours() + 1.5)) return { name: 'ready the pad before calling (too close to dawn)', expect: null, run: () => { padFirst = true; fetchPadParts(); } };
      if (left === 0 && hours > 0 && !s.generator.running && s.phase !== 'powered') return { name: 'start the relay generator', expect: /relay fuel ready/i, run: startRelay };
      if (s.phase === 'powered') return { name: 'call the helicopter', expect: /radio ready/i, run: callHeli };
      if (hours <= 0 && !O.carries(s, me, 'jerry')) {
        const cans = lyingParts(i => i.kind === 'jerry' && i.part === 'call-fuel');
        if (cans.length) return { name: `fetch ${cans[0][0]}`, expect: /fuel|generator/i, run: () => pickup(cans[0][0]) };
        throw new Fatal('no-fuel', 'the generator has no fuel and the can is gone');
      }
      throw new Fatal('stuck-plan', `no next step before the call (phase ${s.phase}, fuses left ${left}, generator ${hours} h, carrying ${kindsCarried()})`);
    }
    // The call is made.
    if (s.generator.running && !['landed', 'circling'].includes(s.helicopter.status)) return { name: 'switch the generator off', expect: /radio called/i, run: stopRelay };
    if (s.helicopter.status === 'gone') throw new Fatal('helicopter-gone', `the helicopter left (${eventLog.filter(e => e.type === 'helicopter-left').map(e => e.reason)}) and the call has to be made again`);
    const carriedPad = ['bulbs', 'cable', 'jerry'].some(k => O.carries(s, me, k));
    const lacking = padParts();
    if (lacking.length) return { name: `fetch ${nearest(lacking)}`, expect: /pad/i, run: () => pickup(nearest(lacking)) };
    if (carriedPad) return { name: 'fit the pad', expect: /pad/i, run: () => { if (bank && !result.banked) { result.banked = true; bankProbe(); } deliverPad(); } };
    if (O.padReady(s) && !s.pad.lit) return { name: 'light the pad', expect: /pad/i, run: lightPad };
    if (missFlight && s.helicopter.calls === 1 && s.pad.lit) return { name: 'miss the helicopter and let the pad run dry', run: () => {
      walker.wait(s.pad.fuel * 60 + 1);
      if (!eventLog.some(e => e.type === 'helicopter-left') || S().pad.lit || S().pad.fuel > 0) throw new Fatal('no-missed-flight', 'the first flight never left');
      result.missedFlight = { at: clockText(absHours()), restored: padParts().map(([id]) => id) };
    } };
    if (s.pad.lit || ['landed', 'circling'].includes(s.helicopter.status)) return { name: 'board the helicopter', expect: /lights|lit ring|helicopter/i, run: boardHeli };
    throw new Fatal('stuck-plan', `no next step after the call (pad ${JSON.stringify(s.pad)}, carrying ${kindsCarried()}, helicopter ${s.helicopter.status})`);
  }
  function fetchPadParts() {
    const lacking = padParts();
    if (lacking.length) { pickup(nearest(lacking)); return; }
    deliverPad();
  }
  function lightPad() {
    const s = S(), { lever } = padSpot();
    // Test the same hold that skips the long wait. An approaching Listener can prevent it.
    getTo(lever, { reach: 1.9 });
    const arrives = s.helicopter.arrives ?? O.nextDawn(absHours());
    if (O.watchUntil(S()) !== undefined && arrives - absHours() > 1.06) {
      click(lever, 'pad:switch', { name: 'keep watch' });
      if (!creature && !result.watch) throw new Fatal('watch-failed', 'holding the pad switch did not advance to first light');
    }
    const lightAt = arrives - Math.min(40 / 60, Math.max(0, S().pad.fuel - O.PAD_RESERVE));
    while (absHours() < lightAt) walker.wait(.5);
    const events = click(lever, 'pad:switch', { name: 'switch the pad lights on' });
    sawEvent(events, 'pad-lights', 'switch the pad lights on');
    result.litAt = clockText(absHours());
  }
  function boardHeli() {
    const heli = dbg.helicopter;
    const arrives = S().helicopter.arrives ?? O.nextDawn(absHours());
    // The switch is outside the ring. Follow the watch prompt and walk into
    // the light, leaving the centre clear until the aircraft has touched down.
    const pad = L.LANDING_PAD;
    if (flat(pos, pad) > 20) {
      const r = walker.goTo(pad.x, pad.z, { radius: 12 });
      if (!r.ok) throw new Fatal('pad-unreachable', r.reason);
    }
    if (flat(pos, pad) >= 6) {
      const r = walker.reachGoal((x, y, z) => Math.hypot(x - pad.x, z - pad.z) <= 5.5, pad);
      if (!r.ok) throw new Fatal('pad-unreachable', r.reason);
    }
    result.waitRadius = +flat(pos, pad).toFixed(2);
    let landedSince, lastPhase;
    for (let guard = 0; guard < 4000; guard++) {
      const s = S();
      if (s.phase === 'escaped') return;
      if (heli.phase !== lastPhase) { (result.heliPhases ??= []).push(`${heli.phase}@${clockText(absHours())}+${seconds.toFixed(0)}s status ${s.helicopter.status}`); lastPhase = heli.phase; }
      if (s.helicopter.status === 'landed' && landedSince === undefined) {
        landedSince = seconds; result.approachAt = clockText(absHours());
        if (!world2.touchdown) checkHud(/helicopter descending/i, 'the doors are still in the air');
      }
      if (s.helicopter.status === 'gone') {
        const reason = eventLog.findLast(e => e.type === 'helicopter-left')?.reason;
        if (!result.caught) throw new Fatal('helicopter-left', `it left (${reason}) before boarding, visual phase ${heli.phase}`);
        result.notes.push(`rescue missed after being caught (${reason}), call again`);
        return;
      }
      if (s.helicopter.status === 'landed' && heli.phase === 'landed') {
        const doors = heli.doors(), door = flat(pos, doors.left) < flat(pos, doors.right) ? doors.left : doors.right;
        checkHud(/Board the helicopter/i, 'the helicopter is down');
        result.landedAt = clockText(absHours());
        result.descentSeconds = +(seconds - landedSince).toFixed(1);
        result.boardWindow = +Math.max(0, (Math.min(s.helicopter.until, s.clock + s.pad.fuel) - absHours()) * 60).toFixed(1);
        getTo(door, { reach: 2.4 });
        sawEvent(click(door, 'helicopter:', { name: 'board the helicopter' }), 'escaped', 'board the helicopter');
        return;
      }
      if (landedSince === undefined && s.pad.lit && s.helicopter.status === 'circling') checkHud(/pad lights/i, 'it is circling over the lit pad');
      walker.wait(.5);
      if (absHours() > arrives + 2) throw new Fatal('helicopter-never-came', `it was due ${clockText(arrives)} and by ${clockText(absHours())} had not landed (status ${s.helicopter.status})`);
    }
    throw new Fatal('helicopter-never-came', 'waited out the guard');
  }

  // Exercise the real departure motion and finish latch without a renderer.
  function checkEnding() {
    let first;
    const camera = world.camera;
    for (let i = 0; i < 8 / FRAME && !world2.finished; i++) {
      world2.update({ dt: FRAME, time: seconds, player: walker.pos, darkness: darknessAt(hours), active: false, simulate: false });
      if (!world2.ended) throw new Fatal('no-ending', 'an accepted escape did not start a departure');
      if (![...camera.position.toArray(), ...camera.quaternion.toArray()].every(Number.isFinite)) {
        throw new Fatal('invalid-camera', 'non-finite departure camera');
      }
      first ??= camera.position.clone();
    }
    if (!world2.finished) throw new Fatal('no-ending', 'departure did not finish');
    result.rideMetres = +first.distanceTo(camera.position).toFixed(2);
    if (result.rideMetres < .5) issue('no-motion', 'the camera stayed still at the exit');
  }

  // ---- play ----------------------------------------------------------------------------------------------------------------------------------
  const finish = () => {
    result.escaped = S().phase === 'escaped';
    if (result.escaped) run.won();
    result.hours = +run.state().elapsed.toFixed(2); result.day = run.day;
    result.metres = Math.round(walker.stats.walked); result.seconds = Math.round(seconds);
    result.fine = walker.stats.fine; result.replans = walker.stats.replans;
    if (result.threat) {
      const { threat } = result;
      if (threat.nearest !== null) threat.nearest = +threat.nearest.toFixed(1);
      threat.secondsNear = +threat.secondsNear.toFixed(1);
      threat.sounds = {};
      for (const e of world.sounds) threat.sounds[e.kind] = (threat.sounds[e.kind] ?? 0) + 1;
    }
  };
  try {
    if (objectives.stats().hooksMissing.length) issue('hooks-missing', `the runtime lacked hooks: ${objectives.stats().hooksMissing.join(', ')}`);
    checkHud(/choose your escape/i, 'at the start of the run');
    const progress = new Map();
    for (let n = 1; n <= 160; n++) {
      step = { n, name: 'deciding' };
      let next;
      try { next = decide(); } catch (e) { if (e instanceof Fatal) { issue(e.kind, e.detail); break; } throw e; }
      step = { n, name: next.name };
      result.timeline.push({ n, step: next.name, at: clockText(absHours()), seconds: Math.round(seconds), metres: Math.round(walker.stats.walked), hud: hud().title });
      if (trace) console.error(`#${n} ${clockText(absHours())} ${next.name}`);
      const seen = (progress.get(next.name) ?? 0) + 1; progress.set(next.name, seen);
      if (seen > 6 && !/pull|wait/.test(next.name)) { issue('no-progress', `"${next.name}" was tried ${seen} times`, false); break; }
      checkHud(next.expect, `about to ${next.name}`);
      try { next.run(); }
      catch (e) {
        if (e instanceof Caught) continue;
        if (e instanceof Fatal) { issue(e.kind, e.detail); break; }
        throw e;
      }
      result.steps = n;
      if (S().phase === 'escaped') break;
    }
    finish();
    if (result.escaped) {
      checkEnding();
      checkHud(/Off the island/i, 'after escape');
      if (S().repairs.exit !== route) issue('wrong-exit', S().repairs.exit);
      if (missFlight && S().helicopter.calls < 2) issue('no-recall', 'the flight recovery path was not exercised');
      for (const [id, item] of Object.entries(S().items)) if (item.part && routeOf(item.kind) === route && item.status !== 'used') issue('part-unused', `${id} (${item.part}) is ${item.status} after the escape`);
      const boardAfter = T.boardLines(S()).filter(l => !l.startsWith(T.BOARD_HEADING));
      if (route === 'helicopter' && (boardAfter.length !== 7 || boardAfter.some(l => !/fitted$/.test(l)))) issue('board-final', `after the escape the board reads ${JSON.stringify(boardAfter)}`);
    } else if (!result.issues.length) issue('not-escaped', 'the run ended without escaping');
  } catch (e) {
    finish();
    if (e instanceof Lost) issue('run-lost', `${e.message}: the run was lost at ${clockText(absHours())} (${result.steps} steps in, step "${step.name}")`);
    else if (e instanceof Fatal) issue(e.kind, e.detail);
    else issue('crash', `${e.stack ?? e}`);
  } finally {
    Math.random = realRandom; console.warn = realWarn;
  }
  result.ok = result.escaped && result.issues.length === 0;
  result.warnings = warnings.slice(0, 5);
  result.stats = { ...walker.stats };
  result.refusals = refusals().map(e => `${e.action}:${e.reason}`);
  world.dispose();
  return result;
}
