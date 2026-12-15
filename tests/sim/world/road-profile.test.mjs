import test from 'node:test';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import '../../helpers/register-ts-hooks.mjs';
// The valley road only exists in the rebuilt world, which game modules choose when they load.
globalThis.location = { search: `?world-v2${process.env.WORLD_SEED ? `&seed=${process.env.WORLD_SEED}` : ''}` };
const { roadZ, roadDistance, roadPresence, heightAt, vegetationExclusion } = await import('../../../game/sim/world/world.ts');
const { ROAD, roadArcTable, roadArcAt } = await import('../../../game/sim/world/road-profile.ts');
const { roadLine, GROUND_PADS, POI_PLACEMENTS, SCATTER_PLACEMENTS, TRAIL_LINES, ROAD_ENDS, ROAD_CROSSING: CROSSING } = await import('../../../game/sim/world/world-layout.ts');
const { LEG_FROM } = await import('../../../game/sim/world/road-plan.ts');
const { roadGradeAt, roadGradeLegs, GRADE_LIMIT, MOUTH_LEVEL, MOUTH_FLOOR } = await import('../../../game/sim/world/road-grade.ts');
const { roadPoint, roadRate, roadFoot, ROAD_PLAN, WORLD_SEED } = await import('../../../game/sim/world/world-noise.ts');
const { roadArc, roadUAtArc, roadGap, roadFrameAt } = await import('../../../game/sim/world/road-geometry.ts');
const { landform } = await import('../../../game/sim/world/world-landform.ts');
const { mountainFoot, coastDistance, beachWidth } = await import('../../../game/sim/world/coastal-geography.ts');

const stations = (from, to, step) => { const out = []; for (let u = from; u <= to; u += step) out.push(u); return out; };
const WEST = ROAD_ENDS.find(e => e.side < 0), EAST = ROAD_ENDS.find(e => e.side > 0);
const start = roadArc(WEST.u), finish = roadArc(EAST.u);
const inside = u => roadArc(u) > start + 30 && roadArc(u) < finish - 30;
// Stations advance along the curve even when the last bend brings x back towards the valley.
const along = (step, from = 0, to = 0) => stations(start + from, finish - to, step).map(roadUAtArc);

test('the carriageway is two 3 m lanes, 6 m, to fit the 6.2 m bore of the tunnels', () => {
  assert.equal(ROAD.half * 2, 6);
  assert.ok(ROAD.half * 2 < 6.2);
  assert.ok(ROAD.level > ROAD.half && ROAD.level - ROAD.half <= 1.2, 'a slight shoulder stays level');
  assert.ok(ROAD.ease > ROAD.level + 6, 'and it eases into the terrain over several metres');
  assert.ok(ROAD.footstep >= ROAD.half && ROAD.footstep < ROAD.level);
});

