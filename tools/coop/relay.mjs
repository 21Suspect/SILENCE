import { randomBytes } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';

// Rooms live exactly as long as their host. The relay owns membership and stamps the sender.
// Only a host may publish world state. Guests can only send their own inputs to that host.
export function attachRelay(server, { origin = process.env.SILENCE_ORIGIN, maxRooms = 128 } = {}) {
  const rooms = new Map(), sockets = new WebSocketServer({ noServer: true, maxPayload: 32768, perMessageDeflate: false });
  const resumes = new WeakMap();
  const send = (peer, data) => {
    if (peer.readyState !== WebSocket.OPEN) return;
    if (peer.bufferedAmount > 262144) { peer.close(1013, 'Slow connection'); return; }
    peer.send(JSON.stringify(data));
  };
  const publish = room => {
    const ids = [...room.members.keys()];
    // Keep each coat colour stable when someone leaves a gap in the middle of the roster.
    const slots = ids.map(id => room.slots.get(id));
    for (const peer of room.members.values()) send(peer, { type: 'roster', code: room.code, ids, slots, resume: resumes.get(peer) });
  };
  const upgrade = (request, socket, head) => {
    if (request.url !== '/coop') return;
    const source = request.headers.origin;
    const allowed = origin ? source === origin : source === 'http://' + request.headers.host || source === 'https://' + request.headers.host;
    if (!allowed || sockets.clients.size >= maxRooms * 4) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return;
    }
    sockets.handleUpgrade(request, socket, head, peer => sockets.emit('connection', peer));
  };
  server.on('upgrade', upgrade);
  const alive = new WeakSet();
  sockets.on('connection', peer => {
    let room, id, tokens = 65, last = Date.now();
    const reject = message => peer.close(1008, message);
    const deadline = setTimeout(() => reject('Handshake timed out'), 10000);
    alive.add(peer);
    peer.on('pong', () => alive.add(peer));
    peer.on('error', () => peer.terminate());
    peer.on('close', () => {
      clearTimeout(deadline);
      if (!room || room.members.get(id) !== peer) return;
      room.members.delete(id); room.slots.delete(id);
      if (id === 'local') {
        rooms.delete(room.code);
        for (const guest of room.members.values()) guest.close(1000, 'Host left');
        room.members.clear();
      } else publish(room);
    });
    peer.on('message', (bytes, binary) => {
      if (peer.readyState !== WebSocket.OPEN) return;
      const now = Date.now();
      tokens = Math.min(65, tokens + Math.max(0, now - last) * .045) - 1; last = now;
      if (binary || tokens < 0 || (id !== 'local' && bytes.length > 2048)) return reject('Invalid traffic');
      let msg;
      try { msg = JSON.parse(bytes.toString()); } catch { return reject('Bad message'); }
      if (!msg || typeof msg.type !== 'string') return reject('Bad message');
      if (!room) {
        if (msg.version !== 1 || !Number.isSafeInteger(msg.seed)) return reject('Incompatible game');
        if (msg.type === 'create') {
          if (rooms.size >= maxRooms) return reject('No rooms available');
          id = 'local';
          room = { code: randomBytes(12).toString('base64url'), members: new Map(), slots: new Map(), seed: msg.seed };
          rooms.set(room.code, room);
        } else if (msg.type === 'join') {
          const found = rooms.get(msg.code);
          if (!found) return reject('Invite expired');
          if (found.seed !== msg.seed) return reject('Wrong island');
          if (typeof msg.id !== 'string' || !/^p[a-f0-9]{16}$/.test(msg.id)) return reject('Invalid hiker');
          // A laptop can regain its connection before the heartbeat notices the old
          // socket. Only that tab has its own resume key. It never enters an invite.
          const previous = found.members.get(msg.id);
          if (previous) {
            if (!resumes.has(previous) || resumes.get(previous) !== msg.resume) return reject('Hiker already connected');
            room = found; id = msg.id; clearTimeout(deadline);
            resumes.set(peer, randomBytes(18).toString('base64url'));
            room.members.set(id, peer); previous.terminate(); publish(room);
            return;
          }
          if (found.members.size >= 4) return reject('Room full');
          resumes.set(peer, randomBytes(18).toString('base64url'));
          room = found; id = msg.id;
        } else return reject('Expected invite');
        const used = new Set(room.slots.values());
        room.slots.set(id, [0,1,2,3].find(slot => !used.has(slot)));
        clearTimeout(deadline); room.members.set(id, peer); publish(room);
        return;
      }
      if (room.members.get(id) !== peer) return;
      if (id === 'local' && msg.type === 'world') {
        for (const [other, guest] of room.members) if (other !== id) send(guest, msg);
      } else if (id !== 'local' && msg.type === 'input') {
        const host = room.members.get('local');
        if (host) send(host, { type: 'input', from: id, data: msg.data });
      } else reject('Wrong role');
    });
  });
  const heartbeat = setInterval(() => {
    for (const socket of sockets.clients) {
      if (!alive.has(socket)) socket.terminate();
      else { alive.delete(socket); socket.ping(); }
    }
  }, 20000);
  heartbeat.unref();
  const dispose = () => {
    clearInterval(heartbeat); server.off('upgrade', upgrade);
    for (const socket of sockets.clients) socket.terminate();
    sockets.close(); rooms.clear();
  };
  server.once('close', dispose);
  return { dispose, get roomCount() { return rooms.size; } };
}
