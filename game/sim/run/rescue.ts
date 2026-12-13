import type { DownedPose } from '../player/downed-pose';
import type { CaseId } from './field-cases';
import type { Pose } from './party';

// Times use simulated, active seconds. A paused host or fast-forwarded sun cannot
// spend the team's rescue time. Only the host can create a fall or return a hiker.
export const RESCUE = { window: 90, seconds: 3, reach: 2.25, grace: 4, stale: .36 } as const;
export type Fallen = {
  id: string; slot: number; pose: DownedPose; until: number; serial: number;
  carrier?: string; help?: { by: string; start: number };
};
export type Returned = { id: string; serial: number; at: DownedPose; safeUntil: number };
export type RescueState = { version: number; claimed: CaseId[]; kits: number; down: Fallen[]; returned: Returned[] };
export type RescueRequest = { kind: 'kit'; site: CaseId } | { kind: 'carry' | 'drop'; serial: number };
// A guest echoes the host clock it has actually seen, never a duration or
// a successful result. A new press cannot inherit a lost release.
export type AidReceipt = { attempt: number; seen: number };
export type RescueEvent = { kind: 'down' | 'carry' | 'drop' | 'revive' | 'kit'; id: string; at: DownedPose };
export function freshRescue(): RescueState {
  return { version: 0, claimed: [], kits: 1, down: [], returned: [] };
}

export function inReach(p: Pose, at: DownedPose) {
  const x = at.x - p.x, z = at.z - p.z, d = Math.hypot(x, z);
  return !p.bike && Math.abs(p.y - at.y) < 1.45 && d <= RESCUE.reach &&
    (d < .85 || -(x * Math.sin(p.yaw) + z * Math.cos(p.yaw)) > d * .52);
}

