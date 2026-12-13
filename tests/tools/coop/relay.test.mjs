import { test } from 'node:test';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import WebSocket from 'ws';
import { attachRelay } from '../../../tools/coop/relay.mjs';

async function fixture(t) {
  const server = createServer(), relay = attachRelay(server, { origin: 'https://island.example' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const clients = [], url = 'ws://127.0.0.1:' + server.address().port + '/coop';
  t.after(() => { for (const c of clients) c.terminate(); relay.dispose(); server.close(); });
  const connect = async () => {
    const socket = new WebSocket(url, { origin: 'https://island.example' });
    clients.push(socket); await once(socket, 'open');
    return { send: msg => socket.send(JSON.stringify({ version: 1, seed: 7741, ...msg })),
      next: async () => JSON.parse((await once(socket, 'message'))[0]), close: () => socket.close(),
      closed: async () => (await once(socket, 'close'))[1].toString() };
  };
  return { connect, relay, url };
}

test('friends share one room, only the host receives input, and only the host publishes the world', { timeout: 5000 }, async t => {
  const { connect, relay } = await fixture(t);
  const a = await connect(); a.send({ type: 'create' });
  const { code } = await a.next();
  const b = await connect(), id = 'p1234567890abcdef';
  const roster = a.next();
  b.send({ type: 'join', id, code });
  assert.deepEqual((await b.next()).ids, ['local', id]);
  assert.equal((await roster).code, code);
  b.send({ type: 'input', from: 'local', data: { action: 'pick up' } });
  assert.deepEqual(await a.next(), { type: 'input', from: id, data: { action: 'pick up' } });
  a.send({ type: 'world', data: { hours: 10 } });
  assert.deepEqual((await b.next()).data, { hours: 10 });
  b.send({ type: 'world' }); assert.equal(await b.closed(), 'Wrong role');
  const c = await connect(); c.send({ type: 'join', id, code });
  assert.equal((await c.next()).code, code);
  a.close(); assert.equal(await c.closed(), 'Host left'); assert.equal(relay.roomCount, 0);
});

test('wrong island, invalid guest, fifth hiker, stale invite and cross-origin connections fail', { timeout: 5000 }, async t => {
  const { connect, url } = await fixture(t);
  const host = await connect(); host.send({ type: 'create' });
  const { code } = await host.next();
  for (const [extra, expected] of [[{ code: 'expired' }, 'Invite expired'], [{ seed: 1 }, 'Wrong island'], [{ id: 'local' }, 'Invalid hiker']]) {
    const bad = await connect(); bad.send({ type: 'join', code, ...extra });
    assert.equal(await bad.closed(), expected);
  }
  for (let i = 1; i <= 4; i++) {
    const guest = await connect(); guest.send({ type: 'join', code, id: 'p' + String(i).padStart(16, '0') });
    if (i === 4) assert.equal(await guest.closed(), 'Room full');
    else assert.equal((await guest.next()).ids.length, i + 1);
  }
  const rejected = new WebSocket(url, { origin: 'https://other.example' });
  assert.match((await once(rejected, 'error'))[0].message, /403/);
});

test('a guest can replace a half-open connection with no roster gap and keeps their coat', { timeout:5000 }, async t => {
  const {connect}=await fixture(t);
  const host=await connect();host.send({type:'create'});
  const {code}=await host.next(), id='p1234567890abcdef';
  const hiker=await connect(), first=host.next();
  hiker.send({type:'join',id,code});
  const welcome=await hiker.next();
  assert.match(welcome.resume,/^[A-Za-z0-9_-]{24}$/);
  assert.equal((await first).resume,undefined);
  const other=await connect();
  other.send({type:'join',code,id});
  assert.equal(await other.closed(),'Hiker already connected');
  const restored=await connect(), roster=host.next(), old=hiker.closed();
  restored.send({type:'join',code,id,resume:welcome.resume});
  const next=await restored.next();
  assert.notEqual(next.resume,welcome.resume);
  assert.deepEqual(next.slots,welcome.slots);
  assert.deepEqual((await roster).ids,['local',id]);
  await old;
  const request=host.next();
  restored.send({type:'input',data:{pose:{x:1}}});
  assert.deepEqual(await request,{type:'input',from:id,data:{pose:{x:1}}});
});
