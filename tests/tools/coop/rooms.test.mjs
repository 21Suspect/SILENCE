import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRooms } from '../../../tools/coop/rooms.mjs';

const guest = n => 'p' + String(n).padStart(16, '0');
function lobby() {
  const client = () => ({
    readyState: 1, inbox: [],
    close(code, reason) { this.readyState = 3; this.reason = reason; },
    send(text) { this.inbox.push(JSON.parse(text)); },
  });
  const create = () => createRooms({ remember(peer, info) { peer.info = structuredClone(info); } });
  let rooms = create();
  const send = (peer, data) => rooms.receive(peer, JSON.stringify(data));
  function connect(data) {
    const peer = client();
    send(peer, { seed: 7741, version: 1, ...data });
    return peer;
  }
  const host = connect({ type: 'create' }), code = host.info.code;
  const join = (n, resume) => connect({ type: 'join', id: guest(n), code, resume });
  function wake(...peers) {
    rooms = create();
    rooms.restore(peers.map(p => [p, structuredClone(p.info)]));
  }
  return { host, join, send, wake, leave: peer => rooms.leave(peer), count: () => rooms.roomCount };
}

test('hibernation restores coats, roster order, private resume keys and the host authority', () => {
  const { host, join, send, leave, wake, count } = lobby();
  const a = join(1), b = join(2);
  leave(a);
  const c = join(3);
  assert.deepEqual(host.inbox.at(-1).slots, [0,2,1]);
  assert.equal(host.inbox.at(-1).resume, undefined);
  const resume = b.inbox.at(-1).resume;
  assert.ok(resume && resume !== c.inbox.at(-1).resume);
  wake(c, b, host);
  assert.equal(count(), 1);
  assert.equal(join(2).reason, 'Hiker already connected');
  const next = join(2, resume);
  assert.notEqual(next.inbox.at(-1).resume, resume);
  leave(b);
  assert.equal(join(2, resume).reason, 'Hiker already connected');
  assert.deepEqual(host.inbox.at(-1).slots, [0,2,1]);
  send(next, { type: 'input', from: 'local', data: { x: 7 } });
  assert.deepEqual(host.inbox.at(-1), { type: 'input', from: guest(2), data: { x: 7 } });
  send(host, { type: 'world', data: { time: 99 } });
  assert.deepEqual(c.inbox.at(-1).data, { time: 99 });
  assert.deepEqual(next.inbox.at(-1).data, { time: 99 });
  leave(host);
  assert.equal(c.reason, 'Host left');
  assert.equal(next.reason, 'Host left');
  assert.equal(count(), 0);
  assert.equal(join(4).reason, 'Invite expired');
});

test('the relay limits bytes, rejects excess traffic and never saves game state in socket attachments', () => {
  const { host, join, send } = lobby(), a = join(1), b = join(2);
  send(a, { type: 'input', data: '🌴'.repeat(600) });
  assert.equal(a.reason, 'Invalid traffic');
  const attachment = structuredClone(host.info);
  send(host, { type: 'world', data: { secret: 'example' } });
  assert.deepEqual(host.info, attachment);
  assert.deepEqual(Object.keys(attachment).sort(), ['code','id','order','resume','seed','slot']);
  for (let i=0;i<100;i++) send(b,{ type:'input', data:{} });
  assert.equal(b.reason, 'Invalid traffic');
  send(host, { type: 'world', data: 'x'.repeat(32768) });
  assert.equal(host.reason, 'Invalid traffic');
});
