import type { Coop, Input, Snapshot } from './coop';
import type { WorldV2 } from '../render/props/world-v2';
import type { ObjectiveAction, ObjectiveEvent } from '../sim/objectives/objectives';
import { expectedItems, guestAction, near, readPose, reconcileParty, validPoint, type Mark, type Pose, type Sound } from '../sim/run/party';
import { createPebblePocket } from '../sim/player/pebble-pocket';
import { PEBBLE_CAPACITY } from '../sim/player/pebble';
import { pebbleSites } from '../sim/world/pebble-sites';
import { createFlarePocket, type BurningFlare } from '../sim/player/flare-pocket';
import { FLARE, type Position } from '../sim/player/flare';
import { flareSites } from '../sim/world/flare-sites';
import { createHideRooms } from '../sim/player/hide';
import { HIDE_SITES } from '../sim/world/world-layout';
import { surveyHeightAt } from '../sim/world/world';
import type { Point } from '../sim/objectives/guide';
import { NOISE } from '../sim/noise/noise-scale';

type ServerFrame = Pick<Snapshot, 'hours' | 'elapsed' | 'run' | 'body' | 'paused' | 'wake' | 'taken' | 'capture' | 'rescue'>;
type Hooks = {
  pose(): Pose; host(): ServerFrame; receive(frame: Snapshot): void; note(text: string): void;
  heard(sound: Sound): void; remoteSound(sound: Sound): void;
  roster(ids: readonly string[]): void; disconnected(reason: string): void;
  attending?(): number | undefined;
  pebblePicked?(): void;
  flarePicked?(): void;
  intent?(id: string, attending: number | undefined, request: Input['rescue'], receipt?: Input['receipt']): void;
  incapacitatedAt?(id: string): Pick<Pose,'x'|'y'|'z'> | undefined;
};
const distanceLimit: Record<string, number> = {
  stone: NOISE.alarm, footstep: .58, bicycle: .5, bell: NOISE.bell, flashlight: NOISE.torchClick, ladder: NOISE.ladderRung,
  landing: NOISE.sprintStep, water: .6, 'siren-wind': NOISE.sirenWind, hide: NOISE.hide, creak: NOISE.creak,
};
const STEP_MS = 80, FULL_MS = 450, SILENCE_MS = 2400;

