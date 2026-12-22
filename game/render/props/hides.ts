/**
 * The hides in the world (rules in game/sim/player/hide.ts, sites in game/sim/world/hide-sites.ts): the prompts to get in
 * and out, the camera's glide to the eye hook and back, the head held to the kind's limits, a dark surround shaped like
 * what you peer out through, and a plain stand-in (with its collider) for any kind whose model is not in world-assets.json
 * yet. A built model is drawn and collided by pois.ts like any other prop; its hooks then move the eye and the way in.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import worldAssets from '../../data/world-assets.json';
import { HIDE, HIDE_KINDS, createHideLook, createHideState, type HideKind, type HideLook, type Vec3 } from '../../sim/player/hide';
import type { HideSite } from '../../sim/world/hide-sites';
import type { createCollisionWorld, SolidCollider } from '../../sim/world/collision';
import type { Interaction } from './interaction';
import { seatPlacement, type PoiAsset } from './pois';

/** Who is in which hide, as the host has it (party-game.ts). */
export type HideRooms = {
  who(id: string): string | undefined;
  enter(id: string): boolean;
  leave(): void;
  /** A guest's request the host did not grant. */
  refused?(id: string): boolean;
};

export type HidesOptions = {
  scene: THREE.Scene; container: HTMLElement; interaction: Interaction; collisions: ReturnType<typeof createCollisionWorld>;
  heightAt: (x: number, z: number) => number;
  sites: readonly HideSite[];
  me: string;
  rooms: () => HideRooms | undefined;
  /** The hiker's feet, read to see whether anything moved them out of a hide (a teleport, waking elsewhere). */
  player: THREE.Vector3;
  /** The hiker's eyes as last drawn, where the glide in starts from. */
  camera: THREE.Camera;
  stand: (x: number, z: number) => void;
  turn: (yaw: number, pitch: number) => void;
  /** A noise of the hiker's own (into the Listener's ears), and its sound. */
  noise: (source: 'hide' | 'creak', loudness: number, x: number, z: number) => void;
  sound: (source: 'hide' | 'creak', quiet: boolean) => void;
  note: (text: string, seconds: number) => void;
  /** Not on the bicycle, not being taken, not carrying anyone or anything heavy. */
  allowed: () => boolean;
  crouched: () => boolean;
  reducedMotion: () => boolean;
};

/** What you see out of each: louvre slats, plank gaps, a round mouth, a low wide gap. */
const SURROUND: Record<HideKind, string> = {
  locker: 'radial-gradient(ellipse 46% 52% at 50% 46%,transparent 0 55%,#030404f2 100%),repeating-linear-gradient(180deg,#040505f0 0 3.6vh,#04050599 3.6vh 4.1vh,transparent 4.1vh 6.1vh,#04050599 6.1vh 6.6vh)',
  cellar: 'linear-gradient(180deg,#050403f5 0,transparent 30% 72%,#050403f5 100%),linear-gradient(90deg,#060504fa 0 26%,transparent 28% 31%,#060504f5 33% 44%,transparent 46% 56%,#060504f5 58% 68%,transparent 70% 73%,#060504fa 75%)',
  log: 'radial-gradient(circle at 50% 50%,transparent 0 28vmin,#070503cc 37vmin,#040302 52vmin)',
  culvert: 'radial-gradient(circle at 50% 50%,transparent 0 31vmin,#060606cc 39vmin,#030303 54vmin)',
  boat: 'linear-gradient(180deg,#040403 0 28%,#040403cc 33%,transparent 41% 66%,#040403e6 76%,#040403 100%),linear-gradient(90deg,#040403 0,transparent 16% 84%,#040403 100%)',
};

type Built = { site: HideSite; ground: number; eye: THREE.Vector3; enter: THREE.Vector3; base: { yaw: number; pitch: number }; standIn?: THREE.Group };

