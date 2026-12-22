import * as THREE from 'three';
import { PEBBLE_CAPACITY } from '../../sim/player/pebble';
import { pebbleSites, type PebbleSite } from '../../sim/world/pebble-sites';
import type { Interaction } from './interaction';

type Options = {
  scene: THREE.Scene; interaction: Interaction; heightAt(x: number, z: number): number;
  taken(id: string): boolean; count(): number; collect(id: string): void;
};
type Stone = {
  site: PebbleSite; key: string; unregister?: () => void;
  seat?: ReturnType<typeof seat>;
};

// A worn, asymmetric profile. Darken the rim near the dirt so small stones have contact even outside the shadow map.
function stoneShape() {
  const shape = new THREE.SphereGeometry(1, 16, 10), pos = shape.getAttribute('position');
  const colors = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const r = 1 + .095 * Math.sin(4 * z + 2 * y) + .061 * Math.cos(5 * x - 3 * z + y) + .044 * Math.sin(7 * y + x);
    pos.setXYZ(i, x * r + .09 * y, y * r * (1 - .16 * y * y), z * r * (1 - .12 * x));
    const shade = .38 + .62 * THREE.MathUtils.smoothstep(y, -.6, .32);
    colors.setXYZ(i, shade, shade, shade);
  }
  shape.setAttribute('color', colors);
  shape.computeVertexNormals();
  return shape;
}

// Granite flecks and a broken quartz seam, sampled around a sphere so the vein meets across the UV wrap.
function stoneTexture() {
  const w = 96, h = 48, pixels = new Uint8ClampedArray(w * h * 4);
  let seed = 16417;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const a = (i + .5) * 2 * Math.PI / w, b = (j + .5) * Math.PI / h;
    const x = Math.sin(b) * Math.cos(a), y = Math.cos(b), z = Math.sin(b) * Math.sin(a);
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const grain = seed / 4294967296, fold = Math.sin(7 * x + 5 * y - 3 * z) + .42 * Math.sin(17 * z - 11 * x);
    const vein = 1 - THREE.MathUtils.smoothstep(Math.abs(x + .24 * z - .19 * y + .09 * fold), .065, .22);
    // Grey granite, linear about .2 with a paler seam. At 184 (.48, near quartz) against soil of .05 to .1 every stone glowed like an egg.
    const l = 124 + 13 * fold + 62 * vein + 46 * (grain - .5) - (grain < .08 ? 45 : 0);
    const k = (j * w + i) * 4;
    pixels[k] = l + 15; pixels[k + 1] = l + 7; pixels[k + 2] = l - 8; pixels[k + 3] = 255;
  }
  const map = new THREE.DataTexture(new Uint8Array(pixels.buffer), w, h);
  map.colorSpace = THREE.SRGBColorSpace; map.wrapS = THREE.RepeatWrapping;
  map.generateMipmaps = true; map.minFilter = THREE.LinearMipmapLinearFilter; map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

const UP = new THREE.Vector3(0, 1, 0), FAR = 22, REFRESH = 4;
function seat(p: PebbleSite, floor: Options['heightAt']) {
  const { x, z, size: r, yaw } = p;
  const normal = new THREE.Vector3(floor(x - r, z) - floor(x + r, z), 2 * r, floor(x, z - r) - floor(x, z + r)).normalize();
  const rotation = new THREE.Quaternion().setFromUnitVectors(UP, normal).multiply(new THREE.Quaternion().setFromAxisAngle(UP, yaw));
  const scale = new THREE.Vector3(r, r * (.57 + .09 * Math.cos(yaw * 4)), r * (.8 + .12 * Math.sin(yaw * 3)));
  const ground = new THREE.Vector3(x, floor(x, z), z);
  const position = ground.clone().addScaledVector(normal, scale.y * .48);
  const tint = new THREE.Color().setRGB(1 + .09 * Math.sin(yaw), .99, 1 + .12 * Math.cos(yaw)).multiplyScalar(.96 + .11 * Math.sin(yaw * 5));
  return { ground, position, rotation, scale, tint };
}

