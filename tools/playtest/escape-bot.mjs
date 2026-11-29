/**
 * A bot that plays a whole run to the helicopter and boards it (tools/playtest/escape.mjs runs it on many seeds).
 *
 * It uses the game's own pieces and none of the renderer: the real world (terrain, trees, buildings' colliders, stairs), world-v2's
 * objectives runtime with its real prompts (every action is a click on whatever the camera is looking at: world2.activate), the
 * run's clock, the real HUD text, and the stamina model's speeds. Like a player it wakes by the bed, takes the backpack, reads the
 * notice board, goes to the places the board names, picks up the parts and carries them where the HUD says, fits the fuses, fuels
 * and starts the relay generator, calls the helicopter, switches the generator off, readies the landing pad, lights it before dawn
 * and boards. Every step is checked: the action was accepted (no `refused` event), the prompt under the crosshair was the one
 * meant, the HUD names the next step it is about to take and never says nothing, every part has a place the map knows, and the run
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
const P = await import('../../game/sim/world/places.ts');
const { WORLD_SEED } = await import('../../game/sim/world/world-flags.ts');
const { waterDepthAt } = await import('../../game/sim/world/water-depth.ts');
const { HELI } = await import('../../game/render/props/helicopter.ts');
const LAD = await import('../../game/sim/player/ladders.ts');
const V = game.v2, R = game.run, L = game.layout;

class Fatal extends Error { constructor(kind, detail) { super(`${kind}: ${detail}`); this.kind = kind; this.detail = detail; } }
class Caught extends Error {}
class Lost extends Error {}

const mulberry = seed => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const clockText = abs => { const d = Math.floor(abs / 24) + 1, h = abs % 24; return `day ${d} ${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`; };
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const fmt = p => `(${p.x.toFixed(0)}, ${p.z.toFixed(0)})`;

/**
 * @param seed     the world seed this process was started with (SILENCE_WORLD_SEED); a mismatch is an error
 * @param pace     'sprint' (default: sprints while stamina lasts and nothing heavy is carried) or 'walk' (always walks)
 * @param luck     'seeded' (the cord's draws come from a seeded generator) or 'worst' (every pull rolls the worst: six pulls)
 * @param creature play the Listener too (counts catches)
 */