export function createHides(o: HidesOptions) {
  const assets = worldAssets as unknown as Record<string, PoiAsset | undefined>;
  const state = createHideState(), materials = standInMaterials(), geometries = new Map<HideKind, [THREE.BufferGeometry, THREE.Material][]>();
  const colliders: SolidCollider[] = [], off: (() => void)[] = [];
  const built = new Map<string, Built>();
  let look: HideLook | undefined, current: Built | undefined, hinted = false;
  // Where the glide in started: the camera and its turn as they were when the hold finished.
  const from = new THREE.Quaternion(), began = new THREE.Vector3();
  // The view as it was last held, how long since it turned, and whether the finger (or button) now down has turned it.
  const seen = { yaw: 0, pitch: 0 };
  let turnedAgo = Infinity, strayed = false, quietly = false;

  for (const site of o.sites) {
    const spec = HIDE_KINDS[site.kind], asset = assets[spec.asset];
    const placement = { id: site.id, asset: spec.asset, x: site.x, z: site.z, yaw: site.yaw };
    const ground = asset ? seatPlacement(asset, placement, o.heightAt).ground : o.heightAt(site.x, site.z);
    const c = Math.cos(site.yaw), s = Math.sin(site.yaw);
    const world = ([lx, ly, lz]: Vec3 | readonly [number, number, number]) => new THREE.Vector3(site.x + lx * c + lz * s, ground + ly, site.z - lx * s + lz * c);
    const eye = world(asset?.hooks?.eye ?? spec.eye), way = world(asset?.hooks?.enter ?? spec.enter), target = world(asset?.hooks?.look ?? spec.look);
    const dx = target.x - eye.x, dz = target.z - eye.z;
    const entry: Built = { site, ground, eye, enter: way, base: { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(target.y - eye.y, Math.hypot(dx, dz)) } };
    built.set(site.id, entry);
    if (!asset) {
      let parts = geometries.get(site.kind);
      if (!parts) geometries.set(site.kind, parts = standInGeometry(site.kind, materials));
      const group = entry.standIn = new THREE.Group();
      group.name = 'Stand-in ' + site.id;
      for (const [geometry, material] of parts) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = mesh.receiveShadow = true;
        group.add(mesh);
      }
      group.position.set(site.x, ground, site.z); group.rotation.y = site.yaw;
      group.matrixAutoUpdate = false; group.updateMatrix(); group.updateMatrixWorld(true);
      o.scene.add(group);
      colliders.push({ kind: 'box', x: site.x, z: site.z, halfX: spec.halfX, halfZ: spec.halfZ, yaw: site.yaw, minY: ground - .2, maxY: ground + spec.height, tag: 'hide' });
    }
    // The way in: aim at the mouth, a little in from where the hiker will stand.
    const mouth = way.clone().lerp(new THREE.Vector3(site.x, way.y, site.z), .45 / Math.max(.5, Math.hypot(way.x - site.x, way.z - site.z)));
    mouth.y = ground + THREE.MathUtils.clamp(eye.y - ground, .45, 1.2);
    const taken = () => { const who = o.rooms()?.who(site.id); return who !== undefined && who !== o.me; };
    off.push(o.interaction.register({
      id: 'hide:' + site.id, position: mouth, range: 2.6,
      label: () => taken() ? 'Someone is hiding in there' : 'Left click to hide',
      enabled: () => !state.busy && o.allowed(),
      work: () => taken() ? undefined : o.crouched() ? { seconds: HIDE.quietSeconds, verb: 'slip in quietly' } : { seconds: HIDE.seconds, verb: 'hide' },
      activate: () => { enter(site.id, o.crouched()); },
    }));
  }
  o.collisions.replace('hides', colliders);

  // Getting out: offered whatever the eyes are on.
  off.push(o.interaction.register({
    id: 'hide:out', position: new THREE.Vector3(), exclusive: true,
    label: 'Left click to get out',
    enabled: () => state.phase === 'in' && (state.blend > .9 || o.reducedMotion()),
    work: () => o.crouched() ? { seconds: HIDE.quietSeconds, verb: 'slip out quietly' } : { seconds: HIDE.seconds, verb: 'get out' },
    activate: () => { leave(o.crouched()); },
  }));

  const surround = o.container.ownerDocument.createElement('div');
  surround.className = 'sl-hide';
  // Over the view, under the HUD.
  surround.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:2;opacity:0;display:none';
  o.container.appendChild(surround);

  function enter(id: string, quiet: boolean) {
    const h = built.get(id), rooms = o.rooms();
    if (!h || state.busy || !o.allowed() || rooms && !rooms.enter(id)) return false;
    from.copy(o.camera.quaternion); began.copy(o.camera.position);
    current = h; quietly = quiet;
    o.stand(h.enter.x, h.enter.z);
    state.enter(id, quiet);
    look = createHideLook(h.site.kind, h.base.yaw, h.base.pitch);
    o.turn(h.base.yaw, h.base.pitch);
    Object.assign(seen, h.base); turnedAgo = Infinity;
    surround.style.background = SURROUND[h.site.kind]; surround.style.display = 'block';
    // The host has the hiker inside before the Listener hears them climb in.
    o.noise('hide', quiet ? HIDE.quietLoudness : HIDE.loudness, h.enter.x, h.enter.z);
    o.sound('hide', quiet);
    if (!hinted) { hinted = true; o.note('Keep still · turn your head slowly', 3); }
    return true;
  }
  function leave(quiet: boolean) {
    if (!current || !state.leave(quiet)) return false;
    quietly = quiet;
    o.rooms()?.leave();
    o.noise('hide', quiet ? HIDE.quietLoudness : HIDE.loudness, current.enter.x, current.enter.z);
    o.sound('hide', quiet);
    return true;
  }
  /** Out at once: pulled out, woken at home, moved, or refused by the host. */
  function drop() {
    if (!state.busy) return;
    if (state.hidden) o.rooms()?.leave();
    state.drop(); current = undefined; look = undefined;
    surround.style.opacity = '0'; surround.style.display = 'none';
  }

  const at = new THREE.Vector3(), low = new THREE.Vector3(), turnTo = new THREE.Quaternion();
  return {
    get busy() { return state.busy; },
    get id() { return state.hidden ? state.id : undefined; },
    /**
     * Whether the hold that gets you out is on. In a hide a finger (or button) that has turned the view is looking about,
     * not holding; the key always counts.
     */
    work(key: boolean, pointer: boolean) {
      if (!pointer) strayed = false;
      else if (state.busy && turnedAgo < .05) strayed = true;
      return key || pointer && !strayed;
    },
    /** Once a frame, before the hiker moves. */
    update(dt: number, camera: THREE.Camera) {
      if (current && (Math.hypot(o.player.x - current.enter.x, o.player.z - current.enter.z) > 1.5 ||
          state.hidden && o.rooms()?.refused?.(current.site.id))) drop();
      state.update(dt);
      turnedAgo += dt;
      if (current && state.phase === 'out') { current = undefined; look = undefined; }
      const shade = state.blend;
      if (surround.style.display !== 'none') {
        surround.style.opacity = String(shade);
        if (!state.busy) surround.style.display = 'none';
      }
      // Stand-ins are small: past 160 m they are a few pixels and are left out.
      for (const h of built.values()) if (h.standIn) h.standIn.visible = (h.site.x - camera.position.x) ** 2 + (h.site.z - camera.position.z) ** 2 < 160 * 160;
    },
    /** The head inside a hide, from where the input wants it. */
    look(yaw: number, pitch: number, dt: number) {
      if (!look || state.phase !== 'in') return { yaw, pitch };
      if (Math.hypot(Math.atan2(Math.sin(yaw - seen.yaw), Math.cos(yaw - seen.yaw)), pitch - seen.pitch) > .002) turnedAgo = 0;
      const held = look.apply(yaw, pitch, dt);
      seen.yaw = held.yaw; seen.pitch = held.pitch;
      if (held.creak && current) {
        o.noise('creak', HIDE.creakLoudness, current.eye.x, current.eye.z);
        o.sound('creak', false);
      }
      return { yaw: held.yaw, pitch: held.pitch };
    },
    /**
     * Moves the camera (already at the hiker's own eyes and view) towards the hide's: in from where it was, out to where the
     * hiker stands. With reduced motion it is simply there.
     */
    camera(camera: THREE.PerspectiveCamera) {
      if (!current) return;
      const going = state.phase === 'in', t = o.reducedMotion() ? Number(going) : state.blend;
      // Duck at the mouth first, then in: a straight line would cross the walls.
      low.set(current.enter.x, current.eye.y, current.enter.z);
      if (t < .5) at.copy(going ? began : camera.position).lerp(low, t * 2);
      else at.copy(low).lerp(current.eye, t * 2 - 1);
      camera.position.copy(at);
      if (going && t < 1) camera.quaternion.copy(turnTo.copy(from).slerp(camera.quaternion, t));
    },
    drop,
    /** Dev and tests: every hide, and who is in it. */
    list() {
      return [...built.values()].map(h => ({ id: h.site.id, kind: h.site.kind, x: h.site.x, z: h.site.z, y: h.ground,
        enter: { x: h.enter.x, z: h.enter.z }, model: !h.standIn, who: o.rooms()?.who(h.site.id) }));
    },
    /** Dev: walk to a hide and get in (crouched with `quiet`), skipping the hold. */
    enter(id: string, quiet = false) { drop(); const h = built.get(id); if (h) o.stand(h.enter.x, h.enter.z); return enter(id, quiet); },
    leave: () => leave(quietly),
    dispose() {
      for (const f of off) f();
      for (const h of built.values()) h.standIn?.removeFromParent();
      for (const parts of geometries.values()) for (const [g] of parts) g.dispose();
      for (const m of Object.values(materials)) m.dispose();
      surround.remove(); o.collisions.replace('hides', []);
    },
  };
}
export type Hides = ReturnType<typeof createHides>;

