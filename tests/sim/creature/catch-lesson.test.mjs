import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { catchLesson } from '../../../game/sim/creature/catch-lesson.ts';
const { world } = await import('../../helpers/creature-world.mjs');

const contact = { reach: 1, move: false };
function approach(breathHeld) {
  const w = world();
  w.player = { x: 2, z: 0, hiker: 'guest', breathHeld };
  return w;
}

test('the last sound it pursued and the cue that identified this hiker are different facts', () => {
  const w = approach(false);
  w.brain.hear({ source:'footstep', loudness:.45, x:2, z:0, hiker:'guest' });
  assert.equal(w.step(contact).behaviour, 'strike');
  assert.equal(w.brain.lastSound, 'breath');
  assert.equal(catchLesson(w.brain.cause), 'It followed your footsteps.');
  w.brain.struck();
  assert.equal(w.brain.cause, undefined);
});

test('the warning owns the cause even if a friend or a machine calls out during the attempt', () => {
  const w = approach(true);
  w.brain.hear({ source:'door', loudness:.22, x:2, z:0, hiker:'guest' });
  const slow = { ...contact, warningSeconds:.8 };
  w.step(slow);
  w.brain.hear({ source:'rescue-bell', loudness:20, x:2, z:0, hiker:'local' });
  w.brain.source('pump', { x:2, z:0, loudness:1.5 });
  w.run(.9, slow);
  assert.equal(w.brain.behaviour, 'strike');
  assert.equal(catchLesson(w.brain.cause), 'It heard the door.');
});

test('a running generator, decoy or another player never identifies a silent hiker', () => {
  const w = approach(true);
  w.brain.hear({ source:'generator', sustained:true, loudness:1.5, x:2, z:0, hiker:'guest' });
  w.brain.hear({ source:'stone', loudness:.7, x:2, z:0, hiker:'guest' });
  w.brain.hear({ source:'outboard', loudness:20, x:2, z:0, hiker:'local' });
  assert.notEqual(w.step(contact).behaviour, 'strike');
  assert.equal(w.brain.cause, undefined);
  w.player.breathHeld = false;
  assert.equal(w.step(contact).behaviour, 'strike');
  assert.equal(catchLesson(w.brain.cause), 'It heard you breathe.');
});

test('a confirmed action at contact can name the machine, unknown events use neutral advice', () => {
  const w = approach(true);
  w.brain.hear({ source:'pump-start', loudness:20, x:2, z:0, hiker:'guest' });
  assert.equal(w.step(contact).behaviour, 'strike');
  assert.equal(catchLesson(w.brain.cause), 'It heard the pump.');
  assert.equal(catchLesson('gasp'), 'It heard you gasp.');
  assert.equal(catchLesson('water'), 'It heard you splash.');
  assert.equal(catchLesson('not-a-cue'), catchLesson());
  assert.equal(catchLesson('generator'), catchLesson());
});
