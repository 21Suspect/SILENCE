import * as THREE from 'three';
import type { Coop } from './coop';
import type { Settings } from './settings';
import { createRescue, freshRescue, inReach, type Fallen, type RescueEvent, type RescueRequest, type RescueState } from '../sim/run/rescue';
import { isDownedPose, type DownedPose } from '../sim/player/downed-pose';
import type { Pose } from '../sim/run/party';
import { isCase } from '../sim/run/field-cases';
import { moveCharacter, type createCollisionWorld } from '../sim/world/collision';
import { createRescueHud } from '../ui/rescue-hud';
import type { WorldV2 } from '../render/props/world-v2';
import { lineOfSight } from '../render/props/interaction';
import { createRescueView } from '../render/props/rescue-view';
import type { createCrew } from '../render/props/crew';
import type { ForestAudio } from '../audio/audio';
import { createRescueContacts } from '../audio/rescue-contacts';

type Setup = {
  container: HTMLElement; scene: THREE.Scene; settings: Settings; channel: Coop; audio: ForestAudio;
  crew: ReturnType<typeof createCrew>; collisions: ReturnType<typeof createCollisionWorld>; world?: WorldV2;
  support(x:number,z:number,y:number): number; ground(x:number,z:number): number; water(x:number,z:number): number | undefined;
  now(): number; pose(id:string): Pose | undefined; note(text:string,seconds?:number):void;
  send(request:RescueRequest):void; restored(id:string,at:DownedPose):void;
};

