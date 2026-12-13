import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { GROUND_ALL, GROUND_ROAD, GROUND_BANK, GROUND_MOUNTAIN } = await import('../../../game/sim/world/ground-features.ts');
const { FULL_GROUND, GROUND_FAR, groundProgram, groundSpecializations, specializeGround } = await import('../../../game/render/world/ground-programs.ts');

test('every tile uses a warmed shader containing all its features in both modes', () => {
  for (const compact of [false, true]) {
    const warmed = groundSpecializations(compact);
    assert.ok(!warmed.has(FULL_GROUND));
    for (let features = 0; features <= GROUND_ALL; features++) for (const far of [false, true]) {
      const key = groundProgram(features | (far ? GROUND_FAR : 0), compact);
      assert.ok(key === FULL_GROUND || warmed.has(key));
      assert.equal(key & features, features);
      if (far) assert.ok(key & GROUND_FAR);
      if (!compact && features !== GROUND_ALL) assert.equal(key, features | (far ? GROUND_FAR : 0));
    }
  }
});

test('compact mode keeps the forest program and reuses the bridge program elsewhere', () => {
  assert.equal(groundSpecializations(false).size, 14);
  assert.deepEqual([...groundSpecializations(true)], [0]);
  assert.equal(groundProgram(0, true), 0);
  for (let mask = 1; mask <= FULL_GROUND; mask++) assert.equal(groundProgram(mask, true), FULL_GROUND);
});

test('all shared materials use identical code with their own exact masks', () => {
  const shader = `bool roadHere=roadFrame(p,roadA,roadS,roadT);
    float bank=bedWeight(vGroundPosition);
    mz=mountainZone(vGroundPosition)*mix(0.,1.,mtnFar);
    float distantBlend=smoothstep(max(uNearCoverage*.65,uNearCoverage-18.),uNearCoverage,detailDistance);`;
  const full = specializeGround(shader, FULL_GROUND, true);
  assert.match(full.text, /if\(uGroundFeatures\.x>\.5\)roadHere=roadFrame/);
  assert.match(full.text, /if\(uGroundFeatures\.y>\.5\)bank=bedWeight/);
  assert.match(full.text, /if\(uGroundFeatures\.z>\.5\)\{mz=mountainZone/);
  assert.match(full.text, /if\(uGroundFeatures\.w>\.5\)distantBlend=smoothstep/);
  for (let mask = 1; mask <= FULL_GROUND; mask++) {
    const compiled = specializeGround(shader, mask, true);
    assert.equal(compiled.text, full.text);
    assert.deepEqual([...compiled.features], [GROUND_ROAD, GROUND_BANK, GROUND_MOUNTAIN, GROUND_FAR].map(bit => Number(!!(mask & bit))));
  }
  assert.doesNotMatch(specializeGround(shader, 0, true).text, /uGroundFeatures|roadFrame|bedWeight|mountainZone|smoothstep/);
  assert.equal(specializeGround(shader, FULL_GROUND, false).text, shader);
  const changed = shader.replace('roadFrame', 'roadFrame2');
  assert.equal(specializeGround(changed, GROUND_BANK, true).text, changed);
});