/** Movement is local. One simulation owns scarce gear, the clock, the Listener and the run result. */
export function createPartyGame(channel: Coop, world: WorldV2, hooks: Hooks) {
  const others = new Map<string, Pose>(), pulled = new Map<string, number>();
  const poseAt = new Map<string, number>(), sentDoors = new Map<string, number>();
  let current: Snapshot | undefined, mark: Mark | undefined, markUntil = 0, last = -Infinity, full = -Infinity, dirty = true;
  let previousIds: string[] = [], active = false, bikeAt = 0, latest = 0, wake = 0, rescueVersion = -1;
  let pressed: number | undefined, attempt=0, published=0;
  let events: ObjectiveEvent[] = [], sounds: Sound[] = [];
  const pocket = createPebblePocket();
  let pocketVersion = -1, airborne: string | undefined;
  const pending = new Map<string, number>();
  const flarePocket = createFlarePocket();
  let flareVersion = -1;
  // A guest's requests the host has not answered yet, and its own throws, shown from the moment they leave the hand.
  const flaresPending = new Map<string, number>(), thrown = new Map<string, BurningFlare>();
  // One hiker to a hide; the host's word on who. A guest remembers its own request until the host answers.
  const rooms = createHideRooms();
  let roomsVersion = -1, claim: { id: string; at: number } | undefined;
  const finished = () => current?.run.status === 'lost' || current?.run.status === 'won' || world.objectiveState.phase === 'escaped';
  const waiting = () => channel.guest && !finished() && (!current || current.paused || performance.now() - latest > SILENCE_MS);
  const send = (payload: Omit<Input, 'pose'>) => {
    if (!current || !channel.online || finished()) return false;
    const pose = hooks.pose();
    const attending = active ? hooks.attending?.() : undefined;
    const release=pressed!==undefined && attending===undefined;
    if(attending!==pressed){pressed=attending;if(pressed!==undefined)attempt++;}
    const aid=attending?{attending,receipt:{attempt,seen:current.elapsed}}:release?{attending:0}:{};
    return channel.input({ ...payload, ...aid, pose: active ? pose : { ...pose, torch: false }, wake: current.wake }) !== false;
  };
  // A guest can be far outside the host's registered prompts. Check the actual seeded stone and its ground height.
  const withinReach = (pose: Pose, id: string, sites: readonly { id: string; x: number; z: number }[] = pebbleSites()) => {
    const site = sites.find(p => p.id === id);
    if (!site || !near(pose, site, 2.45)) return false;
    const dy = pose.y + (pose.crouch ? 1.05 : 1.69) - surveyHeightAt(site.x, site.z) - .05;
    return Math.hypot(pose.x - site.x, dy, pose.z - site.z) <= 2.55;
  };
  const canAct = () => active && !waiting() && !finished() && !hooks.incapacitatedAt?.(channel.me) && !hooks.attending?.() && !hooks.pose().bike;
  // Hide a requested pickup immediately, but only spend stones the host has confirmed. An older frame in flight
  // must not refill a just-thrown stone. Expire unconfirmed requests on a full snapshot after the silence timeout.
  const available = () => pocket.held(channel.me).filter(id => !pending.has(id));
  const pebbles = {
    taken: (id: string) => pocket.taken(id) || pending.has(id),
    count: () => pending.size ? available().length : pocket.held(channel.me).length,
    collect(id: string) {
      if (!canAct() || pebbles.taken(id) || pebbles.count() >= PEBBLE_CAPACITY || !withinReach(hooks.pose(), id)) return false;
      if (channel.guest) {
        if (!send({ pebble: { kind: 'take', id } })) return false;
        pending.set(id, performance.now()); return true;
      }
      if (!pocket.take(channel.me, id)) return false;
      hooks.pebblePicked?.(); return true;
    },
    toss() {
      const id = available()[0];
      if (!id || !canAct()) return false;
      if (channel.guest) {
        if (!send({ pebble: { kind: 'toss', id } })) return false;
        pending.set(id, performance.now());
      } else if (!pocket.spend(channel.me, id)) return false;
      airborne = id;
      return true;
    },
  };
  const handOf = (pose: Pose) => ({ x: pose.x, y: pose.y + (pose.crouch ? .8 : 1.44), z: pose.z });
  // Where a thrown flare could have landed from a hand: a few metres off, or a long drop from a tower.
  const couldLand = (pose: Pose, at: Position & { flight: number }) => validPoint(at) && Number.isFinite(at.y) && near(pose, at, 12) &&
    at.y - pose.y < 5 && pose.y - at.y < 20 && at.flight >= 0 && at.flight <= FLARE.flight;
  const myFlares = () => flarePocket.held(channel.me).filter(id => !flaresPending.has(id));
  const flares = {
    taken: (id: string) => flarePocket.taken(id) || flaresPending.has(id),
    count: () => flaresPending.size ? myFlares().length : flarePocket.held(channel.me).length,
    get burning() { return flarePocket.burning; },
    rings: () => flarePocket.rings(),
    update: (dt: number) => flarePocket.update(dt),
    /** Dawn. A guest waits for the host's word. */
    douse() { if (!channel.guest) flarePocket.douse(); },
    collect(id: string) {
      if (!canAct() || flares.taken(id) || flares.count() >= FLARE.carry || !withinReach(hooks.pose(), id, flareSites())) return false;
      if (channel.guest) {
        if (!send({ flare: { kind: 'take', id } })) return false;
        flaresPending.set(id, performance.now()); return true;
      }
      if (!flarePocket.take(channel.me, id)) return false;
      hooks.flarePicked?.(); return true;
    },
    /** Strike the next one and throw it from the hand to where it lands. */
    strike(to: Position & { flight: number }) {
      const id = myFlares()[0];
      if (!id || !canAct()) return false;
      const from = handOf(hooks.pose()), landing = { x: to.x, y: to.y, z: to.z, flight: to.flight };
      if (!channel.guest) return flarePocket.strike(channel.me, id, from, landing, performance.now());
      if (!send({ flare: { kind: 'strike', id, ...landing } })) return false;
      const own = { id, by: channel.me, from, ...landing, age: 0 };
      flaresPending.set(id, performance.now()); thrown.set(id, own); flarePocket.preview(own);
      return true;
    },
    /** Developer helpers, on the host: flares into the pocket, or one burning on the ground. */
    give(n: number) { if (!channel.guest) flarePocket.give(channel.me, n); },
    light(x: number, z: number) { if (!channel.guest) flarePocket.light(channel.me, { x, y: surveyHeightAt(x, z), z }); },
  };
  const hides = {
    who: rooms.who,
    of: rooms.of,
    list: rooms.list,
    enter(id: string) {
      const who = rooms.who(id);
      if (who !== undefined && who !== channel.me) return false;
      if (!channel.guest) return rooms.enter(channel.me, id);
      if (!send({ hide: { kind: 'enter', id } })) return false;
      claim = { id, at: performance.now() }; return true;
    },
    leave() {
      claim = undefined;
      if (channel.guest) send({ hide: { kind: 'leave' } }); else rooms.leave(channel.me);
    },
    /** A guest's hide the host gave to someone else, or never granted, or emptied at dawn. */
    refused(id: string) {
      if (!channel.guest) return false;
      const who = rooms.who(id);
      return who !== channel.me && (who !== undefined || claim?.id !== id || performance.now() - claim.at > SILENCE_MS);
    },
    /** Taken: it is empty again (the host's own call). */
    release(hiker: string) { if (!channel.guest) rooms.leave(hiker); },
    clear() { if (!channel.guest) rooms.clear(); },
  };
  const locate = (id: string) => world.interaction.position(id);
  const markSpot = (by: string, p: Point) => { mark = { x: p.x, z: p.z, by }; markUntil = performance.now() + 14_000; };
  const membership = (ids: string[]) => {
    const departing = previousIds.filter(id=>!ids.includes(id));
    const returned = departing.some(id=>world.objectiveState.carrying[id] || world.objectiveState.packs[id]?.some(Boolean));
    // A disconnected carrier leaves a passenger where they last stood.
    // Rescue needs that final pose, including when the host loses its socket.
    hooks.roster(ids);
    for (const id of others.keys()) if (!ids.includes(id)) { others.delete(id); pulled.delete(id); poseAt.delete(id); }
    if (mark && !ids.includes(mark.by)) mark = undefined;
    if (!channel.guest) {
      for (const id of departing) { pocket.leave(id); flarePocket.leave(id); rooms.leave(id); }
      world.objectives.setState(reconcileParty(world.objectiveState, ids)); dirty = true;
    }
    if (departing.length) hooks.note(returned ? 'A hiker left · gear returned to the cabin chest' : 'A hiker left');
    else if (previousIds.length && ids.length > previousIds.length) hooks.note('A hiker joined · ' + ids.length + ' / 4');
    previousIds = ids.slice();
  };
  channel.listen({
    roster: membership,
    closed(reason) {
      if (!channel.guest) membership([channel.me]);
      others.clear(); pulled.clear(); poseAt.clear(); sentDoors.clear();
      pending.clear(); airborne = undefined; flaresPending.clear(); thrown.clear(); claim = undefined;
      active = false; last = full = -Infinity; mark = pressed = undefined; events = []; sounds = [];
      // The winner's card belongs to each tab. A host starting a new game should not
      // cover it with a disconnected lobby or stop a guest's last-dawn fade.
      if (channel.guest && finished()) return;
      current = undefined;
      hooks.disconnected(reason);
    },
    input(id, data) {
      if (channel.guest || id === channel.me || !channel.ids.includes(id) || !data ||
          (data.wake !== undefined && data.wake !== wake)) return;
      const pose = readPose(data.pose); if (!pose) return;
      pose.slot = channel.slotOf?.(id);
      const down=hooks.incapacitatedAt?.(id);
      if (down) {
        rooms.leave(id);
        // The guest can still signal for help. Mark their current position
        // after a throw or carry, never their last controllable pose.
        const peer=others.get(id);
        if(peer){
          peer.x=down.x;peer.y=down.y;peer.z=down.z;
          peer.torch=peer.bike=false;peer.riding=undefined;
        }
        if (active && !globalThis.document?.hidden && !finished() && data.ping && validPoint(data.ping) && near(down,data.ping,4)){
          markSpot(id,down);hooks.note('A hiker marked the map');
        }
        return;
      }
      others.set(id, pose);
      poseAt.set(id, performance.now());
      if (!active || globalThis.document?.hidden || finished()) return;
      const receipt=data.receipt;
      if(data.attending && (!Number.isSafeInteger(data.attending) || !receipt ||
          !Number.isSafeInteger(receipt.attempt) || receipt.attempt<1 ||
          !Number.isFinite(receipt.seen) || receipt.seen<0 || receipt.seen>published)){
        hooks.intent?.(id,undefined,undefined);return;
      }
      hooks.intent?.(id, data.attending||undefined, data.rescue, data.attending?receipt:undefined);
      const hide = data.hide;
      if (hide?.kind === 'leave') rooms.leave(id);
      else if (hide?.kind === 'enter' && !pose.bike) {
        // From the way in, on foot. A guest the host refuses finds out from the snapshots.
        const site = HIDE_SITES.find(h => h.id === hide.id);
        if (site && near(pose, site.enter, 2.8)) rooms.enter(id, site.id);
      }
      // The stone is already in flight if the thrower starts helping someone before it lands.
      if ((data.rescue || data.attending) && data.pebble?.kind !== 'impact') return;
      if (data.flare) {
        const request = data.flare;
        if (typeof request.id !== 'string' || data.wake !== wake || pose.bike) return;
        if (request.kind === 'take' && withinReach(pose, request.id, flareSites())) flarePocket.take(id, request.id);
        if (request.kind === 'strike' && couldLand(pose, request) && flarePocket.strike(id, request.id, handOf(pose), request, performance.now())) {
          // The host makes the strike's noise itself: a guest cannot light one quietly.
          const sound = { source: 'flare', x: pose.x, z: pose.z, loudness: NOISE.flare, hiker: id };
          hooks.heard(sound); hooks.remoteSound(sound); if (sounds.length < 24) sounds.push(sound);
        }
        return;
      }
      if (data.pebble) {
        const request = data.pebble;
        if (typeof request.id !== 'string' || data.wake !== wake) return;
        if (request.kind === 'impact') {
          if (!validPoint(request) || !pocket.impact(id, request.id, request, performance.now())) return;
          const sound = { source: 'stone', x: request.x, z: request.z, loudness: NOISE.alarm, hiker: id };
          hooks.heard(sound); hooks.remoteSound(sound); if (sounds.length < 24) sounds.push(sound);
        } else if (!pose.bike) {
          if (request.kind === 'take' && withinReach(pose, request.id)) pocket.take(id, request.id);
          if (request.kind === 'toss') pocket.toss(id, request.id, pose, performance.now());
        }
        return;
      }
      const a = data.action;
      if (a) {
        const accepted = guestAction(a, id, pose, locate, Math.random);
        if (!accepted) return;
        const expected = expectedItems(world.objectiveState, id, accepted);
        if (expected && (!Array.isArray(data.expected) || data.expected.length !== expected.length ||
            expected.some((item, i) => item !== data.expected![i]))) { dirty = true; return; }
        if (accepted.type === 'pull-start') {
          const now = performance.now(); if (now - (pulled.get(id) ?? -Infinity) < 950) return;
          pulled.set(id, now);
        }
        if (accepted.type === 'board' && world.debug.helicopter?.phase !== 'landed') return;
        world.objectives.dispatch(accepted); dirty = true;
      }
      const d = data.door;
      if (d && typeof d.id === 'string') {
        const here = world.doors.get(d.id); if (!here || !near(pose, here.mid, 3.6)) return;
        if (typeof d.bar === 'boolean' && here.placement === 'cabin' && world.indoors(pose)) world.doors.setBar(d.id, d.bar);
        else if (typeof d.open === 'boolean' && !here.barred && d.open !== (here.target > .5)) {
          world.doors.set(d.id, d.open, true);
          const sound = { source: 'door', loudness: NOISE.door, x: here.mid.x, z: here.mid.z, hiker: id };
          hooks.heard(sound); hooks.remoteSound(sound); if (sounds.length < 24) sounds.push(sound);
        }
      }
      const n = data.sound;
      if (n && typeof n.source === 'string' && Object.hasOwn(distanceLimit, n.source) && validPoint(n) &&
          n.source !== 'stone' && near(pose, n, 4) && Number.isFinite(n.loudness) && n.loudness > 0) {
        const sound = { source: n.source, x: n.x, z: n.z, loudness: Math.min(n.loudness, distanceLimit[n.source]), hiker: id };
        hooks.heard(sound); hooks.remoteSound(sound); if (sounds.length < 24) sounds.push(sound);
      }
      if (data.ping && validPoint(data.ping) && near(pose, data.ping, 75)) { markSpot(id, data.ping); hooks.note('A hiker marked the map'); }
    },
    world(frame) {
      if (!channel.guest || !frame?.run || !frame.body || !Array.isArray(frame.members) || !Array.isArray(frame.doors)) return;
      // Roster changes and host frames travel in opposite directions. A new hiker can
      // receive an older, partial frame before the host knows they have joined.
      const joining = !current;
      if (joining && !Array.isArray(frame.objectives?.packs?.[channel.me])) return;
      const previous = current?.run;
      if (frame.wake !== current?.wake) { pending.clear(); airborne = undefined; flaresPending.clear(); thrown.clear(); }
      latest = performance.now(); current = frame; others.clear();
      if (frame.hides) rooms.restore(frame.hides);
      if (frame.pebbles) {
        const before = pocket.held(channel.me);
        pocket.restore(frame.pebbles);
        const held = pocket.held(channel.me);
        for (const [id, at] of pending) {
          if (before.includes(id) ? !held.includes(id) : pocket.taken(id)) pending.delete(id);
          else if (latest - at > SILENCE_MS) pending.delete(id);
        }
        if (!joining && held.some(id => !before.includes(id))) hooks.pebblePicked?.();
      }
      if (frame.flares) {
        const before = flarePocket.held(channel.me);
        flarePocket.restore(frame.flares);
        const held = flarePocket.held(channel.me);
        for (const [id, at] of flaresPending) {
          if ((before.includes(id) ? !held.includes(id) : flarePocket.taken(id)) || latest - at > SILENCE_MS) { flaresPending.delete(id); thrown.delete(id); }
          else { const own = thrown.get(id); if (own && own.age < FLARE.burn) flarePocket.preview(own); }
        }
        if (!joining && held.some(id => !before.includes(id))) hooks.flarePicked?.();
      }
      for (const member of frame.members) {
        if (!Array.isArray(member)) continue;
        const [id, p] = member;
        const pose = readPose(p);
        if (id !== channel.me && pose && channel.ids.includes(id)) {
          pose.slot = channel.slotOf?.(id);
          others.set(id, pose);
        }
      }
      if (frame.objectives) world.objectives.setState(frame.objectives);
      for (const d of frame.doors) {
        if (!d || typeof d.id !== 'string' || typeof d.open !== 'boolean') continue;
        const here = world.doors.get(d.id); if (!here) continue;
        if (here.barred && !d.bar) world.doors.setBar(d.id, false);
        if (!!d.open !== (here.target > .5)) world.doors.set(d.id, !!d.open, true);
        if (d.bar && !here.barred) world.doors.setBar(d.id, true);
      }
      if (previous && previous.day === frame.run.day && !previous.duskSeen && frame.run.duskSeen) hooks.note('Dusk · it hunts by sound');
      if (!joining && Array.isArray(frame.events)) for (const event of frame.events) if (event && event.type !== 'noise') world.objectives.emit(event);
      if (!joining && Array.isArray(frame.sounds)) for (const n of frame.sounds) {
        if (!validPoint(n) || !Number.isFinite(n.loudness) || typeof n.source !== 'string') continue;
        if (n.hiker !== channel.me) hooks.remoteSound(n);
        // The guest already heard their own footsteps. A door, pickup or repair however
        // only happened once the host accepted it. Let the guest hear it and see the meter.
        else if (!Object.hasOwn(distanceLimit,n.source)) world.objectives.emit({type:'noise',...n});
      }
      if (frame.mark && frame.mark.by !== channel.me &&
          (frame.mark.by !== mark?.by || frame.mark.x !== mark.x || frame.mark.z !== mark.z)) hooks.note('A hiker marked the map');
      mark = frame.mark;
      hooks.receive(frame);
    },
  });
  const off = world.objectives.subscribe(event => {
    if (!channel.hosting || event.type === 'noise') return;
    dirty = true;
    if (events.length < 24) events.push(event);
  });
  function publish(now: number) {
    if (mark && now > markUntil) mark = undefined;
    if (channel.ids.length < 2) { events = []; sounds = []; return; }
    for (const [id, time] of poseAt) {
      const pose = others.get(id);
      if (pose && now - time > SILENCE_MS && pose.torch) others.set(id, { ...pose, torch: false });
    }
    const host = hooks.host();
    const all = dirty || now - full >= FULL_MS || host.wake !== wake;
    const snapshot: Snapshot = {
      ...host, members: [[channel.me, hooks.pose()], ...others], mark, doors: [],
    };
    // Doors are usually still. Send changes immediately and refresh the full list when
    // someone joins, after dawn, or with the next complete objective snapshot.
    for (const d of world.doors.list()) {
      const open = d.target > .5, bar = d.barred, code = Number(open) + 2 * Number(bar);
      if (all || sentDoors.get(d.id) !== code) {
        snapshot.doors.push({ id: d.id, open, bar }); sentDoors.set(d.id, code);
      }
    }
    if (events.length) snapshot.events = events;
    if (sounds.length) snapshot.sounds = sounds;
    if (all) snapshot.objectives = world.objectiveState;
    if (host.wake !== wake) { pocket.clearFlights(); flarePocket.douse(); rooms.clear(); }
    if (all || pocket.version !== pocketVersion) snapshot.pebbles = pocket.snapshot();
    // What is burning travels with its age, so a hiker joining sees it as far gone as it is.
    if (all || flarePocket.version !== flareVersion) snapshot.flares = flarePocket.snapshot();
    if (all || rooms.version !== roomsVersion) snapshot.hides = rooms.snapshot();
    // The settled skeleton travels on changes and periodic full frames only.
    if (!all && snapshot.rescue?.version === rescueVersion) delete snapshot.rescue;
    if (channel.world(snapshot) === false) { sounds = sounds.filter(n => n.source === 'stone'); dirty = true; return; }
    sounds = []; pocketVersion = pocket.version; flareVersion = flarePocket.version; roomsVersion = rooms.version;
    events = []; wake = host.wake; published=host.elapsed; rescueVersion = host.rescue?.version ?? -1;
    if (all) { dirty = false; full = now; }
  }
  // Hidden tabs stop getting animation frames. Send the pause immediately and leave
  // the simulation without a frozen torch beam.
  const hide = () => {
    if (!globalThis.document?.hidden || !channel.online) return;
    active = false;
    if (channel.guest) send({}); else publish(performance.now());
  };
  globalThis.document?.addEventListener?.('visibilitychange', hide);
  return {
    others, pebbles, flares, hides,
    get mark() { return mark; },
    get snapshot() { return current; },
    get waiting() { return waiting(); },
    requestRescue(rescue: NonNullable<Input['rescue']>) { if (channel.guest && !waiting()) send({ rescue }); },
    submit(action: ObjectiveAction) {
      if (!channel.guest) return false;
      if (action.type !== 'time' && !waiting()) send({ action, expected: expectedItems(world.objectiveState, channel.me, action) });
      return true;
    },
    door(door: Input['door']) { if (!channel.guest) return false; send({ door }); return true; },
    ping(at: Point) { if (channel.guest) send({ ping: at }); else markSpot(channel.me, at); },
    sound(n: Sound) {
      if (n.source === 'stone') {
        const id = airborne; airborne = undefined;
        if (!id) return;
        if (channel.guest) { send({ pebble: { kind: 'impact', id, x: n.x, z: n.z } }); return; }
      }
      if (!channel.online) return;
      if (n.source === 'bicycle') { if (performance.now() < bikeAt) return; bikeAt = performance.now() + 200; }
      if (channel.guest) { if (Object.hasOwn(distanceLimit, n.source)) send({ sound: n }); }
      else if (sounds.length < 20) sounds.push(n);
    },
    tick(now: number, running: boolean) {
      // Send press and release edges even between the regular 80 ms poses.
      const transition = active !== running || (channel.guest && pressed!==(running?hooks.attending?.():undefined));
      active = running;
      if (!channel.online || (!transition && now - last < STEP_MS)) return;
      last = now;
      if (channel.guest) { send({}); return; }
      publish(now);
    },
    dispose() { globalThis.document?.removeEventListener?.('visibilitychange', hide); off(); channel.dispose(); },
  };
}