export function createFieldRescue(o: Setup) {
  const {channel, world, settings, collisions} = o, me = channel.me;
  const hud = createRescueHud(o.container, settings);
  const contacts = createRescueContacts();
  const view = createRescueView(o.scene,o.crew,o.support,collisions,me,o.pose);
  const start = new THREE.Vector3(), end = new THREE.Vector3();
  let replica = freshRescue(), focus: Fallen | undefined, attending: number | undefined;
  const state = () => channel.guest ? replica : host.state;
  const mine = () => state().down.find(d => d.id === me);
  const carried = () => state().down.find(d => d.carrier === me);
  const visible = (p:Pose, at:DownedPose) =>
    lineOfSight(collisions, start.set(p.x,p.y+(p.crouch?1.05:1.55),p.z), end.set(at.x,at.y+.18,at.z),.14);

  // Try the exact hip position first when getting up. On a drop, lay them just
  // ahead of our feet. Avoid moving someone through a wall or off a pier.
  function placement(p: DownedPose, drop: boolean) {
    const yaw = p.yaw ?? 0;
    for (const [offset, angle] of drop ? [[1.05,0],[.84,.68],[.84,-.68],[.62,0],[.7,1.3],[.7,-1.3]]
      : [[0,0],[.45,0],[.45,1.57],[.45,-1.57],[.45,3.14]]) {
      const dx = -offset * Math.sin(yaw+angle), dz = -offset * Math.cos(yaw+angle);
      const safe = moveCharacter(p,dx,dz,1.69,o.ground,collisions);
      if (Math.abs(safe.y - p.y) > (drop ? .58 : 1.15) || Math.hypot(safe.x-p.x-dx,safe.z-p.z-dz) > (drop ? .24 : .54)) continue;
      if (drop && (o.water(safe.x,safe.z) ?? -Infinity) > safe.y + .05) continue;
      return { ...safe, yaw };
    }
  }

  function cue(e: RescueEvent) {
    const {id,at,kind} = e;
    if (kind === 'revive') {
      o.restored(id,at);
      o.note(id === me ? 'Back on your feet · move quietly' : 'Hiker revived',2.4);
    }
    if (kind === 'kit') o.note('First aid shared · ' + state().kits + ' kits',2.4);
    if (kind === 'carry' || kind === 'drop') {
      const d = state().down.find(v => v.id === id);
      if (d) contacts.move(d,o.now());
    }
    o.audio.rescueCue(kind,at.x,at.y+.32,at.z,id === me);
  }
  const host = createRescue({
    pose:o.pose, visible, placement, cue,
    kit(site,p) {
      if (!world || channel.ids.length < 2 || world.ended || !isCase(site) || !world.objectiveState.searched?.includes(site)) return;
      const at = world.interaction.position('aid:'+site);
      if (!at || !visible(p,at) || at.distanceToSquared(start) > 2.82**2) return;
      return { x:at.x,y:at.y,z:at.z };
    },
  });
  const request = (r: RescueRequest) => {
    if (channel.guest) o.send(r);
    else if (!host.request(me,r) && r.kind === 'drop') o.note('Find level ground to set them down');
  };

  function receive(next: RescueState) {
    if (next.version === replica.version || !Array.isArray(next.down) || next.down.length > 3 ||
        !Array.isArray(next.returned) || !Array.isArray(next.claimed) ||
        !next.down.every(d => d && isDownedPose(d.pose)) || !next.returned.every(r => r && isDownedPose(r.at))) return;
    const prev = replica;
    replica = next;
    for (const d of next.down) {
      const old = prev.down.find(v => v.id === d.id);
      if (!old || old.carrier !== d.carrier) cue({ kind:d.carrier?'carry':old?'drop':'down',id:d.id,at:d.pose });
    }
    for (const r of next.returned) {
      if (prev.down.some(d => d.id === r.id) && !prev.returned.some(old => old.serial === r.serial))
        cue({kind:'revive',id:r.id,at:r.at});
    }
    for (const site of next.claimed) if (!prev.claimed.includes(site) && isCase(site)) {
      const at=world?.interaction.position('aid:'+site);
      if (at) cue({kind:'kit',id:'',at});
    }
  }

  function frame(active: boolean, free: boolean, held: boolean) {
    const s = state(), now = o.now(), self = mine(), load = carried();
    focus = undefined;
    if (free && active && !self && !load && s.down.length) {
      const p = o.pose(me)!;
      let distance = Infinity;
      for (const d of s.down) {
        if (d.carrier || !inReach(p,d.pose)) continue;
        const range = Math.hypot(d.pose.x-p.x,d.pose.z-p.z);
        if (range < distance && visible(p,d.pose)) { focus=d; distance=range; }
      }
    }
    attending = held && s.kits ? focus?.serial : undefined;
    if (!channel.guest && s.down.length) host.attend(me,attending,now);
    // The guest can release the key a frame before the host cancels the hold.
    // Use the accepted hold for progress and the local release for silence.
    if (active && s.down.length) for (const d of state().down) {
      const helper = d.help?.by === me;
      const kind = contacts.advance(d,now,!helper || d.serial === attending);
      if (!kind) continue;
      const at = d.carrier && o.pose(d.carrier) || d.pose;
      const close = d.id === me || (kind === 'shoulder' ? d.carrier === me : kind !== 'settle' && helper);
      o.audio.rescueCue(kind,at.x,at.y+(kind === 'shoulder'?1.34:.32),at.z,close);
    }
    const urgent = self ?? load ?? focus ?? s.down[0];
    hud.show(active ? urgent : undefined,now,me,s.kits,!!focus,s.down.length);
  }

  return {
    host, view, receive, frame, state, mine, carried, placement,
    get focus() { return focus; }, get attending() { return attending; },
    request,
    carry() {
      const load = carried(), target = load ?? focus;
      if (!target) return false;
      request({ kind:load ? 'drop' : 'carry', serial:target.serial });
      return true;
    },
    location(d: Fallen) { return d.carrier && o.pose(d.carrier) || d.pose; },
    roster() {
      if (!channel.guest) { host.roster(channel.ids); return; }
      // The relay's roster may arrive a frame before the host's drop. Use
      // the last carrier position as the camera and body's fallback until
      // that authoritative safe landing and its sound arrive together.
      if (!replica.down.length) return;
      const down=replica.down.filter(d=>channel.ids.includes(d.id)).map(d=>{
        const p=d.carrier&&!channel.ids.includes(d.carrier)&&o.pose(d.carrier);
        return p?{...d,pose:{x:p.x,y:p.y,z:p.z,yaw:p.yaw}}:d;
      });
      replica={...replica,down};
    },
    reset() {
      // Rejoining observers can receive the same version they saw before
      // disconnecting. Accept that first full frame even if nobody moved.
      if (channel.guest) replica={...replica,version:-1,down:[],returned:[]}; else host.reset();
      focus=undefined;attending=undefined;
      contacts.reset();
      hud.show(undefined,0,me,0,false,0);
    },
    dispose() { hud.dispose();view.dispose(); },
  };
}
