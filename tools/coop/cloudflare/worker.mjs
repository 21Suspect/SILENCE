import { DurableObject } from 'cloudflare:workers';
import { createRooms, MAX_ROOMS } from '../rooms.mjs';

const reply = (status, text) => new Response(text, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});

// The static asset service handles game files before the Worker is invoked.
export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health') return reply(200, 'ok');
    if (url.pathname !== '/coop' || url.search) return reply(404, 'Not found');
    if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return reply(426, 'WebSocket required');
    if (request.headers.get('Origin') !== url.origin) return reply(403, 'Forbidden');
    // Host and guests rendezvous before sending their first message. Keep
    // previews and production isolated without putting invite codes in logs.
    return env.LOBBY.getByName(url.origin).fetch(request);
  },
};

export class Lobby extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.deadlines = new WeakMap();
    this.rooms = createRooms({ remember: (peer, info) => peer.serializeAttachment(info) });
    const joined = [];
    for (const peer of ctx.getWebSockets()) {
      if (peer.readyState !== 1) continue;
      const info = peer.deserializeAttachment();
      if (info) joined.push([peer, info]);
      else peer.close(1008, 'Handshake timed out');
    }
    this.rooms.restore(joined);
  }
  fetch() {
    if (this.ctx.getWebSockets().length >= MAX_ROOMS * 4) return reply(503, 'No rooms available');
    const [client, peer] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(peer);
    this.deadlines.set(peer, setTimeout(() => peer.close(1008, 'Handshake timed out'), 10000));
    return new Response(null, { status: 101, webSocket: client });
  }
  clearDeadline(peer) {
    const timer = this.deadlines.get(peer);
    if (timer !== undefined) { clearTimeout(timer); this.deadlines.delete(peer); }
  }
  webSocketMessage(peer, message) {
    this.clearDeadline(peer);
    this.rooms.receive(peer, message);
  }
  webSocketClose(peer) {
    this.clearDeadline(peer);
    this.rooms.leave(peer);
  }
  webSocketError(peer) {
    this.webSocketClose(peer);
    peer.close(1011, 'Connection failed');
  }
}