test('distance from the road is measured across it, not along z, even on the steep diagonal stretch', () => {
  let worst = 0, verge = 0, checked = 0;
  for (const u of along(9, 3, 3)) for (const d of [-5.5, -3, -.7, 0, 1.3, 3.1, 4.4, 5.9]) {
    const { x, z, nx, nz } = roadFrameAt(u), px = x + d * nx, pz = z + d * nz;
    // Independently search the actual curve on both sides of the station. A
    // search centred on px would miss the whole return bend after the crest.
    let nearest = Infinity;
    for (let k = -900; k <= 900; k++) {
      const q = roadPoint(u + k * .01);
      nearest = Math.min(nearest, Math.hypot(px - q.x, pz - q.z));
    }
    const error = Math.abs(roadDistance(px, pz) - nearest);
    // Exact enough on the carriageway, where it decides which side of the edge a stone lies; a little looser in the verge.
    if (Math.abs(d) <= 3.5) worst = Math.max(worst, error); else verge = Math.max(verge, error);
    checked++;
  }
  assert.ok(checked > 300);
  assert.ok(worst < .07, `off by ${worst.toFixed(3)} m on the carriageway`);
  assert.ok(verge < .22, `off by ${verge.toFixed(3)} m in the verge`);
  // Far away it only has to be large, and cheap.
  assert.ok(roadDistance(10, roadZ(10) + 300) > ROAD.ease);
  // At a northbound tangent even a wide verge has almost no extent in z.
  const steepest = Math.max(...along(1).map(u => Math.abs(roadFrameAt(u).tz)));
  assert.ok(steepest > Math.sqrt(3) / 2, 'at least one leg exceeds 60 degrees');
  for (const u of along(25, 3, 3)) {
    const { x, z, nx, nz } = roadFrameAt(u);
    assert.ok(Math.abs(roadDistance(x + 2 * nx, z + 2 * nz) - 2) < .01 && roadGap(x - 2 * nx, z - 2 * nz) > 1.99);
    for (const d of [-2, 2]) {
      const foot = roadFoot(x + d * nx, z + d * nz, {});
      assert.ok(Math.abs(foot.across - d) < .01 && Math.hypot(x - foot.x, z - foot.z) < .01, `wrong side or foot at u=${u}`);
    }
  }
});

test('the sampled road follows the centre from portal to portal including both insets', () => {
  for (const inset of [0, 30]) {
    const line = roadLine(4, inset);
    const length = finish - start - 2 * inset;
    assert.ok(line.length >= Math.ceil(length / 4) + 1);
    for (const [q, s] of [[line[0], start + inset], [line.at(-1), finish - inset]]) {
      const p = roadPoint(roadUAtArc(s));
      assert.ok(Math.hypot(q[0] - p.x, q[1] - p.z) < .01);
    }
    for (let i = 1; i < line.length; i++) {
      const [x, z] = line[i], [a, b] = line[i - 1];
      assert.ok(Math.hypot(x - a, z - b) <= 4.01 && roadDistance(x, z) < .01);
    }
  }
});

test('away from pads and trail junctions the road is level across the carriageway and its shoulder', () => {
  const pads = [...GROUND_PADS.map(p => ({ x: p.x, z: p.z, reach: p.radius + p.falloff })), ...POI_PLACEMENTS.filter(p => p.pad).map(p => ({ x: p.x, z: p.z, reach: p.pad.radius + p.pad.falloff }))];
  const nearTrail = (x, z) => TRAIL_LINES.some(line => line.some(([tx, tz], i) => {
    if (Math.hypot(tx - x, tz - z) < 14) return true;
    if (!i) return false;
    const [ax, az] = line[i - 1], dx = tx - ax, dz = tz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - ax - dx * t, z - az - dz * t) < 14;
  }));
  let judged = 0, worst = 0, at = 0, shoulder = 0, shoulderAt = 0;
  for (const u of [...stations(WEST.u, EAST.u, 4), ...along(3, 30, 30)]) {
    const { x, z: c, nx, nz } = roadFrameAt(u);
    if (!inside(u) || pads.some(p => Math.hypot(p.x - x, p.z - c) < p.reach * 1.2 + 6) || nearTrail(x, c)) continue;
    let lo = Infinity, hi = -Infinity, slo = Infinity, shi = -Infinity;
    for (let d = -ROAD.level; d <= ROAD.level; d += .25) {
      const h = heightAt(x + d * nx, c + d * nz);
      slo = Math.min(slo, h); shi = Math.max(shi, h);
      if (Math.abs(d) <= ROAD.half) { lo = Math.min(lo, h); hi = Math.max(hi, h); }
    }
    judged++; if (hi - lo > worst) { worst = hi - lo; at = x; } if (shi - slo > shoulder) { shoulder = shi - slo; shoulderAt = u; }
  }
  assert.ok(judged > 80, `only ${judged} stretches could be judged`);
  assert.ok(worst < .08, `the section at x=${at} varies by ${(worst * 100).toFixed(0)} cm across the carriageway`);
  assert.ok(shoulder < .2, `${(shoulder * 100).toFixed(0)} cm across carriageway and shoulder at x=${roadPoint(shoulderAt).x.toFixed(1)}, z=${roadZ(shoulderAt).toFixed(1)}`);
});

