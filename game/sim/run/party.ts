import type { ObjectiveAction, ObjectiveState, Slot } from '../objectives/objectives';
import { BANKS, FUSE_SLOTS, PACK_SLOTS } from '../objectives/objectives';
import { isCase } from './field-cases';
import type { Point } from '../objectives/guide';
import type { AidReceipt, RescueRequest } from './rescue';

export type Riding = { heading: number; slope: number; lean: number; wheel: number; crank: number; steer?: number };
export type Parked = Point & { y: number; yaw: number; slope: number; loaded?: boolean };
export type Pose = Point & { y: number; yaw: number; pitch: number; crouch: boolean; torch: boolean; torchOwned?: boolean; bike: boolean; riding?: Riding; parked?: Parked; slot?: number };
export type Sound = Point & { source: string; loudness: number; hiker?: string };
export type Mark = Point & { by: string };
export type DoorUpdate = { id: string; bar?: boolean; open?: boolean };
export type Input = {
  pose: Pose; action?: ObjectiveAction; sound?: Sound; door?: DoorUpdate; ping?: Point;
  rescue?: RescueRequest; attending?: number; receipt?: AidReceipt;
  /** The dawn the hiker saw when acting, and which items the affected slots contained. */
  wake?: number; expected?: (string | null)[];
};
type Locate = (id: string) => (Point & { y?: number }) | undefined;

export const near = (a: Point, b: Point | undefined, radius: number) => !!b && Math.hypot(a.x - b.x, a.z - b.z) <= radius;
export const validPoint = (p: Point) => !!p && Number.isFinite(p.x) && Number.isFinite(p.z) && Math.abs(p.x) < 1500 && Math.abs(p.z) < 1500;
export function readPose(p: Pose): Pose | undefined {
  if (!validPoint(p) || ![p.y, p.yaw, p.pitch].every(Number.isFinite) || Math.abs(p.y) > 1000 || Math.abs(p.pitch) > 1.6) return;
  const pose: Pose = { x: p.x, y: p.y, z: p.z, yaw: p.yaw % (2 * Math.PI), pitch: p.pitch, crouch: !!p.crouch, torch: !!p.torch, bike: !!p.bike };
  if(p.torchOwned===true)pose.torchOwned=true;
  if (pose.bike && p.riding) {
    const { heading, slope, lean, wheel, crank, steer } = p.riding;
    if (![heading, slope, lean, wheel, crank].every(Number.isFinite) || Math.abs(slope) > 1.6 || Math.abs(lean) > 1.6 ||
        (steer !== undefined && (!Number.isFinite(steer) || Math.abs(steer) > 1))) return;
    pose.riding = { heading: heading % (2 * Math.PI), slope, lean, wheel: wheel % (2 * Math.PI), crank: crank % (2 * Math.PI) };
    if (steer !== undefined) pose.riding.steer = steer;
  }
  if (!pose.bike && p.parked) {
    const b = p.parked;
    if (validPoint(b) && [b.y,b.yaw,b.slope].every(Number.isFinite) && Math.abs(b.y) < 1000 && Math.abs(b.slope) <= 1.6) {
      pose.parked = { x:b.x, y:b.y, z:b.z, yaw:b.yaw%(Math.PI*2), slope:b.slope };
      if (b.loaded === true) pose.parked.loaded = true;
    }
  }
  return pose;
}

/** Leave room for the front and back wheels as well as a rider's body when stepping off. */
export function blocksDismount(p: Pose, x: number, y: number, z: number) {
  if (Math.abs(y-p.y)<1.9 && Math.hypot(x-p.x,z-p.z)<.65) return true;
  const b=p.bike?p:p.parked;
  if (!b || Math.abs(y-b.y)>1.3) return false;
  const dx=x-b.x,dz=z-b.z,yaw=p.riding?.heading??b.yaw;
  const sin=Math.sin(yaw),cos=Math.cos(yaw);
  const t=Math.max(-.71,Math.min(.71,dx*sin+dz*cos));
  return Math.hypot(dx-t*sin,dz-t*cos)<.54;
}

type Point3 = Point & {y:number};
/** A friend's handlebar in the aim cone must not offer to mount our own
 * bicycle one space over. Match the regular prompt's direction and range bias. */
export function aimsAtOwnBike(eye: Point3, direction: Point3, target: Point3, peers: Iterable<Pose>) {
  const score = (p: Point3, lift: number) => {
    const x=p.x-eye.x,y=p.y+lift-eye.y,z=p.z-eye.z,d=Math.hypot(x,y,z);
    return (d<.35?1:(x*direction.x+y*direction.y+z*direction.z)/d)-d/2.6*.08;
  };
  const own=score(target,0);
  for (const p of peers) {
    const b=p.bike?p:p.parked;
    if (b && !near(b,target,.37) && near(b,eye,3) && score(b,.95)>own+.006) return false;
  }
  return true;
}

