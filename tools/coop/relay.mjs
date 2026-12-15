import { WebSocketServer } from 'ws';
import { createRooms, MAX_MESSAGE, MAX_ROOMS } from './rooms.mjs';

export function attachRelay(server, { origin = process.env.SILENCE_ORIGIN, maxRooms = MAX_ROOMS } = {}) {
  const rooms = createRooms({ maxRooms });
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE, perMessageDeflate: false });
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
    const deadline = setTimeout(() => peer.close(1008, 'Handshake timed out'), 10000);
    alive.add(peer);
    peer.on('pong', () => alive.add(peer));
    peer.on('error', () => peer.terminate());
    peer.on('close', () => { clearTimeout(deadline); rooms.leave(peer); });
    peer.on('message', (bytes, binary) => {
      clearTimeout(deadline);
      rooms.receive(peer, binary ? null : bytes.toString());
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
    sockets.close();
  };
  server.once('close', dispose);
  return { dispose, get roomCount() { return rooms.roomCount; } };
}