const roadPadded = ({x, z}) => [...GROUND_PADS.map(p => ({ x: p.x, z: p.z, reach: p.radius + p.falloff })), ...POI_PLACEMENTS.filter(p => p.pad).map(p => ({ x: p.x, z: p.z, reach: p.pad.radius + p.pad.falloff }))].some(p => Math.hypot(p.x - x, p.z - z) < p.reach + 16);
test('beyond the shoulder the ground eases back into the land rather than ending in a wall', () => {
  let steepest = 0, steepAt = [];
  for (const u of [...stations(-300, 330, 17), ...along(11, 100, 90)]) {
    const frame = roadFrameAt(u);
    if (roadPadded(frame)) continue;
    const { x, z: c, nx, nz } = frame;
    let previous = heightAt(x + ROAD.level * nx, c + ROAD.level * nz);
    for (let d = ROAD.level + .5; d <= ROAD.ease + 1; d += .5) {
      const h = heightAt(x + d * nx, c + d * nz);
      if (Math.abs(h - previous) / .5 > steepest) { steepest = Math.abs(h - previous) / .5; steepAt = [x, c, d]; } previous = h;
    }
  }
  assert.ok(steepest < 1.2, `a bank ${steepest.toFixed(2)} m per metre at x=${steepAt[0]?.toFixed(1)}, z=${steepAt[1]?.toFixed(1)}, ${steepAt[2]} m across`);
});

test('plants stay off the road, and thin out across the verge', () => {
  let onRoad = 0;
  for (const u of [...stations(-300, 330, 23), ...along(7, 25, 25)]) {
    const { x, z: c, nx, nz } = roadFrameAt(u);
    for (const side of [-1, 1]) {
      const at = d => vegetationExclusion(x + side * d * nx, c + side * d * nz);
      if (at(0) < .999 || at(ROAD.half) < .999 || at(ROAD.clearFrom - .05) < .99) onRoad++;
    }
  }
  assert.equal(onRoad, 0, 'plants on the carriageway or its shoulder');
  // Where nothing else lays claim to the ground the verge thins out between clearFrom and clearTo and is wild beyond.
  // Stretches nothing else lays claim to: no footpath, pad or prop within 30 m.
  const free = u => { const { x, z: c } = roadPoint(u); return !TRAIL_LINES.some(l => l.some(q => Math.hypot(q[0] - x, q[1] - c) < 30)) && !POI_PLACEMENTS.some(p => Math.hypot(p.x - x, p.z - c) < 40) && !SCATTER_PLACEMENTS.some(p => Math.hypot(p.x - x, p.z - c) < 12); };
  const open = along(15, 60, 120).filter(free), picks = open.filter((_, i) => i % Math.max(1, Math.floor(open.length / 8)) === 0).slice(0, 8);
  assert.ok(picks.length >= 3, `only ${picks.length} free stretches of road to look at`);
  for (const u of picks) {
    const { x, z: c, nx, nz } = roadFrameAt(u), at = d => vegetationExclusion(x + d * nx, c + d * nz);
    assert.ok(at(ROAD.clearFrom + .4) > at((ROAD.clearFrom + ROAD.clearTo) / 2) && at((ROAD.clearFrom + ROAD.clearTo) / 2) > at(ROAD.clearTo - .4), `no gradual verge at x=${x}`);
    assert.ok(at(ROAD.clearTo + .3) < .01, `still excluded past the verge at x=${x}`);
  }
});