export function createGroundPebbles({ scene, interaction, heightAt, taken, count, collect }: Options) {
  const stones: Stone[] = pebbleSites().map(site => ({ site, key: 'pebble:' + site.id }));
  const map = stoneTexture();
  const material = new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: .0018, roughness: .69, vertexColors: true });
  const mesh = new THREE.InstancedMesh(stoneShape(), material, stones.length);
  mesh.name = 'Loose pebbles'; mesh.frustumCulled = false; mesh.receiveShadow = true;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(stones.length * 3), 3).setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0; mesh.visible = false; scene.add(mesh);
  const matrix = new THREE.Matrix4(), center = new THREE.Vector3(), scale = new THREE.Vector3(), color = new THREE.Color();
  const nearby: Stone[] = [];
  let lastX = Infinity, lastZ = Infinity, disposed = false;

  function offer(s: Stone, position: THREE.Vector3) {
    const id = s.site.id;
    return interaction.register({
      id: s.key, position, range: 2.48,
      get groundPickup(): 'available' | 'full' { return count() < PEBBLE_CAPACITY ? 'available' : 'full'; },
      label: () => count() >= PEBBLE_CAPACITY ? `Pebbles full · ${PEBBLE_CAPACITY}/${PEBBLE_CAPACITY}` : 'Left click to pocket pebble',
      enabled: () => !taken(id) && !interaction.progress,
      activate: () => { if (!taken(id) && count() < PEBBLE_CAPACITY) collect(id); },
    });
  }

  return {
    update(player: { x: number; z: number }) {
      if (disposed) return;
      const { x, z } = player;
      // The buffer keeps every stone until its fade has finished. Only the local list watches shared pickups each frame.
      if ((x - lastX) ** 2 + (z - lastZ) ** 2 >= REFRESH ** 2) {
        lastX = x; lastZ = z; nearby.length = 0;
        for (const s of stones) {
          if ((s.site.x - x) ** 2 + (s.site.z - z) ** 2 < (FAR + REFRESH) ** 2) nearby.push(s);
          else if (s.unregister) { s.unregister(); s.unregister = undefined; }
        }
      }
      let n = 0;
      for (const s of nearby) {
        const d2 = (s.site.x - x) ** 2 + (s.site.z - z) ** 2;
        const visible = d2 < FAR ** 2 && !taken(s.site.id);
        if (s.unregister && (!visible || d2 > 4 ** 2)) { s.unregister(); s.unregister = undefined; }
        if (!visible) continue;
        const hit = s.seat ??= seat(s.site, heightAt);
        if (!s.unregister && d2 < 3 ** 2) s.unregister = offer(s, hit.position);
        const fade = 1 - THREE.MathUtils.smoothstep(d2, 15 ** 2, FAR ** 2);
        matrix.compose(center.lerpVectors(hit.ground, hit.position, fade), hit.rotation, scale.copy(hit.scale).multiplyScalar(fade));
        mesh.setMatrixAt(n, matrix);
        color.copy(hit.tint);
        // Only lighten the stone the eye can actually reach. It still needs daylight or the torch to reflect.
        if (interaction.focused?.id === s.key && count() < PEBBLE_CAPACITY) {
          const catchLight = .5 + .5 * Math.sin(performance.now() * .003 + s.site.yaw);
          color.multiplyScalar(1.09 + .24 * catchLight ** 5);
        }
        mesh.setColorAt(n++, color);
      }
      mesh.visible = n > 0; mesh.count = n;
      if (n) for (const attr of [mesh.instanceMatrix, mesh.instanceColor!]) {
        attr.clearUpdateRanges(); attr.addUpdateRange(0, n * attr.itemSize); attr.needsUpdate = true;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const s of nearby) s.unregister?.();
      mesh.removeFromParent(); mesh.dispose(); mesh.geometry.dispose(); material.dispose(); map.dispose();
    },
  };
}
