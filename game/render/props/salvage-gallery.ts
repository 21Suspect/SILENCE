import * as THREE from 'three';
import { kit, SIDE } from './salvage-kit';
import { BLACK, IRON, OAK, STEEL, finish } from './salvage-finish';

/** Behind the flood door. The mine asset ends in a collapsed heading, so the final
 * camera sees this separate length of track through the open frame. */
export function daylightGallery(aperture: THREE.Mesh, wear: THREE.Texture | null) {
  const { box, disc, lathe, quad, geometry } = kit();
  const rock = finish(0x515b5c), timber = finish(0x594f45, .8, 0, 0, .8, 7), wet = finish(0x4c6769);
  const lining = finish(0x49443a, .86, 0, 0, .91, 8);
  let seed = 375;
  const rand = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
  // Wash of daylight on wet stone. A raised lip continues the steel rails across
  // the threshold. Joints and sleepers break the highlights along their length.
  const length = 16, bay = 2;
  const across = [-.842, -.46, -.19, 0, .19, .46, .842];
  for (let i = 0; i < length / bay; i++) {
    const z = -bay * (i + .5);
    for (let j = 0; j < 10; j++) for (let q = 1; q < across.length; q++) {
      const a = across[q - 1], b = across[q], t = z + 1 - .2 * j;
      quad([a, -.954, t], [b, -.954, t], [b, -.954, t - .2], [a, -.954, t - .2], wet, .9, a, -t);
    }
    box([1.7, .092, bay], [0, 1.16, z], rock);
    disc(.094, 1.674, [0, 1.057, z + .59], OAK, SIDE, 10);
    for (const s of [-1, 1]) {
      lathe([[-.975, .083], [-.86, .087], [-.26, .081], [.24, .085], [.91, .073], [1.035, .077]],
        [s * .724, 0, z + .59], timber, [0, rand(), (rand() - .5) * .06], 10);
      box([.112, .455, .133], [s * .552, .867, z + .595], timber, 0, [0, 0, s * .744]);
      box([.042, 2.11, bay], [s * .87, .076, z], BLACK);
      for (let j = 0; j < 8; j++) box([.082, .247, bay], [s * (.84 + .014 * rand()), -.826 + .259 * j, z],
        rand() < .5 ? timber : lining, 0, [.009 * (rand() - .5), 0, 0]);
      box([.05, .079, bay - .009], [s * .48, -.866, z], IRON);
      box([.055, .011, bay - .009], [s * .48, -.823, z], STEEL);
    }
    for (let j = 0; j < 4; j++) {
      const t = z + .73 - j * .5;
      box([1.23, .066, .142], [0, -.938, t], timber, 0, [0, .051 * (rand() - .5), 0]);
      for (const s of [-1, 1]) box([.07 + .075 * rand(), .061, .139],
        [s * (.60 + .13 * rand()), -.939, t - .23], rock, 0, [rand() * .51, rand() * 3, rand() * .83]);
    }
  }
  // The climb out is silhouetted against a strip of sky.
  for (const s of [-1, 1]) {
    box([.12, 2.11, .13], [s * .735, .065, -15.94], BLACK);
    lathe([[-.975, .1], [-.35, .074], [.58, .062], [1.12, .09]], [s * .573, 0, -15.91], timber, [0, .23, s * .096], 7);
  }
  const ridge = (x: number) => -.53 + .11 * Math.cos(4 * x) + .093 * Math.sin(6 * x);
  for (let i = 0; i < 16; i++) {
    const a = -.8 + i / 10, b = a + .1;
    quad([a, -.98, -16.02], [b, -.98, -16.02], [b, ridge(b), -16.02], [a, ridge(a), -16.02], wet);
  }
  quad([-.84, -.98, -16.06], [.84, -.98, -16.06], [.84, 1.15, -16.06], [-.84, 1.15, -16.06], wet);
  // Light is baked into the vertices. A single unlit draw keeps the backlight
  // readable even at night without a local light or another shadow pass.
  const g = geometry(false), { position: p, normal: n, color: c } = g.attributes;
  for (let i = 0; i < p.count; i++) {
    const x = Math.abs(p.getX(i)), y = p.getY(i), depth = -p.getZ(i);
    // The rails meet the ones outside at 20 cm, then climb out of the sump.
    if (depth < 2) p.setY(i, y - .12 * (1 - depth / 2) * (1 - THREE.MathUtils.smoothstep(y, -.7, .3)));
    if (depth > length + .05) {
      const light = y > 0 ? 3.2 : .97;
      c.setXYZ(i, light * .76, light, light * 1.24); continue;
    }
    const distance = depth / length;
    const up = Math.max(0, n.getY(i)), side = Math.abs(n.getX(i));
    const contact = 1 - .75 * THREE.MathUtils.smoothstep(x, .48, .82) * (1 - THREE.MathUtils.smoothstep(y, -.88, -.26));
    // Let the first two timber sets catch some light from the opened door.
    // The recess between them and the far exit should stay dark.
    const spill = 1 + 2.4 * (1 - distance) ** 2 * THREE.MathUtils.smoothstep(y, -.94, -.35);
    const key = contact * spill * (.009 + .036 * (1 - distance) ** 4 + .074 * distance ** 4) * (.54 + .47 * up + .86 * side);
    const shaft = (1 - THREE.MathUtils.smoothstep(x, 0, .33)) * (.23 + .131 * Math.sin(x * 13 + depth * 51));
    const sheen = up * (y < -.949 ? shaft : y < -.8 && y > -.83 ? .21 : 0);
    const blue = sheen * (.082 + .74 * distance * distance) + .156 * distance ** 7;
    c.setXYZ(i, c.getX(i) * key * .73 + .55 * blue, c.getY(i) * key * .9 + .83 * blue, c.getZ(i) * key + blue);
  }
  g.deleteAttribute('normal');
  // AO reads just the red channel, giving timber grain and grit from the same
  // small texture as the door without fetching or allocating another image.
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, aoMap: wear }));
  mesh.name = 'Lower gallery • daylight';
  mesh.visible = false;
  const from = new THREE.Vector3(), compress = new THREE.Matrix4(), inverse = new THREE.Matrix4();
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    // Preserve each ray from the actual eye but fit all 16 m in front of the
    // collapsed rock. The rails retain their parallax as the camera advances.
    inverse.copy(aperture.matrixWorld).invert();
    from.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse);
    const k = .967 / Math.max(.075, from.z);
    compress.set(1, 0, -k * from.x, 0, 0, 1, -k * from.y, 0, 0, 0, 1 - k * from.z, 0, 0, 0, -k, 1);
    mesh.matrixWorld.multiplyMatrices(aperture.matrixWorld, compress);
  };
  aperture.add(mesh);
  return mesh;
}