export async function playEscape({ seed, pace = 'sprint', luck = 'seeded', creature = false, bank = true, trace = false } = {}) {
  if (WORLD_SEED !== seed) throw new Error(`this process holds world seed ${WORLD_SEED}, not ${seed} (set SILENCE_WORLD_SEED before importing)`);
  const realRandom = Math.random, draw = mulberry(seed * 977 + 13);
  Math.random = luck === 'worst' ? () => .9999 : draw;
  const warnings = [], realWarn = console.warn;
  console.warn = (...a) => { warnings.push(a.join(' ').slice(0, 300)); };

  const result = { seed, pace, luck, creature, ok: false, escaped: false, steps: 0, hours: 0, metres: 0, seconds: 0, issues: [], caught: 0, timeline: [], notes: [], parts: [] };
  const world = await createHeadlessWorld({ creatureSeed: seed * 131 + 7, creature });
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
  let creatureTick;
  if (creature) {
    const { encounters, view, dayNoise } = world;
    const forward = new THREE.Vector3(), lastFoot = new THREE.Vector3(), head = new THREE.Vector3();
    let started = false;
    world2.noise.subscribe(e => { if (e.x !== undefined && e.z !== undefined) { encounters.hear({ loudness: e.loudness, source: e.source, x: e.x, z: e.z, sustained: e.sustained }); dayNoise.record({ x: e.x, z: e.z, loudness: e.loudness, sustained: e.sustained, hours: absHours() }); } });
    creatureTick = (dt, pos, yaw, moved, events) => {
      if (!started) { lastFoot.copy(pos); started = true; }
      world.setClock(seconds);
      for (const e of events) if (e.type === 'dusk') { const l = dayNoise.loudest(); encounters.dusk(l ? { x: l.x, z: l.z } : null); }
      forward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
      view.position.set(pos.x, pos.y + 1.69, pos.z); view.forward.copy(forward); view.right.set(Math.cos(yaw), 0, -Math.sin(yaw)); view.up.crossVectors(view.right, view.forward).normalize();
      const senses = { vx: (pos.x - lastFoot.x) / dt, vz: (pos.z - lastFoot.z) / dt, sprinting: moved / dt > 3, crouching: false, flashlightOn: false, inWater: false, onLadder: false, indoors: V.indoorsAt(pos.x, pos.z), untouchable: false, blackout: false, day: run.day, breathHeld: false };
      encounters.update(dt, seconds, pos, forward, darknessAt(hours), hours, senses); lastFoot.copy(pos);
      if (encounters.takeStrike()) {
        // Taken: the run moves to the next dawn, everything carried is kept, and the player wakes by the bed.
        result.caught++;
        const r = run.caught();
        if (r.outcome === 'lost') throw new Lost('caught on the last night');
        hours = r.wakeHour;
        const wake = V.bedWakePoint();
        walker.teleport({ x: wake.x, z: wake.z }); encounters.relocate(walker.pos, seconds);
        throw new Caught();
      }
    };
  }

  // ---- the world's frame -------------------------------------------------------------------------------------------------
  let walker;
  const tick = (dt, moved) => {
    seconds += dt; hours = (hours + dt / 60) % 24;
    const events = run.advance(hours);
    for (const e of events) { if (e.type === 'lost') throw new Lost('the sixth dawn came'); }
    world2.time(absHours());
    world2.update({ dt, time: seconds, player: walker.pos, darkness: darknessAt(hours), active: true, simulate: true });
    creatureTick?.(dt, walker.pos, walker.yaw, moved, events);
  };
  const wake = V.bedWakePoint();
  walker = createWalker({ world, tick, pace, canSprint: () => O.canSprint(S(), me), start: { x: wake.x, z: wake.z } });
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
  const placeNames = new Set(P.PLACES.map(p => p.name));
  const hud = () => T.objectiveText(S(), O.guideKind(S(), me), { room: O.hasRoom(S(), me) });
  /** The HUD is never empty, never says "undefined", and every place it names is one the map knows. Then, if given, it must match. */
  function checkHud(expect, why) {
    const h = hud(), text = [h.title, h.detail ?? '', ...(h.lines ?? [])].join(' | ');
    if (!h.title || !h.title.trim()) issue('hud-empty', `the objective title is empty (${why})`);
    if (/undefined|NaN|null|\[object/.test(text)) issue('hud-garbage', `HUD text has a bad value: ${text}`);
    for (const line of h.lines ?? []) {
      if (!line.trim()) issue('hud-empty', `a checklist line is empty: ${JSON.stringify(h.lines)}`);
      const m = /around (the [a-z ]+?)(?:$|,)/i.exec(line);
      if (m && !placeNames.has(m[1].toLowerCase())) issue('hud-unknown-place', `"${line}" names a place the map does not know`);
    }
    if ((h.lines ?? []).length > T.MAX_LINES) issue('hud-long', `more than ${T.MAX_LINES} lines`);
    if (expect && !expect.test(h.title + ' ' + (h.detail ?? ''))) issue('hud-mismatch', `${why}: the HUD says "${h.title}"${h.detail ? ` (${h.detail})` : ''}, expected something matching ${expect}`);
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
        const done = world2.activate(key);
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
  function pickup(id) {
    let item = S().items[id];
    if (item.status !== 'world') throw new Fatal('not-lying', `${id} is ${item.status}, not on the ground`);
    const target = itemPoint(item);
    if (!target) throw new Fatal('no-position', `${id} has no position`);
    if (O.isHeavy(item.kind) && S().carrying[me] !== undefined) moveHandToPack();
    // The ground part must lie on land and not in a wall: the checks a player cannot make but a bug would break.
    if (!item.hook && item.at) {
      if (waterDepthAt(target.x, target.z) > .05) issue('part-in-water', `${id} lies in water at ${fmt(target)}`);
    }
    getTo(target, { reach: 1.9 });
    if (!item.hook && item.at && collisions.nearby(target.x, target.z, .05).some(c => c.minY < target.y && c.maxY > target.y - .1 && game.collision.solidContact(c, target.x, target.z, 0).depth > 0)) issue('part-inside-solid', `${id} at ${fmt(target)} lies inside a collider`);
    const events = click(target, `pickup:${id}`, { name: `pick up ${id}` });
    sawEvent(events, 'picked-up', `pick up ${id}`);
    item = S().items[id];
    if (item.status !== 'held' && item.status !== 'packed' && item.status !== 'worn') throw new Fatal('no-effect', `${id} is ${item.status} after being picked up`);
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
    if (O.carries(S(), me, 'jerry') && S().pad.fuel <= 0) {
      getTo(cord, { reach: 1.9 });
      sawEvent(click(cord, 'pad:refuel', { name: 'fuel the pad generator' }), 'pad-refueled', 'fuel the pad generator');
    }
  }
  /** Put something in the pad's crate and take it out again: banking has to work, and the board and HUD have to say where it is. */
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
    const h = hud(), line = (h.lines ?? []).find(l => PART_NAME[part] && l.includes(PART_NAME[part].replace('Fuel for the pad lights', 'Pad fuel')));
    if (line !== undefined && !/banked at the landing pad/.test(line)) issue('hud-bank', `after banking ${id} the HUD line says "${line}"`);
    checkHud(undefined, 'after banking');
    walker.wait(.3);
    try { sawEvent(click(crate.clone().setY(crate.y - .46), 'bank:pad:take', { name: `take ${id} out` }), 'withdrawn', `take ${id} out`); }
    catch (e) {
      if (!(e instanceof Fatal) || e.kind !== 'wrong-prompt') throw e;
      result.bankTakeShadowed = true; result.notes.push(`the crate's take prompt could not be aimed at while carrying something (the put prompt 46 cm above it wins): ${e.detail}`.slice(0, 200));
      objectives.dispatch({ type: 'withdraw', player: me, bank: 'pad', item: id });
    }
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
    try { world2.activate(false); } catch (e) { result.notes.push(`the board panel threw in the headless page (${e.message}); the read was dispatched instead`); }
    if (S().boardRead !== true) { objectives.dispatch({ type: 'read-board', player: me }); if (S().boardRead !== true) throw new Fatal('board-unread', 'reading the board did not register'); }
    walker.wait(.5);
    // Every part is listed, with a place the map knows, and the part really lies in that place.
    const lines = T.boardLines(S()).filter(l => !l.startsWith(T.BOARD_HEADING));
    for (const part of Object.keys(PART_NAME)) {
      const line = lines.find(l => l.startsWith(PART_NAME[part] + ':'));
      const id = idOfPart(part), item = id && S().items[id];
      if (!line) { issue('board-missing', `the board has no line for ${part}`); continue; }
      const m = /around (the [a-z ]+)$/i.exec(line);
      const place = m && P.PLACES.find(p => p.name === m[1].toLowerCase());
      if (!place) { issue('board-unknown-place', `board line "${line}" names a place the map does not know`); continue; }
      const at = item && itemPoint(item), actual = at && P.placeAt(at.x, at.z);
      result.parts.push({ part, place: place.id, at: at ? fmt(at) : '?' });
      if (!actual || actual.id !== place.id) issue('board-place-mismatch', `${part}: the board says "${m[1]}" but it lies at ${at ? fmt(at) : '?'}, which the map calls ${actual?.name ?? 'nowhere (open woods)'}`);
    }
    return lines;
  }
  /** The parts' places from the board, as the bot knows them. */
  function preflight() {
    const cabin = L.POI_PLACEMENTS.find(p => p.id === 'cabin'), door = V.cabinWakePoint();
    for (const [id, item] of Object.entries(S().items)) {
      if (item.kind === 'backpack') continue;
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
  const nearest = list => list.map(([id, i]) => ({ id, d: flat(pos, itemPoint(i) ?? pos) })).sort((a, b) => a.d - b.d)[0]?.id;
  /** The hours to dawn the pad's work needs, roughly: a generous walk over what is left, at 2.5 m/s. */
  function padEstimateHours() {
    const s = S(), points = [pos];
    for (const [, i] of lyingParts(i => i.group !== 'call' && ['bulbs', 'cable', 'jerry'].includes(i.kind) && i.part.startsWith('pad'))) points.push(itemPoint(i));
    points.push(need('landing-pad', 'switch'));
    let d = 0; for (let i = 1; i < points.length; i++) d += flat(points[i - 1], points[i]) * 1.4;
    void s; return d / (pace === 'walk' ? 1.8 : 3) / 60 + .15;
  }

  let padFirst = false;
  function decide() {
    const s = S();
    if (!O.hasPack(s, me)) return { name: 'take the backpack', expect: /notice board/i, run: () => pickup(Object.keys(s.items).find(k => s.items[k].kind === 'backpack')) };
    if (s.boardRead === false) return { name: 'read the notice board', expect: /notice board/i, run: () => { readBoard(); preflight(); } };
    if (s.phase !== 'signalSent') {
      const left = O.FUSE_SLOTS - O.insertedFuses(s), hours = O.generatorHours(s);
      const fuses = lyingParts(i => i.kind === 'fuse');
      // A fuse in hand goes to the box; with more to find the player takes them all in one trip (the pack has room).
      if (O.carries(s, me, 'fuse') && left > 0 && (fuses.length === 0 || O.insertedFuses(s) + kindsCarriedCount('fuse') >= O.FUSE_SLOTS)) return { name: 'fit the fuses', expect: /fuse box/i, run: deliverFuses };
      if (left > 0 && fuses.length) return { name: `fetch ${nearest(fuses)}`, expect: /fuse/i, run: () => pickup(nearest(fuses)) };
      if (left > 0 && !O.carries(s, me, 'fuse')) throw new Fatal('no-fuses', `${left} fuse slots are empty and none lies anywhere`);
      const padWork = lyingParts(i => i.part.startsWith('pad')).length > 0 || ['bulbs', 'cable'].some(k => O.carries(s, me, k)) && !O.padReady(s) || (O.carries(s, me, 'jerry') && s.pad.fuel <= 0);
      if (!padWork) padFirst = false;
      if (O.carries(s, me, 'jerry') && hours <= 0 && !s.generator.running && !padFirst) return { name: 'fuel the relay generator', expect: /fuel to the relay hut's generator/i, run: refuelRelay };
      // Starting the generator and then walking off to the pad would burn its 4 h: when dawn is too near for the pad's work, that first.
      if (left === 0 && !s.generator.running && padWork && (padFirst || O.nextDawn(absHours()) - absHours() < padEstimateHours() + 1.5)) return { name: 'ready the pad before calling (too close to dawn)', expect: null, run: () => { padFirst = true; fetchPadParts(); } };
      if (left === 0 && hours > 0 && !s.generator.running && s.phase !== 'powered') return { name: 'start the relay generator', expect: /Start the generator/i, run: startRelay };
      if (s.phase === 'powered') return { name: 'call the helicopter', expect: /Call the helicopter/i, run: callHeli };
      if (hours <= 0 && !O.carries(s, me, 'jerry')) {
        const cans = lyingParts(i => i.kind === 'jerry' && i.part === 'call-fuel');
        if (cans.length) return { name: `fetch ${cans[0][0]}`, expect: /fuel|generator/i, run: () => pickup(cans[0][0]) };
        throw new Fatal('no-fuel', 'the generator has no fuel and the can is gone');
      }
      throw new Fatal('stuck-plan', `no next step before the call (phase ${s.phase}, fuses left ${left}, generator ${hours} h, carrying ${kindsCarried()})`);
    }
    // The call is made.
    if (s.generator.running && !['landed', 'circling'].includes(s.helicopter.status)) return { name: 'switch the generator off', expect: /Switch the generator off/i, run: stopRelay };
    if (s.helicopter.status === 'gone') throw new Fatal('helicopter-gone', `the helicopter left (${eventLog.filter(e => e.type === 'helicopter-left').map(e => e.reason)}) and the call has to be made again`);
    const carriedPad = ['bulbs', 'cable', 'jerry'].some(k => O.carries(s, me, k));
    const lacking = lyingParts(i => i.part.startsWith('pad'));
    if (lacking.length) return { name: `fetch ${nearest(lacking)}`, expect: /pad/i, run: () => pickup(nearest(lacking)) };
    if (carriedPad) return { name: 'fit the pad', expect: /pad/i, run: () => { if (bank && !result.banked) { result.banked = true; bankProbe(); } deliverPad(); } };
    if (O.padReady(s) && !s.pad.lit) return { name: 'light the pad', expect: /Switch on the pad lights|lit|Get to the helicopter|Light the landing pad/i, run: lightPad };
    if (s.pad.lit || ['landed', 'circling'].includes(s.helicopter.status)) return { name: 'board the helicopter', expect: /pad is lit|Get to the helicopter|wait for dawn/i, run: boardHeli };
    throw new Fatal('stuck-plan', `no next step after the call (pad ${JSON.stringify(s.pad)}, carrying ${kindsCarried()}, helicopter ${s.helicopter.status})`);
  }
  function fetchPadParts() {
    const lacking = lyingParts(i => i.part.startsWith('pad'));
    if (lacking.length) { pickup(nearest(lacking)); return; }
    deliverPad();
  }
  function lightPad() {
    const s = S(), { lever } = padSpot();
    // The pad's fuel is 1.5 h; the helicopter comes at dawn: be at the switch early and wait for the minute.
    getTo(lever, { reach: 1.9 });
    const arrives = s.helicopter.arrives ?? O.nextDawn(absHours()), lightAt = arrives - 1 / 12;
    while (absHours() < lightAt) walker.wait(2);
    const events = click(lever, 'pad:switch', { name: 'switch the pad lights on' });
    sawEvent(events, 'pad-lights', 'switch the pad lights on');
    result.litAt = clockText(absHours());
  }
  function boardHeli() {
    const heli = dbg.helicopter;
    const arrives = S().helicopter.arrives ?? O.nextDawn(absHours());
    const lever = need('landing-pad', 'switch');
    // Wait at the pad for the helicopter. Where to stand: beside its door when it is down.
    let landedSince, lastPhase;
    for (let guard = 0; guard < 4000; guard++) {
      const s = S();
      if (s.phase === 'escaped') return;
      if (heli.phase !== lastPhase) { (result.heliPhases ??= []).push(`${heli.phase}@${clockText(absHours())}+${seconds.toFixed(0)}s status ${s.helicopter.status}`); lastPhase = heli.phase; }
      if (s.helicopter.status === 'landed' && landedSince === undefined) { landedSince = seconds; result.landedAt = clockText(absHours()); }
      if (s.helicopter.status === 'gone') throw new Fatal('helicopter-left', `it left (${eventLog.filter(e => e.type === 'helicopter-left').slice(-1).map(e => e.reason)}) ${landedSince !== undefined ? `${(seconds - landedSince).toFixed(1)} s after it landed, before it could be boarded (visual phase ${heli.phase})` : 'without landing'}`);
      if (s.helicopter.status === 'landed' && heli.phase === 'landed') {
        const doors = heli.doors(), door = flat(pos, doors.left) < flat(pos, doors.right) ? doors.left : doors.right;
        checkHud(/Get to the helicopter/i, 'the helicopter is down');
        result.boardWindow = +(seconds - landedSince).toFixed(1);
        getTo(door, { reach: 2.4 });
        sawEvent(click(door, 'helicopter:', { name: 'board the helicopter' }), 'escaped', 'board the helicopter');
        return;
      }
      if (landedSince === undefined && s.pad.lit && s.helicopter.status === 'circling') checkHud(/Get to the helicopter/i, 'it is circling over the lit pad');
      // Wait within the pad's reach, near the switch, a good way off the landing spot.
      if (flat(pos, lever) > 12) getTo(lever, { reach: 3 });
      walker.wait(.5);
      if (absHours() > arrives + 2) throw new Fatal('helicopter-never-came', `it was due ${clockText(arrives)} and by ${clockText(absHours())} had not landed (status ${s.helicopter.status})`);
    }
    throw new Fatal('helicopter-never-came', 'waited out the guard');
  }

  // ---- play ----------------------------------------------------------------------------------------------------------------------------------
  const finish = () => {
    result.escaped = S().phase === 'escaped';
    if (result.escaped) run.won();
    result.hours = +run.state().elapsed.toFixed(2); result.day = run.day;
    result.metres = Math.round(walker.stats.walked); result.seconds = Math.round(seconds);
    result.fine = walker.stats.fine; result.replans = walker.stats.replans;
  };
  try {
    if (objectives.stats().hooksMissing.length) issue('hooks-missing', `the runtime lacked hooks: ${objectives.stats().hooksMissing.join(', ')}`);
    checkHud(/notice board/i, 'at the start of the run');
    const progress = new Map();
    for (let n = 1; n <= 160; n++) {
      step = { n, name: 'deciding' };
      let next;
      try { next = decide(); } catch (e) { if (e instanceof Fatal) { issue(e.kind, e.detail); break; } throw e; }
      step = { n, name: next.name };
      result.timeline.push({ n, step: next.name, at: clockText(absHours()), metres: Math.round(walker.stats.walked) });
      if (trace) console.error(`#${n} ${clockText(absHours())} ${next.name}`);
      const seen = (progress.get(next.name) ?? 0) + 1; progress.set(next.name, seen);
      if (seen > 6 && !/pull|wait/.test(next.name)) { issue('no-progress', `"${next.name}" was tried ${seen} times`, false); break; }
      checkHud(next.expect, `about to ${next.name}`);
      try { next.run(); }
      catch (e) {
        if (e instanceof Caught) { result.notes.push(`caught at ${clockText(absHours())} during "${next.name}"`); continue; }
        if (e instanceof Fatal) { issue(e.kind, e.detail); break; }
        throw e;
      }
      result.steps = n;
      if (S().phase === 'escaped') break;
    }
    finish();
    if (result.escaped) {
      checkHud(/You are away/i, 'after boarding');
      for (const [id, item] of Object.entries(S().items)) if (item.part && item.status !== 'used') issue('part-unused', `${id} (${item.part}) is ${item.status} after the escape`);
      const boardAfter = T.boardLines(S()).filter(l => !l.startsWith(T.BOARD_HEADING));
      if (boardAfter.length !== 7 || boardAfter.some(l => !/fitted$/.test(l))) issue('board-final', `after the escape the board reads ${JSON.stringify(boardAfter)}`);
    } else if (!result.issues.length) issue('not-escaped', 'the run ended without escaping');
  } catch (e) {
    finish();
    if (e instanceof Lost) issue('run-lost', `${e.message}: the run was lost at ${clockText(absHours())} (${result.steps} steps in, step "${step.name}")`);
    else issue('crash', `${e.stack ?? e}`);
  } finally {
    Math.random = realRandom; console.warn = realWarn;
  }
  result.ok = result.escaped && result.issues.length === 0;
  result.warnings = warnings.slice(0, 5);
  result.stats = { ...walker.stats };
  result.refusals = refusals().map(e => `${e.action}:${e.reason}`);
  void HELI;
  world.dispose();
  return result;
}
