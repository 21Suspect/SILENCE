import '../../helpers/register-ts-hooks.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { installLayout, takeLayout } = await import('../../../game/sim/world/layout-transfer.ts');

test('only a matching worker can consume the island, and only once', () => {
  const packet = { seed: 53 };
  installLayout(packet);
  assert.equal(takeLayout(52), undefined);
  assert.equal(takeLayout(53), undefined);
  installLayout(packet);
  assert.equal(takeLayout(53), packet);
  assert.equal(takeLayout(53), undefined);
  installLayout(undefined);
  assert.equal(takeLayout(0), undefined);
});