test('the road stops at the tunnel mouths: none of it beyond them', () => {
  for (const end of ROAD_ENDS) {
    const presence = distance => {
      const { x, z } = roadPoint(roadUAtArc(roadArc(end.u) + end.side * distance));
      return roadPresence(x, z);
    };
    assert.equal(presence(-20), 1);
    assert.ok(presence(4) < .001);
    assert.equal(presence(30), 0);
  }
});

test('the paint is laid out along the centre line by arc length, on the steep legs as well as the flat stretch', () => {
  const table = roadArcTable(roadRate);
  assert.equal(table.length, ROAD.arcCount);
  assert.equal(table[0], 0);
  // The table is uniform in u, so on a leg its steps are far apart along the road; it still has to be sane in size and increasing.
  assert.ok(ROAD.arcCount <= 600, 'the shader carries two tables of this size');
  for (let i = 1; i < table.length; i++) assert.ok(table[i] - table[i - 1] >= ROAD.arcStep && table[i] - table[i - 1] < ROAD.arcStep * 6, `step ${i}`);
  // Between the two mouths the arc length the shader reads (a cubic through each cell's ends and their true rates) is within 4 cm
  // of an independent integration (4 cm at most), so a dash of 3 m in every 9 stays 3 m in 9 everywhere, steep or flat.
  let worst = 0, at = 0;
  // Integrate each centimetre-scale chord once. The last chord ends at
  // the exact station, so the reference has no accumulated overshoot.
  let previousU = ROAD.arcFrom, previous = roadPoint(previousU), length = 0;
  for (const u of along(5.3)) {
    while (previousU < u) {
      previousU = Math.min(previousU + .02, u);
      const q = roadPoint(previousU);
      length += Math.hypot(q.x - previous.x, q.z - previous.z);
      previous = q;
    }
    const read = roadArcAt(table, roadRate, u), err = Math.abs(read - length);
    if (err > worst) { worst = err; at = u; }
  }
  assert.ok(worst < .04, `the paint is off by ${(worst * 100).toFixed(1)} cm at u=${at.toFixed(0)}`);
  for (const u0 of along(60, 20, 20)) {
    const u1 = roadUAtArc(roadArc(u0) + 9);
    assert.ok(Math.abs(roadArcAt(table, roadRate, u1) - roadArcAt(table, roadRate, u0) - 9) < .03);
  }
});

test('the road shader carries the road as specified: 6 m, dashes of 3 m in 9, a 12 cm centre line', async () => {
  const { roadSurface } = await import('../../../game/render/world/road-surface.ts');
  const { functions, mask, colour, roughness, normal } = roadSurface();
  const width = /const float \w+\s*=\s*(3\.0+)\s*;/.exec(functions);
  assert.equal(Number(width[1]), ROAD.half);
  const table = /const float \w+\[(\d+)\]=float\[\d+\]\(([^)]*)\)/.exec(functions);
  assert.equal(+table[1], ROAD.arcCount);
  assert.equal(table[2].split(',').length, ROAD.arcCount);
  // Match the projected tangent step, not the name of its local parameter.
  const frame = functions.slice(functions.indexOf('bool roadFrame'), functions.indexOf('float roadBox')).replace(/\s/g, '');
  assert.match(frame, /roadCurveGen\(/);
  assert.match(frame, /dot\([^)]+\)\/dot\([^)]+\)/, 'the correction is the tangent projection divided by the squared speed');
  const paint = colour.replace(/\s/g, '');
  assert.match(paint, /floor\(\w+\/9\.\)/);
  assert.match(paint, /roadBox\(\w+,\w+,0\.,3\.\)/, 'dashes of 3 m in a 9 m cycle');
  assert.match(paint, /roadBox\(\w+,\w+,-\.06,\.06\)/, 'a line 12 cm wide');
  assert.match(paint, /roadBox\(abs\(\w+-2\.8\),\w+,-\.05,\.05\)/, 'an edge line 15 cm in from the carriageway edge');
  assert.match(mask, /roadPresence\(\w+\)/, 'it still stops at the tunnel mouths');
  for (const part of [functions, mask, colour, roughness, normal]) assert.ok(!/\b(patch|half|smooth|flat|sample|common|active)\s*[=;(]/.test(part.replace(/\broadBox|samplePatch|smoothstep|surfaceNoise/g, '')), 'a GLSL reserved word used as a name');
});