// A guest never supplies a clock, a successful generator roll or somebody else's player id.
// Use the actual prompt positions (including dropped and re-banked gear) for host-side reach.
export function guestAction(a: ObjectiveAction, player: string, p: Pose, locate: Locate, roll: () => number): ObjectiveAction | undefined {
  const close = (id: string) => {
    const target = locate(id);
    if (!target) return false;
    // Validate from eye height just like the prompt. Leave some room for bob, boarding
    // animation and the second player's clock while keeping upper floors out of reach.
    const dy = target.y === undefined ? 0 : target.y - p.y - (p.crouch ? 1.05 : 1.69);
    return Math.hypot(p.x - target.x, dy, p.z - target.z) <= 3.65;
  };
  const slot = (v: Slot | undefined) => v === 'hand' || v === undefined || (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < PACK_SLOTS);
  switch (a?.type) {
    case 'search': return isCase(a.site) && close('case:' + a.site) ? { type: 'search', player, site: a.site } : undefined;
    case 'pickup': return typeof a.item === 'string' && a.item !== 'backpack-cabin' && close('pickup:' + a.item) ?
      { type: a.type, player, item: a.item, ...(p.crouch && a.quiet && a.item === 'cord' ? { quiet: true } : {}) } : undefined;
    case 'drop': {
      if (!slot(a.slot) || !a.at || !validPoint(a.at) || !near(p, a.at, 1.4)) return;
      const { x, y, z } = a.at;
      if (y !== undefined && (!Number.isFinite(y) || Math.abs(y - p.y) >= 3)) return;
      return { type: a.type, player, slot: a.slot, at: y === undefined ? { x, z } : { x, y, z } };
    }
    case 'move': return a.from !== undefined && a.to !== undefined && slot(a.from) && slot(a.to) ? { type: a.type, player, from: a.from, to: a.to } : undefined;
    case 'deposit': return BANKS.includes(a.bank) && slot(a.slot) && close('bank:' + a.bank + ':put') ? { type: a.type, player, slot: a.slot, bank: a.bank } : undefined;
    case 'withdraw': return typeof a.item === 'string' && BANKS.includes(a.bank) && close('bank:' + a.bank + ':take') ? { type: a.type, player, bank: a.bank, item: a.item } : undefined;
    case 'fit': return ['wheel', 'belt', 'patch', 'cord'].includes(a.part) && close(a.part === 'wheel' ? 'exit:gallery' : a.part === 'belt' ? 'exit:pump' : 'exit:stern') ? { type: 'fit', player, part: a.part } : undefined;
    case 'start-pump': return close('exit:pump') ? { type: a.type, player } : undefined;
    case 'leave-mine': return close('exit:gallery') ? { type: a.type, player } : undefined;
    case 'cast-off':
    case 'pull-outboard': return close('exit:stern') ? { type: a.type, player } : undefined;
    case 'refuel':
    case 'stop-generator': return close('generator:cord') ? { type: a.type, player } : undefined;
    case 'pull-start': return close('generator:cord') ? { type: a.type, player, roll: roll() } : undefined;
    case 'insert-fuse': return Number.isInteger(a.slot) && a.slot >= 0 && a.slot < FUSE_SLOTS && close('hut:fusebox') ? { type: a.type, player, slot: a.slot } : undefined;
    case 'transmit': return close('hut:radio') ? { type: a.type, player } : undefined;
    case 'read-board': return close('board') ? { type: a.type, player } : undefined;
    // The places with a job: only the hiker and the reach count. The host fills in what the job needs to know.
    case 'ring-bell': return close('job:bell') ? { type: a.type, player } : undefined;
    case 'wind-siren': return close('job:siren') ? { type: a.type, player } : undefined;
    case 'sight-finder': return close('job:sight') ? { type: a.type, player } : undefined;
    case 'board': return close('helicopter:left') || close('helicopter:right') ? { type: a.type, player } : undefined;
    case 'pad-fit-bulbs': return ['box', '0', '1', '2', '3'].some(id => close('pad:bulbs:' + id)) ? { type: a.type, player } : undefined;
    case 'pad-lay-cable': return close('pad:cable') ? { type: a.type, player } : undefined;
    case 'pad-refuel': return close('pad:refuel') ? { type: a.type, player } : undefined;
    case 'pad-lights': return close('pad:switch') && typeof a.on === 'boolean' ? { type: a.type, player, on: a.on } : undefined;
  }
}

/** A second click can arrive before the first move is drawn. It must not move or
 * drop the item that just replaced the one the hiker was looking at. */
export function expectedItems(state: ObjectiveState, player: string, action: ObjectiveAction) {
  const at = (slot: Slot = 'hand') => (slot === 'hand' ? state.carrying[player] : state.packs[player]?.[slot]) ?? null;
  if (action.type === 'move') return [at(action.from), at(action.to)];
  if (action.type === 'deposit' || action.type === 'drop') return [at(action.slot)];
}

/** Guests arrive with their own pack. A lost connection can never take a unique part out of the run. */
export function reconcileParty(state: ObjectiveState, ids: readonly string[]) {
  const packs = { ...state.packs }, items = { ...state.items }, carrying = { ...state.carrying };
  for (const id of ids) if (id !== 'local' && !packs[id]) packs[id] = Array(PACK_SLOTS).fill(null);
  for (const id of new Set([...Object.keys(packs), ...Object.keys(carrying)])) if (id !== 'local' && !ids.includes(id)) {
    for (const item of [carrying[id], ...(packs[id] ?? [])]) {
      if (!item || !items[item]) continue;
      const stowed = { ...items[item] }; delete stowed.holder; delete stowed.at; stowed.bank = 'chest'; stowed.status = 'banked'; items[item] = stowed;
    }
    delete packs[id]; delete carrying[id];
  }
  return { ...state, packs, items, carrying };
}
