// Footprints for the field survey. Use the same seated colliders and interaction rays as the game.
// No renderer, GPU resources, world instances, meshes, workers, navigation or model downloads.
import { Vector3 } from 'three';
import { seatPlacement, worldColliders } from '../../game/render/props/pois.ts';
import { lineOfSight } from '../../game/render/props/interaction.ts';
import { runPlacements, chestSite } from '../../game/render/props/run-sites.ts';
import { CASE_BED } from '../../game/render/props/salvage-models.ts';
import { characterSupportAt, solidContact } from '../../game/sim/world/collision.ts';
import { SEA_LEVEL } from '../../game/sim/world/coastal-geography.ts';
import { surveyHeightAt as floor } from '../../game/sim/world/world.ts';
import { FITTINGS as fittings, MOORINGS as posts } from '../../game/sim/world/field-sites.ts';

export function inspectSites({ pois, scatter, locations, items }, assets, here) {
  const cabin = pois.find(p => p.id === 'cabin'), mine = pois.find(p => p.id === 'mine');
  const chest = chestSite(floor), extras = runPlacements();
  const seats = [...pois, ...scatter, ...extras];
  const cases = ['cord', 'patch', 'belt', 'wheel'];
  const wanted = [...cases, 'pump', 'gate', 'boat', ...Object.keys(items).filter(key => /^(call|pad)-/.test(key)),
    ...Object.keys(locations).filter(key => key.startsWith('case:'))];
  const zones = {};
  const hook = (p, key) => {
    const [x, , z] = assets[p.asset].hooks[key];
    return here(p, x, z);
  };
  const b = assets.cabin.colliders.find(c => c.tag === 'bed');
  const wake = here(cabin, b.x, b.z + b.halfZ + .55);
  const c0 = extras.find(p => p.id === 'cabin-board');
  const sit = p => seatPlacement(assets[p.asset], p, floor);
  const box = (p, halfX, halfZ, minY, maxY, tag) =>
    ({ kind: 'box', x: p.x, z: p.z, yaw: p.yaw, halfX, halfZ, minY, maxY, tag });
  const fixtures = {
    pump: [box(fittings.pump, .54, .38, -.38, 1.16, 'motor')],
    gate: [box(fittings.gate, 1.52, .16, 0, 2.72, 'floodgate')],
    boat: [box(fittings.boat, .77, 2.12, -.38, .94, 'launch'), ...posts.map(p => box(p, .16, .17, -.38, p.tall ? 2.45 : .95, 'post'))],
  };
  for (const id of ['cabin', ...wanted, 'pad']) {
    const origin = id === 'cabin' ? cabin : id === 'gate' ? mine : locations[id];
    const radius = id === 'pad' ? 17 : id === 'cabin' ? 10 : id === 'gate' ? 12 : 7;
    const colliders = [];
    for (const p of seats) {
      const asset = assets[p.asset];
      if (!asset?.colliders || Math.hypot(p.x - origin.x, p.z - origin.z) > radius + Math.min(asset.radius, 28)) continue;
      const s = sit(p);
      for (const c of worldColliders(asset, s.placement, s.ground, s.quaternion)) {
        if (solidContact(c, origin.x, origin.z, radius * 1.4).depth > 0) colliders.push({ ...c, owner: p.id });
      }
    }
    const base = id === 'gate' ? sit(mine).ground : id === 'boat' ? SEA_LEVEL : id === 'pump' ? floor(fittings.pump.x, fittings.pump.z) : floor(origin.x, origin.z);
    for (const c of fixtures[id] ?? []) {
      const y = c.tag === 'post' ? floor(c.x, c.z) : base;
      colliders.push({ ...c, minY: c.minY + y, maxY: c.maxY + y, owner: 'station' });
    }
    if (id === 'cabin' && chest) colliders.push(box(chest, .56, .28, chest.y, chest.y + .56, 'trunk'));
    const marks = id === 'cabin' ? { wake, pack: hook(cabin, 'backpack'), torch: hook(cabin, 'bench'), chest, board: { x: c0.x, z: c0.z } } :
      id === 'pad' ? { switch: hook(pois.find(p => p.id === 'landing-pad'), 'switch'),
        power: extras.find(p => p.id === 'pad-generator'), crate: extras.find(p => p.id === 'pad-crate') } : { [id]: locations[id] };
    const zone = zones[id] = { cx: origin.x, cz: origin.z, base, radius, colliders, marks };
    if (!wanted.includes(id)) continue;
    const boxPrompt = id.startsWith('case:'), p = locations[id], fixture = fittings[id], item = items[id];
    const place = pois.find(q => q.id === (boxPrompt ? id.slice(5) : item?.poiId));
    const yaw = fixture?.yaw ?? place.yaw;
    const y = item?.hook ? sit(place).ground + assets[place.asset].hooks[item.hook][1] :
      base + ({ pump: .76, gate: 1.11, boat: .69 }[id] ?? (cases.includes(id) ? CASE_BED : 0));
    const target = new Vector3(p.x, y + (fixture ? 0 : boxPrompt ? .269 : item.kind === 'jerry' ? .22 : .08), p.z);
    const world = { nearby: () => colliders };
    const valid = [], radiusM = fixture ? 2.8 : boxPrompt ? 2.45 : 2.6;
    for (const r of [1, 1.52, 1.95]) for (let k = -6; k <= 6; k++) {
      const x = p.x + Math.sin(yaw + k * .22) * r, z = p.z + Math.cos(yaw + k * .22) * r;
      // Ground, building floor or raised deck at the hook's elevation. A clear ray
      // does not establish a navigable route up the ladder or through the door.
      const ref = item?.hook ? target.y - .28 : base;
      const y = characterSupportAt(x, z, ref, floor, world, .16, item?.hook ? .19 : .14);
      const eye = new Vector3(x, y + 1.62, z);
      if (eye.distanceTo(target) > radiusM || (item?.hook ? y > target.y : Math.abs(y - base) > .54)) continue;
      if (colliders.some(c => c.maxY > y + .14 && c.minY < y + 1.67 && solidContact(c, x, z, .31).depth > 0)) continue;
      if (lineOfSight(world, eye, target)) valid.push({ x, z });
    }
    zone.valid = valid;
    if (cases.includes(id) || boxPrompt) {
      const corners = [-.268, .268].flatMap(x => [-.32, .25].map(z => here({ ...p, yaw }, x, z)));
      zone.support = corners.map(q => floor(q.x, q.z) - base);
      zone.overlap = colliders.filter(c => c.maxY > base + .09 && c.minY < base + .5 && solidContact(c, p.x, p.z, .34).depth > 0).map(c => c.owner);
    }
  }
  return zones;
}