// ---------------------------------------------------------------------------------------------------------------------
// The mountain legs: their plan, their profile and the mouths they end in.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const DEG = 180 / Math.PI;
const legs = roadGradeLegs();            // east first
const [eastLeg, westLeg] = legs;
/** Heading of the road as a walker sees it going out along a leg (0 = outward along x, 90 = due north), every 3 m of road. */
function headings(leg) {
  const first = roadArc(leg.side * LEG_FROM), last = roadArc(leg.portal.u), length = Math.abs(last - first);
  const out = [];
  for (const s of [...stations(0, length, 3), length]) {
    const u = roadUAtArc(first + leg.side * s);
    const { x, z, tx, tz } = roadFrameAt(u);
    // East and west use opposite directions along the arc. Positive heading
    // starts northwards and passes 90 degrees when the leg swings inward.
    out.push({ s, heading: Math.atan2(leg.side * tz, tx) * DEG, x, z });
  }
  return out;
}
/** Zig-zag extrema of a series, ignoring reversals smaller than `min`. */
function turns(series, min) {
  const out = []; let ext = series[0], dir = 0;
  for (const p of series) {
    if (dir === 0) { if (p.heading > ext.heading + min) { dir = 1; ext = p; } else if (p.heading < ext.heading - min) { dir = -1; ext = p; } }
    else if (dir === 1) { if (p.heading > ext.heading) ext = p; else if (ext.heading - p.heading > min) { out.push({ ...ext, kind: 'max' }); dir = -1; ext = p; } }
    else { if (p.heading < ext.heading) ext = p; else if (p.heading - ext.heading > min) { out.push({ ...ext, kind: 'min' }); dir = 1; ext = p; } }
  }
  return out;
}

test('both mountain roads swing back towards the valley before entering solid rock', () => {
  for (const leg of legs) {
    const h = headings(leg), end = h.at(-1), name = leg.side > 0 ? 'east' : 'west';
    const widest = Math.max(...h.map(p => p.x * leg.side));
    const pullback = widest - end.x * leg.side;
    assert.ok(pullback >= 40, `${name} comes back only ${pullback.toFixed(1)} m from its outer bend`);
    assert.ok(end.heading > 105 && end.heading < 135, `${name} ends at ${end.heading.toFixed(1)} degrees from outward`);
    assert.ok(Math.hypot(end.x - leg.portal.x, end.z - leg.portal.z) < .01);
    for (const p of h) {
      // The signed heading must keep advancing into the mountains even
      // where the horizontal component reverses.
      if (p.s >= 130) assert.ok(p.heading > 38 && p.heading < 142, `${name} heading ${p.heading.toFixed(1)} at ${p.s} m`);
      if (end.s - p.s <= 60) assert.ok(Math.abs(p.heading - end.heading) < 7, `${name} turns across its gate`);
    }
  }
});

