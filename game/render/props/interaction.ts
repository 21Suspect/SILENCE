import * as THREE from 'three';
import { characterSupportAt, solidContact, type SolidCollider } from '../../sim/world/collision';

export type Interactable = {
  id: string; position: THREE.Vector3;
  /** Metres from the eye. Default 2.4, as with the old flashlight pickup. */
  range?: number;
  /** Loose stones allow a glance down and yield to an aimed interaction such as a tool case. */
  groundPickup?: 'available' | 'full';
  /**
   * The line as written for a mouse ("Left click to pick up"); touch devices get "Tap to ..." instead.
   * Text that does not start with that phrase is shown as it is ("Hands full").
   */
  label: string | (() => string);
  enabled: () => boolean;
  activate: () => void;
  /**
   * Skip the line-of-sight test. For something whose own structure stands between the eye and it: a ladder seen from the
   * platform it comes up to, through that platform's rail. Such things must be tight in `enabled` instead.
   */
  seeThrough?: boolean;
  /** While enabled it is offered whatever the eye is on, ahead of everything else (getting out of a hide). */
  exclusive?: boolean;
  /**
   * Run by the interact key only, never by a mouse click (a click away from anything else works the torch). For things the
   * player does deliberately, like a door. The prompt names the key: "E to open". A tap still works on touch screens.
   */
  keyOnly?: boolean;
  /** Sustained work stops immediately if the player lets go, turns away or loses reach. */
  work?: () => { seconds: number; verb: string } | undefined;
};
type World = { nearby: (x: number, z: number, radius?: number) => SolidCollider[] };

const CLICK_PREFIX = /^(left click|click|tap) to /i;
/** Looking straight at something counts; the cone narrows as the thing gets further away. */
const CONE_NEAR = .86, CONE_FAR = .94, DEFAULT_RANGE = 2.4;
const _step = new THREE.Vector3();
type Ground = (x: number, z: number) => number;
type Water = (x: number, z: number) => number | undefined;
const DROP_OFFSETS = [[.8, 0], [.65, .42], [.65, -.42], [.42, 0], [1.18, 0], [.94, .72], [.94, -.72], [.16, .6], [.16, -.6]];

/**
 * The same walk flashlight.canPick makes, lifted out so every pickup shares it: sample the
 * eye-to-target segment every 12 cm and fail if any sample is inside a solid. The last
 * 18 cm are not tested, so something resting on or against a wall can still be reached.
 */
export function lineOfSight(world: World, from: THREE.Vector3, to: THREE.Vector3, tail = .18) {
  _step.subVectors(to, from); const distance = _step.length(); _step.divideScalar(distance || 1);
  for (let t = .15; t < distance - tail; t += .12) {
    const x = from.x + _step.x * t, y = from.y + _step.y * t, z = from.z + _step.z * t;
    for (const c of world.nearby(x, z, .02)) if (y > c.minY && y < c.maxY && solidContact(c, x, z, .01).depth > 0) return false;
  }
  return true;
}

/** The accessible control and action. The field camera draws the control as a keycap. */
export function promptText(label: string, touch: boolean, key?: string) {
  return CLICK_PREFIX.test(label) ? label.replace(CLICK_PREFIX, touch ? 'Tap to ' : key ? `${key} to ` : 'Left click to ') : label;
}