function standInMaterials() {
  const flat = (name: string, color: number, roughness = .95, metalness = 0) =>
    new THREE.MeshStandardMaterial({ name: 'hide-' + name, color, roughness, metalness, side: THREE.DoubleSide });
  return { wood: flat('wood', 0x4b3b29), steel: flat('steel', 0x4f5a52, .62, .35), concrete: flat('concrete', 0x77746a, .9),
    turf: flat('turf', 0x39422a, 1), stone: flat('stone', 0x625e55) };
}

/** Each kind's stand-in in its own frame (y up, +z front), one mesh per material, open where the eyes look out. */
function standInGeometry(kind: HideKind, m: ReturnType<typeof standInMaterials>): [THREE.BufferGeometry, THREE.Material][] {
  const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const add = (material: THREE.Material, g: THREE.BufferGeometry) => { const list = parts.get(material); if (list) list.push(g); else parts.set(material, [g]); };
  const box = (material: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number) => add(material, new THREE.BoxGeometry(w, h, d).translate(x, y, z));
  if (kind === 'log') {
    add(m.wood, new THREE.CylinderGeometry(.6, .6, 4.2, 14, 1, true).rotateZ(Math.PI / 2).translate(0, .58, 0));
    add(m.wood, new THREE.CircleGeometry(.6, 14).rotateY(-Math.PI / 2).translate(-2.1, .58, 0));
  } else if (kind === 'culvert') {
    add(m.concrete, new THREE.CylinderGeometry(.6, .6, 3, 16, 1, true).rotateX(Math.PI / 2).translate(0, .55, 0));
    add(m.concrete, new THREE.RingGeometry(.6, .86, 16).translate(0, .55, 1.5));
    add(m.concrete, new THREE.CircleGeometry(.6, 16).rotateY(Math.PI).translate(0, .55, -1.5));
    box(m.turf, 2.8, .36, 2.8, 0, 1.33, -.05);
    for (const x of [-1.05, 1.05]) box(m.turf, .7, 1.16, 2.8, x, .57, -.05);
  } else if (kind === 'boat') {
    add(m.wood, new THREE.CylinderGeometry(.8, .8, 4.2, 16, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).scale(1, .65, 1).translate(0, .43, 0));
    for (const x of [-2.1, 2.1]) add(m.wood, new THREE.CircleGeometry(.8, 16, 0, Math.PI).rotateY(Math.PI / 2).scale(1, .65, 1).translate(x, .43, 0));
    for (const x of [-1.45, 1.45]) box(m.stone, .14, .43, 1.45, x, .215, 0);
  } else if (kind === 'locker') {
    box(m.steel, 1.1, 2, .03, 0, 1, -.295);
    for (const x of [-.535, .535]) box(m.steel, .03, 2, .62, x, 1, 0);
    for (const y of [.015, 1.985]) box(m.steel, 1.1, .03, .62, 0, y, 0);
    // The doors, louvred at eye height.
    box(m.steel, 1.08, 1.3, .02, 0, .65, .3);
    box(m.steel, 1.08, .24, .02, 0, 1.88, .3);
    for (let y = 1.33; y < 1.76; y += .075) box(m.steel, 1.08, .045, .02, 0, y, .3);
  } else {
    for (const x of [-1.5, 1.5]) box(m.stone, .2, 1.6, 3.6, x, .8, 0);
    box(m.stone, 3.2, 1.6, .2, 0, .8, -1.7);
    for (const x of [-1.05, 1.05]) box(m.stone, 1.1, 1.6, .24, x, .8, 1.68);
    box(m.stone, 1, .16, .24, 0, 1.52, 1.68);
    // The plank door, with the gaps you watch through.
    for (let x = -.39; x < .4; x += .26) box(m.wood, .215, 1.44, .06, x, .72, 1.68);
    box(m.turf, 3.3, .2, 3.7, 0, 1.7, -.05);
    add(m.turf, new THREE.SphereGeometry(1, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.65, .55, 1.75).translate(0, 1.75, -.1));
  }
  return [...parts].map(([material, list]) => {
    const merged = mergeGeometries(list, false)!;
    for (const g of list) g.dispose();
    return [merged, material];
  });
}