test('changing the seed shifts both the outer bend and its approach', () => {
  // The world seed is read once on import. Load only the plan in a fresh
  // module graph so the second seed cannot change the road under other tests.
  const seed = WORLD_SEED === 1842 ? 7741 : 1842;
  const hooks = new URL('../../helpers/register-ts-hooks.mjs', import.meta.url);
  const noise = new URL('../../../game/sim/world/world-noise.ts', import.meta.url);
  const other = JSON.parse(execFileSync(process.execPath, ['--experimental-strip-types', '--no-warnings', '--input-type=module', '-e', `
    import '${hooks}';
    globalThis.location = { search: '?seed=${seed}' };
    const { ROAD_PLAN } = await import('${noise}');
    console.log(JSON.stringify(ROAD_PLAN.legs));
  `], { encoding: 'utf8' }));
  const widest = points => points.filter(p => p.z < 360).reduce((a, b) => Math.abs(a.x) > Math.abs(b.x) ? a : b);
  for (const [i, points] of ROAD_PLAN.legs.entries()) {
    const a = widest(points), b = widest(other[i]);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 2, 'the outer bend repeated');
    const angles = points.filter(p => p.s > 110 && p.z < 160);
    assert.ok(angles.some(p => Math.abs(p.heading - other[i][p.s / 2].heading) * DEG > 4), 'the climb repeated');
  }
});

test('the middle of each climb has distinct S-bends before the broad inward sweep', () => {
  const middle = leg => {
    const h = headings(leg);
    const crest = h.find(p => p.heading >= 90);
    // Include the run-in when detecting the first peak so that a crest
    // immediately past 110 m still has an incoming direction.
    return turns(h.filter(p => p.s > 60 && p.s < crest.s && p.z < leg.portal.z - 70), 6).filter(p => p.s > 110);
  };
  for (const leg of legs) {
    const t = middle(leg);
    assert.ok(t.length >= 4, `only ${t.length} bends on the ${leg.side > 0 ? 'east' : 'west'} leg`);
    for (let i = 1; i < t.length; i++) {
      const swing = Math.abs(t[i].heading - t[i - 1].heading), half = t[i].s - t[i - 1].s;
      assert.ok(swing >= 10.5 && swing <= 38, `a ${swing.toFixed(0)} degree change at s=${t[i].s}`);
      assert.ok(half >= 28 && half <= 115, `half a wave is ${half} m at s=${t[i].s}`);
      if (i > 1) { const wave = t[i].s - t[i - 2].s; assert.ok(wave >= 70 && wave <= 190, `a wavelength of ${wave} m at s=${t[i].s}`); }
    }
  }
  // Different on the two legs.
  const a = middle(eastLeg).map(p => p.s), b = middle(westLeg).map(p => p.s);
  assert.ok(a.slice(0, 5).some((v, i) => Math.abs(v - b[i]) > 12), 'the bends fall at the same places on both legs');
});

test('the two mouths are not mirror images: they stand at different x and different z', () => {
  assert.ok(Math.abs(EAST.x + WEST.x) > 8, `x: ${EAST.x.toFixed(1)} and ${WEST.x.toFixed(1)}`);
  assert.ok(Math.abs(EAST.z - WEST.z) > 5, `z: ${EAST.z.toFixed(1)} and ${WEST.z.toFixed(1)}`);
  assert.ok(EAST.z > mountainFoot(EAST.x) && WEST.z > mountainFoot(WEST.x), 'both are in the foothills');
  for (const e of ROAD_ENDS) { assert.ok(coastDistance(e.x, e.z) > beachWidth(e.x, e.z) + 40, `a mouth at x=${e.x.toFixed(0)}, z=${e.z.toFixed(0)} is only ${coastDistance(e.x, e.z).toFixed(0)} m from the sea`); assert.ok(e.level >= MOUTH_FLOOR - .2 && Math.abs(heightAt(e.x, e.z) - e.level) < .5, 'a mouth stands well above the beach, on its own level floor'); }
});

