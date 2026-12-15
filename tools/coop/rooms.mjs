// Both transports keep the same wire format. The room code arrives in the
// first WebSocket message, so it never needs to appear in an HTTP request.
export const MAX_ROOMS = 128;
export const MAX_MESSAGE = 32768;
const encoder = new TextEncoder();
const key = n => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replaceAll('+', '-').replaceAll('/', '_');

export function createRooms({ maxRooms = MAX_ROOMS, remember = () => {} } = {}) {
  const rooms = new Map(), sessions = new WeakMap(), rates = new WeakMap();
  const send = (peer, text) => {
    if (peer.readyState !== 1) return;
    if (peer.bufferedAmount > 262144) { peer.close(1013, 'Slow connection'); return; }
    peer.send(text);
  };
  function publish(room) {
    const ids = [...room.members.keys()];
    const slots = [...room.members.values()].map(peer => sessions.get(peer).slot);
    for (const peer of room.members.values()) {
      // Only this guest receives its own reconnect key. Never send it to the host.
      send(peer, JSON.stringify({ type: 'roster', code: room.code, ids, slots, resume: sessions.get(peer).resume }));
    }
  }
  function attach(peer, room, info) {
    room.members.set(info.id, peer);
    sessions.set(peer, { ...info, room });
    room.next = Math.max(room.next, info.order + 1);
  }
  function join(peer, msg) {
    const reject = reason => peer.close(1008, reason);
    if (msg.version !== 1 || !Number.isSafeInteger(msg.seed)) return reject('Incompatible game');
    let room, id, slot, order, resume, previous;
    if (msg.type === 'create') {
      if (rooms.size >= maxRooms) return reject('No rooms available');
      id = 'local'; slot = 0; order = 0;
      room = { code: key(12), seed: msg.seed, members: new Map(), next: 1 };
      rooms.set(room.code, room);
    } else if (msg.type === 'join') {
      room = rooms.get(msg.code);
      if (!room) return reject('Invite expired');
      if (room.seed !== msg.seed) return reject('Wrong island');
      id = msg.id;
      if (typeof id !== 'string' || !/^p[a-f0-9]{16}$/.test(id)) return reject('Invalid hiker');
      previous = room.members.get(id);
      if (previous) {
        const old = sessions.get(previous);
        if (!old.resume || old.resume !== msg.resume) return reject('Hiker already connected');
        slot = old.slot; order = old.order;
      } else {
        if (room.members.size >= 4) return reject('Room full');
        const used = new Set([...room.members.values()].map(p => sessions.get(p).slot));
        slot = [1, 2, 3].find(n => !used.has(n));
        order = room.next;
      }
      resume = key(18);
    } else return reject('Expected invite');
    const info = { id, slot, order, code: room.code, seed: room.seed, resume };
    remember(peer, info);
    attach(peer, room, info);
    if (previous) previous.close(4000, 'Reconnected');
    publish(room);
  }
  return {
    get roomCount() { return rooms.size; },
    // A sleeping Worker can wake with sockets in any order. Recover the
    // original roster from the live sockets alone. No game state is stored.
    restore(entries) {
      for (const [peer, info] of entries.sort((a, b) => a[1].order - b[1].order)) {
        const { id, code, seed } = info;
        if (id === 'local') rooms.set(code, { code, seed, members: new Map(), next: 1 });
        const room = rooms.get(code);
        if (room) attach(peer, room, info);
        else peer.close(1000, 'Host left');
      }
    },
    leave(peer) {
      const session = sessions.get(peer);
      if (!session) return;
      sessions.delete(peer);
      const { id, room } = session;
      if (room.members.get(id) !== peer) return;
      room.members.delete(id);
      if (id !== 'local') { publish(room); return; }
      rooms.delete(room.code);
      for (const guest of room.members.values()) guest.close(1000, 'Host left');
      room.members.clear();
    },
    receive(peer, text) {
      if (peer.readyState !== 1) return;
      const session = sessions.get(peer), now = Date.now(), limit = session?.id === 'local' ? MAX_MESSAGE : 2048;
      const rate = rates.get(peer) ?? { tokens: 65, last: now };
      rate.tokens = Math.min(65, rate.tokens + Math.max(0, now - rate.last) * .045) - 1;
      rate.last = now; rates.set(peer, rate);
      if (rate.tokens < 0 || typeof text !== 'string' || text.length > limit ||
          (text.length * 3 > limit && encoder.encode(text).length > limit)) return peer.close(1008, 'Invalid traffic');
      let msg;
      try { msg = JSON.parse(text); } catch { return peer.close(1008, 'Bad message'); }
      if (!msg || typeof msg.type !== 'string') return peer.close(1008, 'Bad message');
      if (!session) return join(peer, msg);
      const { id, room } = session;
      if (room.members.get(id) !== peer) return;
      if (id === 'local' && msg.type === 'world') {
        for (const [other, guest] of room.members) if (other !== id) send(guest, text);
      } else if (id !== 'local' && msg.type === 'input') {
        const host = room.members.get('local');
        if (host) send(host, JSON.stringify({ type: 'input', from: id, data: msg.data }));
      } else peer.close(1008, 'Wrong role');
    },
  };
}