export function createInteraction(container: HTMLElement, camera: THREE.PerspectiveCamera, world: World, options: { touch?: boolean; keyLabel?: () => string } = {}) {
  const keyName = () => options.keyLabel?.() ?? 'E';
  const touch = options.touch ?? (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches);
  const items = new Map<string, Interactable>();
  let list: Interactable[] = [], focused: Interactable | undefined, shown = '';
  let wasDown = false, working: Interactable | undefined, progress = 0, operation = '';
  const eye = new THREE.Vector3(), direction = new THREE.Vector3(), toItem = new THREE.Vector3();

  const el = container.ownerDocument.createElement('div');
  el.className = 'sl-prompt';
  el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
  // The 220 ms ease is the whole animation; the text stays put while it fades so it never blinks to empty.
  el.style.cssText = 'position:absolute;left:50%;bottom:17%;transform:translateX(-50%);max-width:84%;text-align:center;pointer-events:none;z-index:20;opacity:0;transition:opacity 220ms ease;font:400 15px/1.35 system-ui,sans-serif;letter-spacing:.05em;color:#dcd8c9;text-shadow:0 1px 3px #000,0 0 14px rgba(0,0,0,.75)';
  container.appendChild(el);
  el.style.padding = '7px 12px'; el.style.borderRadius = '2px';
  el.style.whiteSpace = 'pre-line'; el.style.width = 'max-content';

  const labelOf = (item: Interactable) => typeof item.label === 'function' ? item.label() : item.label;

  /** The best enabled, in-range, in-view, unobstructed item right now. */
  function pick(): Interactable | undefined {
    camera.getWorldDirection(direction); eye.copy(camera.position);
    let best: Interactable | undefined, bestScore = -Infinity;
    for (const item of list) if (item.exclusive && item.enabled()) return item;
    for (const item of list) {
      const range = item.range ?? DEFAULT_RANGE;
      toItem.subVectors(item.position, eye); const distance = toItem.length();
      if (distance > range || !item.enabled()) continue;
      // Inside arm's reach any glance down at it is enough; a hand-length away it is still a point-blank target.
      const dot = distance < .35 ? 1 : toItem.divideScalar(distance).dot(direction);
      const groundPickup = item.groundPickup;
      if (groundPickup === 'available') {
        if (direction.y > -.17 || dot < .84) continue;
      } else if (dot < THREE.MathUtils.lerp(CONE_NEAR, CONE_FAR, distance / range)) continue;
      // Prefer what the player is looking at, then what is nearer; line of sight is only paid for when it could win.
      const score = dot - distance / range * .08 - (groundPickup ? .2 : 0);
      if (score > bestScore && (item.seeThrough || lineOfSight(world, eye, item.position))) { best = item; bestScore = score; }
    }
    return best;
  }

  function show(item: Interactable | undefined) {
    focused = item;
    if (item) {
      const work = item.work?.();
      const key = !touch && options.keyLabel ? keyName() : undefined;
      const label = work ? work.verb : labelOf(item);
      // Changing actions mid-hold (including crouching to muffle the bell) needs a fresh press.
      // Otherwise the prompt looks ready even though the progress bar cannot move.
      const retry = work && wasDown && !working;
      const text = retry ? `${touch ? 'Lift your finger, then hold again' : `Release ${keyName()}, then hold it again`} to ${label}`
        : work ? `Hold ${touch ? 'here' : keyName()} to ${label}` : promptText(label, touch, key ?? (item.keyOnly ? keyName() : undefined));
      if (text !== shown) {
        shown = text;
        // A click remains a shortcut for pickups. Use the same key on the
        // next door, tool case and held repair so it can be learned once.
        const cap = key && !retry && (work || CLICK_PREFIX.test(label)) ? (work ? 'Hold ' : '') + key : '';
        const verb = work ? label : label.replace(CLICK_PREFIX, '');
        el.textContent = cap ? verb.charAt(0).toUpperCase()+verb.slice(1) : text;
        el.setAttribute('data-control',cap);
        el.setAttribute('aria-label',text);
      }
      el.style.opacity = '1';
    }
    else el.style.opacity = '0';
  }

  return {
    register(item: Interactable) {
      items.set(item.id, item); list = [...items.values()];
      return () => { if (items.get(item.id) === item) { items.delete(item.id); list = [...items.values()]; } };
    },
    unregister(id: string) { items.delete(id); list = [...items.values()]; },
    /** Call once a frame. `active` is false while paused or loading: nothing is offered then. */
    update(active = true, dt = 0, down = false) {
      let item = active ? pick() : undefined;
      const work = item?.work?.();
      if (down && !wasDown && work) { working = item; operation = work.verb; }
      wasDown = down;
      if (!down || !work || working !== item || operation !== work.verb) working = undefined;
      if (working && work) {
        progress = Math.min(1, progress + dt / work.seconds);
        el.style.background = `linear-gradient(#eedbb2,#eedbb2) left bottom / ${progress * 100}% 2px no-repeat, linear-gradient(#101311aa,#101311aa)`;
        if (progress === 1) { working.activate(); working = undefined; item = pick(); }
      }
      if (!working && progress) { progress = 0; el.style.background = ''; }
      show(item);
    },
    /** Runs the item being looked at and returns true; false if there was none (so the click can do something else). */
    activate(fromKey = false) {
      const item = pick(); if (!item || (item.keyOnly && !fromKey && !touch)) return false;
      if (item.work?.()) return true;
      item.activate(); show(pick()); return true;
    },
    get focused() { return focused; },
    /** A drop should be recoverable immediately. Try either side of the aim if the
     * first spot is a wall, a case, a step off the deck or under the water. */
    dropPoint(feet: THREE.Vector3, forward: THREE.Vector3, ground: Ground, water: Water | undefined,
      occupied: (x: number, z: number) => boolean) {
      const length = Math.hypot(forward.x, forward.z);
      const fx = length ? forward.x / length : 0, fz = length ? forward.z / length : -1;
      const floor = (x: number, z: number) => characterSupportAt(x, z, feet.y, ground, world, .01);
      const clear = (x: number, y: number, z: number, radius: number) => !world.nearby(x, z, radius).some(c =>
        c.minY < y + .55 && c.maxY > y + .02 && solidContact(c, x, z, radius).depth > 0);
      for (const [ahead, side] of DROP_OFFSETS) {
        const x = feet.x + fx * ahead - fz * side, z = feet.z + fz * ahead + fx * side, y = floor(x, z);
        if (Math.abs(y - feet.y) > .42 || occupied(x, z) || (water?.(x, z) ?? -Infinity) > y || !clear(x, y, z, .2)) continue;
        if (Math.max(Math.abs(floor(x + .14, z) - y), Math.abs(floor(x - .14, z) - y),
          Math.abs(floor(x, z + .14) - y), Math.abs(floor(x, z - .14) - y)) > .12) continue;
        // Check the path at waist level too. A low fence can be visible over but
        // would leave the item out of reach from the near side.
        let blocked = false;
        for (let t = .1; t < 1; t += .1) {
          if (!clear(feet.x + (x - feet.x) * t, Math.max(y, feet.y) + .09, feet.z + (z - feet.z) * t, .09)) { blocked = true; break; }
        }
        if (!blocked && lineOfSight(world, camera.position, new THREE.Vector3(x, y + .08, z))) return { x, y, z };
      }
    },
    position(id: string) { return items.get(id)?.position; },
    get progress() { return progress; },
    get text() { return focused ? shown : ''; },
    /** Every registered item (id, where, its words, whether it is offered now): for the scripted playthrough and the dev tools. */
    entries() { return list.map(i => ({ id: i.id, position: i.position.clone(), label: typeof i.label === 'function' ? i.label() : i.label, enabled: i.enabled() })); },
    get touch() { return touch; },
    dispose() { items.clear(); list = []; el.remove(); },
  };
}

export type Interaction = ReturnType<typeof createInteraction>;
