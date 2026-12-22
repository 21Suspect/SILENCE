import test from 'node:test';
import assert from 'node:assert/strict';
import '../../helpers/register-ts-hooks.mjs';

const { planSignposts, boardLabel } = await import('../../../game/sim/world/signposts');

const target = (place, x, z) => ({ place, label: place.toUpperCase(), x, z, reach: 3 });
const junction = { id: 'mark-0', x: 0, z: 0, post: { x: 1.5, z: 1.5 } };
const arm = (post, place) => post.arms.find(a => a.place === place);
const points = (a, dx, dz) => a.dx * dx + a.dz * dz > .95;

test('a fork names the next place each way, at its walking distance', () => {
  const lines = [[[-50, 0], [50, 0]], [[0, 0], [0, -60]]];
  const [post] = planSignposts(lines, [junction], [target('west', -50, 0), target('east', 50, 0), target('north', 0, -60)]);
  assert.equal(post.arms.length, 3);
  assert.ok(points(arm(post, 'west'), -1, 0) && arm(post, 'west').metres === 50);
  assert.ok(points(arm(post, 'east'), 1, 0) && arm(post, 'east').metres === 50);
  assert.ok(points(arm(post, 'north'), 0, -1) && arm(post, 'north').metres === 60);
  assert.deepEqual([post.x, post.z, post.id], [1.5, 1.5, 'mark-0']);
});

test('the arm points where the path leaves, not at where the place lies', () => {
  // Leaves eastward and doubles back to a place due west.
  const lines = [[[0, 0], [30, 0], [30, 25], [-60, 25]], [[0, 0], [0, -40]]];
  const [post] = planSignposts(lines, [junction], [target('far', -60, 25), target('north', 0, -40)]);
  assert.ok(points(arm(post, 'far'), 1, 0), JSON.stringify(arm(post, 'far')));
  assert.ok(Math.abs(arm(post, 'far').metres - 145) <= 10, `${arm(post, 'far').metres}`);
});

test('a way that leads to nothing gets no arm, and a junction with nothing to say gets no post', () => {
  const lines = [[[-50, 0], [50, 0]], [[0, 0], [0, -40]]];
  const [post] = planSignposts(lines, [junction], [target('west', -50, 0), target('east', 50, 0)]);
  assert.deepEqual(post.arms.map(a => a.place).sort(), ['east', 'west']);
  assert.deepEqual(planSignposts(lines, [junction], []), []);
});

test('two junctions a few paces apart share one post', () => {
  const lines = [[[-50, 0], [50, 0]], [[0, 0], [0, -40]], [[5, 0], [5, 40]]];
  const posts = planSignposts(lines, [junction, { id: 'mark-1', x: 5, z: 0, post: { x: 6, z: 1 } }], [target('west', -50, 0), target('south', 5, 40)]);
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].replaces, ['mark-0', 'mark-1']);
});

test('a board drops the article and speaks in capitals', () => {
  assert.equal(boardLabel('the water tower'), 'WATER TOWER');
});