type Options = {
  pose(id: string): Pose | undefined;
  visible(p: Pose, at: DownedPose): boolean;
  placement(at: DownedPose, drop: boolean): DownedPose | undefined;
  kit(site: CaseId, p: Pose): DownedPose | undefined;
  cue(e: RescueEvent): void;
};
export function createRescue(o: Options) {
  let s = freshRescue();
  const last = new Map<string, { arrived:number; seen:number; attempt?:number }>();
  const fallen = (id: string) => s.down.find(d => d.id === id);
  const load = (id: string) => s.down.find(d => d.carrier === id);
  const change = (patch: Partial<RescueState>) => { s = { ...s, ...patch, version: s.version + 1 }; };
  const replace = (next: Fallen) => change({ down: s.down.map(d => d.id === next.id ? next : d) });
  const removeWork = (by: string) => {
    last.delete(by);
    for (const d of s.down) if (d.help?.by === by) replace({ ...d, help: undefined });
  };
  const accessible = (by: string, d: Fallen | undefined, p = o.pose(by)): d is Fallen =>
    !!d && !d.carrier && !fallen(by) && !load(by) && !!p && inReach(p, d.pose) && o.visible(p, d.pose);

  function drop(d: Fallen, force: boolean) {
    const p = d.carrier && o.pose(d.carrier);
    const spot = p && o.placement(p, true);
    if (!spot && !force) return false;
    const pose = spot || (p ? { x:p.x, y:p.y, z:p.z, yaw:p.yaw } : d.pose);
    replace({ ...d, carrier: undefined, pose, serial: s.version + 1 });
    o.cue({ kind: 'drop', id: d.id, at: pose });
    return true;
  }
  return {
    get state() { return s; }, fallen, load,
    interrupt(id: string) {
      const carrying = load(id);
      if (carrying) drop(carrying, true);
      removeWork(id);
    },
    protected(id: string, now: number) {
      return !!fallen(id) || s.returned.some(r => r.id === id && r.safeUntil > now);
    },
    down(id: string, slot: number, pose: DownedPose, now: number) {
      if (fallen(id)) return;
      const carrying = load(id);
      if (carrying) drop(carrying, true);
      removeWork(id);
      change({ down: [...s.down, { id, slot, pose, serial: s.version + 1, until: now + RESCUE.window }],
        returned: s.returned.filter(r => r.id !== id) });
      o.cue({ kind: 'down', id, at: pose });
    },
    request(by: string, action: RescueRequest) {
      const p = o.pose(by);
      if (!p || p.bike || fallen(by) || !action) return false;
      if (action.kind === 'kit') {
        if (load(by) || s.claimed.includes(action.site)) return false;
        const at = o.kit(action.site, p);
        if (!at) return false;
        change({ claimed: [...s.claimed, action.site], kits: s.kits + 1 });
        o.cue({ kind: 'kit', id: by, at });
        return true;
      }
      const d = s.down.find(a => a.serial === action.serial);
      if (!d) return false;
      if (action.kind === 'drop') return d.carrier === by && drop(d, false);
      if (action.kind !== 'carry' || !accessible(by, d, p) || d.help) return false;
      removeWork(by);
      replace({ ...d, serial: s.version + 1, carrier: by });
      o.cue({ kind: 'carry', id: d.id, at: d.pose });
      return true;
    },
    // The guest sends the serial they are attending with each pose, never an
    // elapsed duration or a result. A new fall, drop, or pause invalidates it.
    attend(by: string, serial: number | undefined, now: number, receipt?: AidReceipt) {
      const recent=last.get(by);
      const existing = s.down.find(d => d.help?.by === by);
      if (existing && (existing.serial !== serial || !recent || now-recent.arrived>RESCUE.stale ||
          recent.attempt!==receipt?.attempt)) removeWork(by);
      if (serial === undefined || !s.kits) return;
      const d = s.down.find(a => a.serial === serial);
      if (!accessible(by, d) || (d.help && d.help.by !== by)) { removeWork(by); return; }
      if (!d.help) replace({ ...d, help: { by, start: now } });
      const pulse=recent??{arrived:now,seen:now};
      pulse.arrived=now;
      pulse.seen=receipt ? Math.min(receipt.seen,now) : Infinity;
      pulse.attempt=receipt?.attempt;
      last.set(by,pulse);
    },
    // One cast-off or day change is enough to clear every outstanding fall.
    reset() {
      if (s.down.length || s.returned.length) change({ down: [], returned: [] });
      last.clear();
    },
    roster(ids: readonly string[]) {
      for (const d of s.down) {
        if (d.carrier && !ids.includes(d.carrier)) drop(d, true);
        if (d.help && !ids.includes(d.help.by)) removeWork(d.help.by);
      }
      const down = s.down.filter(d => ids.includes(d.id));
      const returned = s.returned.filter(d => ids.includes(d.id));
      if (down.length !== s.down.length || returned.length !== s.returned.length) change({ down, returned });
      for (const key of last.keys()) if (!ids.includes(key)) last.delete(key);
    },
    step(now: number, ids: readonly string[]) {
      if (!s.down.length) return false;
      if (ids.every(id => fallen(id))) return true;
      for (const d of s.down) {
        const expired=now>=d.until;
        if (!d.help) { if(expired)return true; continue; }
        const { by, start } = d.help;
        const pulse=last.get(by),ready=start+RESCUE.seconds;
        // A hold completed in time can still be waiting on its final reply.
        // Allow one heartbeat timeout each way, only while updates keep arriving.
        if (expired && (ready>d.until || now-d.until>2*RESCUE.stale)) return true;
        if (!s.kits || !pulse || now-pulse.arrived>RESCUE.stale || !accessible(by, d)) {
          removeWork(by);if(expired)return true;continue;
        }
        // A queued pose sent before the release can arrive after the clock
        // reaches three seconds. Wait for a still-held reply to that frame.
        if (now<ready || pulse.seen<ready) continue;
        const at = o.placement(d.pose, false);
        if (!at) { removeWork(by); if(expired)return true; continue; }
        last.delete(by);
        const returned = { id: d.id, serial: d.serial, at, safeUntil: now + RESCUE.grace };
        change({ kits: s.kits - 1, down: s.down.filter(a => a.id !== d.id), returned: [...s.returned, returned] });
        o.cue({ kind: 'revive', id: d.id, at });
      }
      return false;
    },
  };
}
