import * as THREE from 'three';
import type { RunAudio } from '../../audio/helicopter-audio';
import { draining, drained, PUMP_HOURS, STARTER_PULLS } from '../../sim/objectives/objectives';
import { stationStep, type Station } from '../../sim/objectives/stations';
import type { SolidCollider } from '../../sim/world/collision';
import { SEA_LEVEL } from '../../sim/world/coastal-geography';
import { FITTINGS, MINE_GATE_DEPTH, MOORINGS, SKIFF } from '../../sim/world/field-sites';
import type { Interaction } from './interaction';
import type { ObjectivesRuntime } from './objectives-runtime';
import type { Pois } from './pois';
import { launchPost, salvageModel, skiffModel, stationModel } from './salvage-models';
import { CORD_AT, PATCH_AT, starterGrip, sternLine } from './salvage-launch';
import { AXLE_Y, AXLE_Z, PULLEY_X, GAUGE, PILOT, GATE_LAMP, WHEEL_AT, drivePulley, galleryFrame, gaugeNeedle, lockingBolt, portalLamp, pumpBelt } from './salvage-machinery';
import { kit, FACE } from './salvage-kit';
import { ROPE } from './salvage-finish';
import { daylightGallery } from './salvage-gallery';

export function createEscapeStations(scene: THREE.Scene, pois: Pois, objectives: ObjectivesRuntime, interaction: Interaction,
  audio: RunAudio, heightAt: (x: number, z: number) => number) {
  const { pump, gate: mine } = FITTINGS;
  const { x: px, z: pz } = pump, { x: mx, z: mz } = mine;
  const group = new THREE.Group(); group.name = 'Escape stations'; scene.add(group);
  const boat = skiffModel(), machine = stationModel(false), hatch = stationModel(true);
  boat.position.set(SKIFF.x, SEA_LEVEL, SKIFF.z);
  // The sea follows this live position, including the acceleration off the beach.
  scene.userData.skiffPosition = boat.position;
  scene.userData.skiffSpeed = 0;
  scene.userData.skiffRunning = false;
  const posts = MOORINGS.map(({ x, z, yaw, tall }) => {
    const post = launchPost(tall);
    post.position.set(x, heightAt(x, z), z);
    post.rotation.y = yaw;
    group.add(post);
    return post;
  });
  const mooring = sternLine(boat, posts[0]);
  group.add(mooring.mesh);
  machine.position.set(px, heightAt(px, pz), pz); machine.rotation.y = pump.yaw;
  hatch.position.set(mx, pois.hook('mine', 'depths')!.y - 1.4, mz); hatch.rotation.y = mine.yaw;
  const hinge = new THREE.Group();
  hinge.position.copy(hatch.position); hinge.rotation.y = mine.yaw;
  hinge.translateX(-.814); hinge.translateZ(.083);
  hatch.position.set(.814, 0, -.083); hatch.rotation.y = 0;
  hinge.add(hatch);
  const tunnel = new THREE.Mesh(new THREE.PlaneGeometry(1.63, 2.3), new THREE.MeshBasicMaterial({ color: 0x010202, fog: false }));
  tunnel.position.set(mx, hinge.position.y + 1.14, mz); tunnel.rotation.y = mine.yaw; tunnel.translateZ(-.11);
  const beyond = daylightGallery(tunnel, hatch.material.normalMap);
  const frame = galleryFrame(MINE_GATE_DEPTH);
  frame.position.set(mx, hinge.position.y, mz); frame.rotation.y = mine.yaw;
  const beacon = new THREE.Mesh(new THREE.CircleGeometry(.098, 20), new THREE.MeshBasicMaterial());
  beacon.name = 'Lower gallery • pump signal'; beacon.position.set(...portalLamp(MINE_GATE_DEPTH));
  beacon.visible = false; frame.add(beacon);
  const column = new THREE.Mesh(new THREE.BoxGeometry(.046, 1, .013).translate(0, .5, 0), new THREE.MeshBasicMaterial({ color: 0x1d5158 }));
  column.name = 'Gallery water level'; column.position.set(1.142, .657, .165); frame.add(column);
  group.add(boat, machine, hinge, frame, tunnel);
  const wheel = salvageModel('wheel'), patch = salvageModel('patch'), bolt = lockingBolt();
  bolt.position.set(.786, 1.11, .174); hatch.add(bolt);
  wheel.rotation.x = Math.PI / 2; wheel.position.set(...WHEEL_AT); hatch.add(wheel);
  patch.rotation.x = Math.PI / 2; patch.position.set(...PATCH_AT); boat.add(patch);

  const cord = starterGrip(), rope = kit();
  rope.disc(.006, 1, [0, 0, .5], ROPE, FACE, 8);
  const line = rope.mesh('Survey launch • pull cord');
  line.position.set(...CORD_AT); line.rotation.x = cord.rotation.x = -.57;
  boat.add(line, cord);

  const belt = pumpBelt(), drive = drivePulley(), driven = drive.clone(), needle = gaugeNeedle();
  belt.position.set(0, AXLE_Y, AXLE_Z); needle.position.set(...GAUGE);
  drive.position.set(PULLEY_X, AXLE_Y, AXLE_Z); driven.position.set(-PULLEY_X, AXLE_Y, AXLE_Z);
  machine.add(belt, drive, driven, needle);
  const bulbs = [machine, hatch, boat].map((root, i) => {
    const light = new THREE.Mesh(new THREE.SphereGeometry(i === 1 ? .037 : .024, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff592c }));
    if (i === 0) light.position.set(...PILOT);
    if (i === 1) light.position.set(...GATE_LAMP);
    if (i === 2) light.position.set(.14, .74, 2.23);
    root.add(light); return light;
  });
  const at = ({ x, z }: { x: number; z: number }, y: number) => new THREE.Vector3(x, y, z);
  const targets = { stern: at(FITTINGS.boat.target, SEA_LEVEL + .69), pump: at(pump.target, machine.position.y + .76),
    gallery: at(mine.target, hinge.position.y + 1.11) };
  const removers = (Object.keys(targets) as Station[]).map(id => {
    const step = () => stationStep(objectives.state, id, objectives.localPlayer);
    return interaction.register({ id: 'exit:' + id, position: targets[id], range: 2.8,
      label: () => step().label, enabled: () => objectives.state.phase !== 'escaped', work: () => step().work,
      activate: () => { const task = step().work; if (task) objectives.dispatch(task.action); } });
  });
  const solid = (p: THREE.Mesh, halfX: number, halfZ: number, height: number): SolidCollider => ({
    kind: 'box', x: p.position.x, z: p.position.z, yaw: p.rotation.y, halfX, halfZ, minY: p.position.y - .38, maxY: p.position.y + height, tag: p.name,
  });
  let departure = 0, last = -1, pumpSpeed = 0, pull = 0, slack = 0, turn = 0;
  return {
    targets,
    boat, tunnel,
    solids: [solid(boat, .77, 2.12, .94), solid(machine, .54, .38, 1.16), ...posts.map((p, i) => solid(p, .16, .17, MOORINGS[i].tall ? 2.45 : .95)),
      { ...solid(frame, 1.52, .16, 2.72), minY: hinge.position.y, maxY: hinge.position.y + 2.72 }],
    update(dt: number, time: number) {
      const s = objectives.state, r = s.repairs, running = draining(s), motor = r.pulls === STARTER_PULLS;
      patch.visible = r.patch; line.visible = cord.visible = r.cord; belt.visible = r.belt; wheel.visible = r.wheel;
      const progress = interaction.progress;
      const task = progress > 0 ? interaction.focused?.id : undefined;
      // The rope stretches only while cranking. Release, completion or a cancelled hold
      // returns the same grip to the ferrule without rewinding the motor.
      const pulling = r.patch && r.cord && !motor && task === 'exit:stern';
      pull = pulling ? progress : THREE.MathUtils.damp(pull, 0, 21, dt);
      line.scale.z = .021 + .51 * pull;
      cord.position.copy(line.position); cord.translateZ(line.scale.z);
      // The pressure needle follows the flywheels, including a short run-down at shutoff.
      pumpSpeed = THREE.MathUtils.damp(pumpSpeed, running ? 1 : 0, running ? 5 : 2.3, dt);
      drive.rotation.z = (drive.rotation.z + dt * 13 * pumpSpeed) % (2 * Math.PI);
      driven.rotation.z = drive.rotation.z + .42;
      needle.rotation.z = 2.14 - pumpSpeed * (3.22 + .05 * Math.sin(time * 21));
      column.scale.y = r.drainedAt === null ? 1 : THREE.MathUtils.clamp((r.drainedAt - s.clock) / PUMP_HOURS, .009, 1);
      boat.rotation.z = Math.sin(time * 1.76) * .016 + (motor ? Math.sin(time * 38) * .007 : 0);
      boat.position.y = SEA_LEVEL + Math.sin(time * 1.29) * .016;
      departure = r.exit ? Math.min(7, departure + dt) : 0;
      boat.position.z = SKIFF.z - (r.exit === 'boat' ? .92 * departure * departure : 0);
      boat.rotation.x = r.exit === 'boat' ? .043 * THREE.MathUtils.smoothstep(departure, .21, 1.37) : 0;
      const release = motor && task === 'exit:stern' ? THREE.MathUtils.smoothstep(progress, .64, .96) : 0;
      slack = THREE.MathUtils.damp(slack, r.exit === 'boat' ? 1 : release, 16, dt);
      mooring.update(slack);
      scene.userData.skiffSpeed = r.exit === 'boat' && departure < 7 ? 1.84 * departure : 0;
      scene.userData.skiffRunning = motor;
      hinge.rotation.y = mine.yaw - (r.exit === 'mine' ? 1.64 * THREE.MathUtils.smoothstep(departure, .1, 1.55) : 0);
      beyond.visible = r.exit === 'mine';
      tunnel.material.visible = !beyond.visible;
      bulbs[0].visible = running; bulbs[2].visible = motor || (r.lastPull !== null && s.clock - r.lastPull < .012);
      bulbs[1].material.color.setHex(drained(s) ? 0x92ffc1 : 0xff592c);
      beacon.visible = running || drained(s);
      beacon.material.color.setHex(running ? 0xef752f : 0x4cd784);
      // The wheel is modelled lying flat. Spin it around its local axle before standing it upright.
      const unlocking = r.wheel && task === 'exit:gallery' && drained(s);
      turn = r.exit === 'mine' ? 1 : unlocking ? progress : THREE.MathUtils.damp(turn, 0, 11, dt);
      wheel.rotation.y = -turn * Math.PI * 2;
      bolt.position.x = .786 - .205 * THREE.MathUtils.smoothstep(turn, .1, .94);
      audio.setHum('pump', running ? targets.pump : undefined);
      audio.setHum('outboard', motor ? boat.position : undefined);
      const key = +r.patch + 2 * +r.cord + 4 * +r.belt + 8 * +r.wheel + 16 * +running + 32 * +motor;
      if (last === key) return false;
      last = key; return true;
    },
    dispose() {
      removers.forEach(f => f()); group.removeFromParent();
      if (scene.userData.skiffPosition === boat.position) {
        delete scene.userData.skiffPosition; delete scene.userData.skiffSpeed; delete scene.userData.skiffRunning;
      }
      // The pulleys share geometry and material, including the weathering field reference.
      group.traverse(o => { if (o instanceof THREE.Mesh && o !== driven) { o.geometry.dispose(); o.material.dispose(); } });
    },
  };
}