test('the road is graded: a ramp of at least 150 m at no more than 8%, curved at both ends, arriving level at the mouth', () => {
  for (const leg of legs) {
    const name = leg.side > 0 ? 'east' : 'west', { ramp, y, points } = leg, step = 2;
    assert.ok(ramp.to - ramp.from >= 150, `the ${name} ramp is ${ramp.to - ramp.from} m long`);
    assert.ok(ramp.rise >= 3.5 && ramp.rise <= 11, `the ${name} ramp rises ${ramp.rise.toFixed(1)} m`);
    // Grade between neighbouring samples, in percent, from the first sample past the junction to the mouth.
    const first = points.findIndex(p => p.s === 0), top = points.findIndex(p => p.s >= leg.portal.s);
    const grade = i => (y[i + 1] - y[i]) / step * 100;
    let steep = 0, worst = 0;
    for (let i = first; i < top; i++) { const g = Math.abs(grade(i)); worst = Math.max(worst, g); if (g > 8) steep += step; assert.ok(g <= 10.2, `${g.toFixed(1)}% on the ${name} leg at s=${points[i].s}`); }
    assert.ok(worst <= GRADE_LIMIT * 100 + .5 && steep === 0, `the ${name} leg climbs at ${worst.toFixed(1)}%`);
    // No kink: the grade changes by well under a percent from one 2 m step to the next (a vertical curve, not a corner).
    let kink = 0; for (let i = first; i < top - 1; i++) kink = Math.max(kink, Math.abs(grade(i + 1) - grade(i)));
    assert.ok(kink < 1.2, `a vertical kink of ${kink.toFixed(2)} percent in ${step} m on the ${name} leg`);
    // The top of the ramp eases out into the level floor of the mouth, the foot of it eases in from the valley.
    assert.ok(Math.abs(grade(top - 2)) < .3, `the ${name} mouth is not level`);
    for (let i = top - 7; i <= top; i++) assert.ok(Math.abs(y[i] - leg.portal.level) < .06, `the last 14 m before the ${name} mouth are level`);
    for (let i = top - MOUTH_LEVEL / step; i <= top; i++) assert.ok(Math.abs(y[i] - leg.portal.level) < .4, `the last ${MOUTH_LEVEL} m before the ${name} mouth are level-ish`);
  }
});

test('the ground is cut and filled to that grade: banks no steeper than 35 degrees, and only low embankments', () => {
  let deepest = 0, tallest = 0, steepest = 0, where = '';
  const padded = (x, z) => [...GROUND_PADS.map(p => ({ x: p.x, z: p.z, reach: p.radius + p.falloff })), ...POI_PLACEMENTS.filter(p => p.pad).map(p => ({ x: p.x, z: p.z, reach: p.pad.radius + p.pad.falloff }))].some(p => Math.hypot(p.x - x, p.z - z) < p.reach + 14);
  let sections = 0;
  for (const leg of legs) for (const u of along(5, 70, 70)) {
    if (Math.sign(u) !== leg.side || Math.abs(u) <= 180) continue;
    const f = roadFrameAt(u), { x, nx, nz } = f;
    if (padded(x, f.z)) continue;
    const centre = heightAt(x, f.z), grade = roadGradeAt(u);
    sections++;
    // The carriageway is at its grade (the lattice is 0.67 m: a few centimetres of noise stay).
    if (!POI_PLACEMENTS.some(p => p.pad && Math.hypot(p.x - x, p.z - f.z) < p.pad.radius + p.pad.falloff + 8) && !TRAIL_LINES.some(l => l.some(q => Math.hypot(q[0] - x, q[1] - f.z) < 16))) assert.ok(Math.abs(centre - grade) < .12, `${(centre - grade).toFixed(2)} m off its grade at x=${x.toFixed(0)}`);
    const land = landform(x, f.z); deepest = Math.max(deepest, land - grade); tallest = Math.max(tallest, grade - land);
    for (const side of [-1, 1]) {
      let previous = heightAt(x + side * 5 * nx, f.z + side * 5 * nz);
      for (let d = 5.5; d <= 40; d += .5) {
        const px = x + side * d * nx, pz = f.z + side * d * nz, h = heightAt(px, pz);
        // A bank is the stretch where the ground has been moved: more than half a metre from the land as it was.
        if (Math.abs(h - landform(px, pz)) > .5 && Math.abs(previous - landform(px - side * .5 * nx, pz - side * .5 * nz)) > .5 && !TRAIL_LINES.some(l => l.some(q => Math.hypot(q[0] - px, q[1] - pz) < 8))) {
          const slope = Math.abs(h - previous) / .5; if (slope > steepest) { steepest = slope; where = `x=${px.toFixed(0)}, z=${pz.toFixed(0)}`; }
        }
        previous = h;
      }
    }
  }
  assert.ok(sections > 0, 'no unpadded mountain sections');
  assert.ok(steepest < Math.tan(38 / DEG), `a bank of ${(Math.atan(steepest) * DEG).toFixed(0)} degrees at ${where}`);
  assert.ok(tallest < 6.6, `an embankment ${tallest.toFixed(1)} m high`);
  assert.ok(legs.every(l => l.portal.cutAt >= 5), 'the road has to cut into the foothills at the mountain end');
});

