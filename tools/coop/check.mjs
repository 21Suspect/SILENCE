/** Post-deploy check for the game's own relay. No dev hooks or browser required. */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import WebSocket from 'ws';

const [game = 'http://127.0.0.1:8787', relay] = process.argv.slice(2);
const site = new URL(game), endpoint = new URL(relay ?? '/coop', site);
if (endpoint.protocol === 'https:') endpoint.protocol = 'wss:';
if (endpoint.protocol === 'http:') endpoint.protocol = 'ws:';
assert.ok(['http:', 'https:'].includes(site.protocol) && ['ws:', 'wss:'].includes(endpoint.protocol));
assert.ok(site.protocol !== 'https:' || endpoint.protocol === 'wss:', 'An HTTPS site needs a secure socket');
const page = await fetch(site, { signal: AbortSignal.timeout(15000) });
assert.ok(page.ok && (await page.text()).includes('<title>SILENCE</title>'), 'The site did not return the SILENCE build');

const signal = AbortSignal.timeout(15000);
const sockets = [];
async function connect() {
  const ws = new WebSocket(endpoint, { origin: site.origin, handshakeTimeout: 10000 });
  sockets.push(ws);
  await once(ws, 'open', { signal });
  return ws;
}
const receive = async ws => JSON.parse((await once(ws, 'message', { signal }))[0]);
try {
  const host = await connect(), hostReady = receive(host);
  const seed = 7741;
  host.send(JSON.stringify({ type: 'create', version: 1, seed }));
  const { code } = await hostReady;
  assert.match(code, /^[\w-]{16}$/, 'Relay did not create an invitation');
  const guest = await connect(), id = 'p' + randomBytes(8).toString('hex');
  const both = Promise.all([receive(host), receive(guest)]);
  guest.send(JSON.stringify({ type: 'join', version: 1, code, seed, id }));
  for (const roster of await both) assert.deepEqual(roster.ids, ['local', id]);
  const input = receive(host);
  guest.send(JSON.stringify({ type: 'input', data: { ping: { x: 8, z: 12 } } }));
  assert.deepEqual(await input, { type: 'input', from: id, data: { ping: { x: 8, z: 12 } } });
  const reply = receive(guest);
  host.send(JSON.stringify({ type: 'world', data: { wake: 7 } }));
  assert.deepEqual(await reply, { type: 'world', data: { wake: 7 } });
  console.log('SILENCE build, room creation, guest join and two-way messages passed.');
} finally {
  for (const peer of sockets) {
    if (peer.readyState === WebSocket.OPEN) peer.close();
    else if (peer.readyState === WebSocket.CONNECTING) peer.terminate();
  }
}
