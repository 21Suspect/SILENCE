import type { ObjectiveState, ObjectiveEvent } from '../sim/objectives/objectives';
import type { RunState } from '../sim/run/run';
import type { RescueState } from '../sim/run/rescue';
import type { CaptureStamp } from '../sim/player/capture';
import type { PebbleRequest, PebbleState } from '../sim/player/pebble-pocket';
import type { FlareRequest, FlareState } from '../sim/player/flare-pocket';
import type { HideRequest, HideRoomsState } from '../sim/player/hide';
import type { DoorUpdate, Input as HikerInput, Mark, Pose, Sound } from '../sim/run/party';

export type Input = HikerInput & { pebble?: PebbleRequest; flare?: FlareRequest; hide?: HideRequest };

export type Cue = { id: number; kind: string; at: number; x: number; y: number; z: number };
export type Body = {
  x: number; y: number; z: number; yaw: number; speed: number; visible: boolean;
  stun: string; left: number; pin: number; behaviour: string; grabbing: boolean; warning?: boolean; cause?: string;
  gaze?: { x: number; y: number; z: number }; recoil?: number; peering?: number; cues?: Cue[];
};
export type Snapshot = {
  run: RunState; hours: number; elapsed: number; paused: boolean; wake: number; taken?: string;
  members: [string, Pose][]; body: Body; doors: DoorUpdate[]; mark?: Mark; capture?: CaptureStamp;
  objectives?: ObjectiveState; events?: ObjectiveEvent[]; sounds?: Sound[];
  rescue?: RescueState; pebbles?: PebbleState; flares?: FlareState; hides?: HideRoomsState;
};
export type PartyEvents = {
  roster(ids: string[]): void; input(id: string, data: Input): void; world(data: Snapshot): void; closed(reason: string): void;
};
const randomId = () => 'p' + Array.from(crypto.getRandomValues(new Uint8Array(8)), n => n.toString(16).padStart(2, '0')).join('');

const SOFT_LIMIT = 128 * 1024, HARD_LIMIT = 256 * 1024;
const roomCode = /^[a-zA-Z0-9_-]{16}$/, hiker = /^p[a-f0-9]{16}$/;
const roster = (ids: unknown): ids is string[] => Array.isArray(ids) && ids.length >= 1 && ids.length <= 4 &&
  ids[0] === 'local' && ids.slice(1).every(id => typeof id === 'string' && hiker.test(id)) && new Set(ids).size === ids.length;

/** Offline until a player explicitly hosts or joins. The invitation stays in the URL fragment. */
export function createCoop(seed: number) {
  const invite = new URLSearchParams(location.hash.slice(1)).get('room');
  const guest = !!invite && seed !== 0, me = guest ? randomId() : 'local';
  let socket: WebSocket | undefined, code = '', events: PartyEvents | undefined, ids = [me], slots = [0];
  const slotOf = (id: string) => slots[ids.indexOf(id)] ?? 0;
  let connecting = false, disposed = false, cancel: (() => void) | undefined, resume: string | undefined;

  // Replaceable poses can wait a frame. Give interactions and completed work a margin
  // of their own, then close a wedged socket so the host can recover that player's gear.
  const send = (msg: unknown, important = false) => {
    if (!socket || socket.readyState !== WebSocket.OPEN || disposed) return false;
    if (socket.bufferedAmount >= HARD_LIMIT) { socket.close(4008, 'Connection too slow'); return false; }
    if (!important && socket.bufferedAmount >= SOFT_LIMIT) return false;
    socket.send(JSON.stringify(msg));
    return true;
  };
  return {
    me, guest,
    get ids() { return ids; },
    get slot() { return slotOf(me); },
    slotOf,
    get online() { return !!code; },
    get hosting() { return !guest && !!code; },
    get url() {
      if (!code) return '';
      const url = new URL(location.pathname, location.origin);
      url.searchParams.set('seed', String(seed)); url.hash = 'room=' + code;
      return url.toString();
    },
    listen(callbacks: PartyEvents) { events = callbacks; },
    input(data: Input) {
      return !!(guest && code) && send({ type: 'input', data }, !!(data.action || data.door || data.ping || data.rescue || data.pebble || data.flare || data.hide || data.attending===0));
    },
    world(data: Snapshot) {
      return !!(!guest && code && ids.length > 1) && send({ type: 'world', data }, !!data.events?.length || !!data.sounds?.some(n => n.source === 'stone'));
    },
    connect(): Promise<void> {
      if (disposed) return Promise.reject(new Error('Room closed'));
      if (code) return Promise.resolve();
      if (connecting) return Promise.reject(new Error('Already connecting'));
      if (guest && !roomCode.test(invite!)) return Promise.reject(new Error('Incomplete invitation'));
      return new Promise<void>((resolve, reject) => {
        const url = new URL(import.meta.env?.VITE_COOP_URL || '/coop', location.origin);
        url.protocol = url.protocol === 'https:' || url.protocol === 'wss:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(url); socket = ws; connecting = true;
        const fail = (reason: string) => {
          clearTimeout(timer);
          if (ws !== socket) return;
          const joined = !!code;
          code = ''; connecting = false; socket = undefined; ids = [me]; slots = [0]; cancel = undefined;
          if (!joined) reject(new Error(reason));
          else if (!disposed) events?.closed(reason);
        };
        // A slow proxy can leave a handshake in CLOSING. Release the controls immediately
        // and ignore all responses from that attempt, including a late close after retry.
        const timer = setTimeout(() => { fail('Relay took too long to reply'); ws.close(); }, 9000);
        cancel = () => { fail('Room closed'); ws.close(); };
        ws.onopen = () => {
          if (ws === socket) send({ type: guest ? 'join' : 'create', code: invite, id: me, seed, version: 1, resume });
        };
        ws.onmessage = e => {
          if (disposed || ws !== socket) return;
          let m;
          try { m = JSON.parse(e.data); } catch { return; }
          if (m?.type === 'roster') {
            if (typeof m.code !== 'string' || !roomCode.test(m.code) || (guest && m.code !== invite) || (code && m.code !== code) ||
                !roster(m.ids) || !m.ids.includes(me)) { fail('Invalid room roster'); ws.close(); return; }
            clearTimeout(timer); connecting = false; code = m.code; ids = m.ids;
            if (guest && typeof m.resume === 'string') resume = m.resume;
            slots = Array.isArray(m.slots) && m.slots.length === ids.length && m.slots[0] === 0 &&
              m.slots.every((n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 4) &&
              new Set(m.slots).size === m.slots.length ? m.slots : ids.map((_, i) => i);
            events?.roster(ids); resolve();
          } else if (code && m?.type === 'world' && guest && m.data) events?.world(m.data);
          else if (code && m?.type === 'input' && !guest && m.from !== me && ids.includes(m.from) && m.data) events?.input(m.from, m.data);
        };
        ws.onclose = e => fail(e.reason || (code ? 'Connection lost' : 'Co-op relay unavailable'));
      });
    },
    dispose() { disposed = true; cancel?.(); events = undefined; resume = undefined; },
  };
}
export type Coop = ReturnType<typeof createCoop>;