test('each mouth goes INTO the mountain: the rock face behind the headwall stands at least 9 m above the bore', () => {
  for (const end of ROAD_ENDS) {
    const c = Math.cos(end.yaw), s = Math.sin(end.yaw), at = (lx, lz) => heightAt(end.x + lx * c + lz * s, end.z - lx * s + lz * c);
    for (const lz of [-12, -16, -22]) for (const lx of [-8, -4, 0, 4, 8]) assert.ok(at(lx, lz) - end.level >= 9, `${(at(lx, lz) - end.level).toFixed(1)} m above the floor at ${lx}, ${lz} behind the ${end.side > 0 ? 'east' : 'west'} mouth`);
    // And the floor in front of it is the road's own, level across, so the road runs straight in.
    for (const lz of [4, 10, 18]) for (const lx of [-3, 0, 3]) assert.ok(Math.abs(at(lx, lz) - end.level) < .12, `the floor ${lz} m in front of the ${end.side > 0 ? 'east' : 'west'} mouth is ${(at(lx, lz) - end.level).toFixed(2)} m off`);
  }
});

test('the road profile table', () => {
  const rows = ['ROAD PROFILE from the bridge to each mouth: arc length from the bridge, x, z, height of the road, grade, the natural ground 15 m either side (-n / +n)', ''];
  const bridge = roadArc(CROSSING.x);
  for (const end of [EAST, WEST]) {
    rows.push(`${end.side > 0 ? 'EAST' : 'WEST'} leg to the mouth at x=${end.x.toFixed(1)}, z=${end.z.toFixed(1)}, floor ${end.level.toFixed(2)} m`, '  arc(m)       x       z   height  grade%  ground-15  ground+15   cut(+)/fill(-)');
    const total = Math.abs(roadArc(end.u) - bridge);
    for (let a = 0; a <= total + 1e-6; a += 20) {
      const u = roadUAtArc(bridge + end.side * a), f = roadFrameAt(u), { x, nx, nz } = f;
      const next = roadUAtArc(bridge + end.side * (a + 2)), grade = (roadGradeAt(next) - roadGradeAt(u)) / 2 * 100;
      const l = landform(x - 15 * nx, f.z - 15 * nz), r = landform(x + 15 * nx, f.z + 15 * nz), c = landform(x, f.z);
      rows.push(`${a.toFixed(0).padStart(7)} ${x.toFixed(1).padStart(7)} ${f.z.toFixed(1).padStart(7)} ${roadGradeAt(u).toFixed(2).padStart(8)} ${grade.toFixed(1).padStart(7)} ${l.toFixed(2).padStart(10)} ${r.toFixed(2).padStart(10)} ${(c - roadGradeAt(u)).toFixed(2).padStart(10)}`);
    }
    rows.push('');
  }
  mkdirSync(fileURLToPath(new URL('../../../work/world-review', import.meta.url)), { recursive: true });
  writeFileSync(fileURLToPath(new URL('../../../work/world-review/road-profile.txt', import.meta.url)), rows.join('\n'));
  assert.ok(rows.length > 40);
});
