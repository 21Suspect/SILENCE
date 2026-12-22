/**
 * The finger posts at the trail junctions (sim/world/signposts.ts says where, which way and what): a weathered square post under
 * a chamfered cap, arms as pointed boards bolted on at staggered heights along the way each path leaves, with routed, white-painted
 * lettering on both faces. The timber and the iron are the buildings' own library materials (prop-materials.ts). Every post on the
 * island shares three meshes (timber, bolts, lettering), which dissolve with distance by the same screen-space dither as the scatter.
 */
import * as THREE from 'three';
import { farShadowGLSL, type FarShadow } from '../world/far-shadow';
import { dressProp } from './prop-materials';
import { perfOn } from '../../core/perf-flags';
import type { GpuWarmup } from '../gpu/gpu-warmup';
import type { Signpost } from '../../sim/world/signposts';
import type { SolidCollider } from '../../sim/world/collision';
import { CAP_UNITS, CAP_PX, GLYPHS, PAD, PAD_UNITS, atlasLayout, distanceText, paintAtlas, setText } from './signpost-lettering';

type Vec = readonly [number, number, number];
type UV = readonly [number, number];

/** The post: side, chamfer, the height its cap sits at and how deep it is driven. Metres throughout. */
const SIDE = .11, CHAMFER = .012, TOP = 2.52, BURIED = .2;
/** Arms from the top down, a step apart: the lowest edge of a fourth arm (1.82 m) clears a walker's eye (1.69 m) on the slopes too. */
export const ARM = { top: 2.4, step: .17, height: .14, thickness: .034, bevel: .004, tip: .075, shortest: .75, longest: 1.35 } as const;
/** The lettering on a board: clear of the post and the bolts, the name, a gap, the distance. Capitals read at 6 m (12 px at 1080p). */
const TEXT = { from: .115, end: .025, gap: .08, name: .082, distance: .062 } as const;
/** Where the posts, and their lettering, dissolve: the post reads as a post for a couple of hundred metres, letters never past 40. */
const WOOD_FADE = [170, 225] as const, LETTER_FADE = [45, 60] as const;

/** How long a board is for its words, and where they go on its front face (metres from the post's axis). */
export function armLayout(label: string, metres: number) {
  const name = setText(label), distance = setText(distanceText(metres));
  const nameWide = name.width * TEXT.name / CAP_UNITS, distanceWide = distance.width * TEXT.distance / CAP_UNITS;
  const length = Math.max(ARM.shortest, Math.min(ARM.longest, TEXT.from + nameWide + TEXT.gap + distanceWide + TEXT.end + ARM.tip));
  // A long name on the longest board is set a little narrower, as a sign writer would.
  const squeeze = Math.min(1, (length - TEXT.from - TEXT.gap - distanceWide - TEXT.end - ARM.tip) / nameWide);
  return { length, name, distance, squeeze, nameAt: TEXT.from, distanceAt: length - ARM.tip - TEXT.end - distanceWide, end: length - ARM.tip - TEXT.end };
}

const hash = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

/** Flat-shaded triangles for one material, each vertex carrying its post's foot for the distance fade. */
function createShell() {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], color: number[] = [], post: number[] = [];
  const origin = new THREE.Vector3(), alongX = new THREE.Vector3(1, 0, 0), alongZ = new THREE.Vector3(0, 0, 1), foot = new THREE.Vector3();
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], n = new THREE.Vector3(), side = new THREE.Vector3();
  return {
    /** Set the local frame of what follows: local x along (dx, dz), y up, z to x's left (a right-handed turn about y). */
    frame(at: THREE.Vector3, dx: number, dz: number, footOfPost: THREE.Vector3) { origin.copy(at); alongX.set(dx, 0, dz); alongZ.set(-dz, 0, dx); foot.copy(footOfPost); },
    /** A convex face, corners anticlockwise seen from outside. `shade` gives a corner's tint from its local height. */
    face(points: readonly Vec[], uvs: readonly UV[], shade: (y: number) => Vec) {
      for (let k = 1; k + 1 < points.length; k++) {
        const order = [0, k, k + 1];
        order.forEach((i, c) => corners[c].copy(origin).addScaledVector(alongX, points[i][0]).addScaledVector(alongZ, points[i][2]).setY(origin.y + points[i][1]));
        n.subVectors(corners[1], corners[0]).cross(side.subVectors(corners[2], corners[0]));
        if (n.lengthSq() < 1e-14) continue;
        n.normalize();
        order.forEach((i, c) => {
          position.push(corners[c].x, corners[c].y, corners[c].z); normal.push(n.x, n.y, n.z); uv.push(uvs[i][0], uvs[i][1]);
          color.push(...shade(points[i][1])); post.push(foot.x, foot.y, foot.z);
        });
      }
    },
    geometry() {
      const g = new THREE.BufferGeometry();
      for (const [name, list, size] of [['position', position, 3], ['normal', normal, 3], ['uv', uv, 2], ['color', color, 3], ['aPost', post, 3]] as const)
        g.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
      g.computeBoundingSphere();
      return g;
    },
  };
}
type Shell = ReturnType<typeof createShell>;

/** Moss and wet rot at the foot, the weather's grey bleach at the top. */
const postTone = (tint: number) => (y: number): Vec => {
  const damp = Math.max(0, Math.min(1, (.55 - y) / .55)), bleach = Math.max(0, Math.min(1, (y - 1.6) / .9));
  return [tint * (1 - .48 * damp + .08 * bleach), tint * (1 - .36 * damp + .09 * bleach), tint * (1 - .55 * damp + .11 * bleach)];
};

/** The square post with chamfered edges, and its cap: a flat drip edge under a low pyramid. */
function buildPost(shell: Shell, tint: number, shift: number) {
  const h = SIDE / 2, c = CHAMFER;
  // Anticlockwise seen from above (x right, z towards the reader).
  const outline: [number, number][] = [[h, h - c], [h, c - h], [h - c, -h], [c - h, -h], [-h, c - h], [-h, h - c], [c - h, h], [h - c, h]];
  const ring = (y: number, scale: number, i: number): Vec => [outline[i % 8][0] * scale, y, outline[i % 8][1] * scale];
  const tone = postTone(tint), flat = (k: number) => () => [tint * k, tint * k, tint * k] as Vec;
  const levels: [number, number, (y: number) => Vec][] = [[-BURIED, 1, tone], [.55, 1, tone], [TOP, 1, tone], [TOP + .006, 1.14, flat(.78)], [TOP + .03, 1.14, flat(.86)], [TOP + .036, 1.06, flat(1.05)]];
  for (let k = 0; k + 1 < levels.length; k++) {
    let round = shift;
    for (let i = 0; i < 8; i++) {
      const wide = Math.hypot(outline[(i + 1) % 8][0] - outline[i][0], outline[(i + 1) % 8][1] - outline[i][1]);
      const [y0, s0] = levels[k], [y1, s1, shade] = levels[k + 1];
      shell.face([ring(y0, s0, i), ring(y0, s0, i + 1), ring(y1, s1, i + 1), ring(y1, s1, i)], [[round, y0], [round + wide, y0], [round + wide, y1], [round, y1]], shade);
      round += wide;
    }
  }
  const [y, scale] = levels[levels.length - 1];
  for (let i = 0; i < 8; i++) {
    const a = ring(y, scale, i), b = ring(y, scale, i + 1);
    shell.face([a, b, [0, TOP + .075, 0]], [[a[0], a[2]], [b[0], b[2]], [0, 0]], flat(1.02));
  }
}

/** The pointed board, its edges eased: outline in its own x (along) and y (up), extruded across z. */
function buildArm(shell: Shell, y: number, length: number, tint: number, shiftU: number, shiftV: number) {
  const h = ARM.height / 2, t = ARM.thickness / 2, b = ARM.bevel;
  const outer: [number, number][] = [[0, y - h], [length - ARM.tip, y - h], [length, y], [length - ARM.tip, y + h], [0, y + h]];
  // Each corner of the face inset by the bevel (a mitred offset towards the inside).
  const inner = outer.map((p, i): [number, number] => {
    const before = outer[(i + outer.length - 1) % outer.length], after = outer[(i + 1) % outer.length];
    const unit = (x: number, z: number) => { const l = Math.hypot(x, z); return [x / l, z / l]; };
    const [ax, ay] = unit(before[1] - p[1], p[0] - before[0]), [cx, cy] = unit(p[1] - after[1], after[0] - p[0]), k = b / (1 + ax * cx + ay * cy);
    return [p[0] + (ax + cx) * k, p[1] + (ay + cy) * k];
  });
  const shade = () => [tint, tint, tint] as Vec, edge = () => [tint * .82, tint * .82, tint * .82] as Vec;
  // The grain runs along the board (the scan's v).
  const at = (p: [number, number], z: number): Vec => [p[0], p[1], z], grain = (p: [number, number]): UV => [p[1] + shiftU, p[0] + shiftV];
  shell.face(inner.map(p => at(p, t)), inner.map(grain), shade);
  shell.face([...inner].reverse().map(p => at(p, -t)), [...inner].reverse().map(grain), shade);
  let along = 0;
  outer.forEach((p, i) => {
    const j = (i + 1) % outer.length, q = outer[j], run = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const u0 = shiftU, u1 = shiftU + ARM.thickness, v0 = shiftV + along, v1 = v0 + run;
    shell.face([at(p, t - b), at(q, t - b), at(inner[j], t), at(inner[i], t)], [[u1 - b, v0], [u1 - b, v1], [u1, v1], [u1, v0]], shade);
    shell.face([at(p, b - t), at(q, b - t), at(q, t - b), at(p, t - b)], [[u0, v0], [u0, v1], [u1, v1], [u1, v0]], edge);
    shell.face([at(inner[i], -t), at(inner[j], -t), at(q, b - t), at(p, b - t)], [[u0, v0], [u0, v1], [u0 + b, v1], [u0 + b, v0]], shade);
    along += run;
  });
}

/** Two coach bolts through the board by the post, a domed head on each face. */
function buildBolts(shell: Shell, y: number) {
  const radius = .0115, high = .007, x = .086;
  const shade = () => [1, 1, 1] as Vec;
  for (const up of [-.036, .036]) for (const face of [1, -1]) {
    const z0 = face * ARM.thickness / 2, z1 = z0 + face * high;
    // Turned the other way on the back face, so the corners still run anticlockwise seen from there.
    const at = (i: number, r: number, z: number): Vec => [x + Math.cos(face * i * Math.PI / 4) * r, y + up + Math.sin(face * i * Math.PI / 4) * r, z];
    const plan = (p: Vec): UV => [p[0], p[1]];
    for (let i = 0; i < 8; i++) {
      const quad = [at(i, radius, z0), at(i + 1, radius, z0), at(i + 1, radius * .6, z1), at(i, radius * .6, z1)];
      shell.face(quad, quad.map(plan), shade);
    }
    const top = Array.from({ length: 8 }, (_, i) => at(i, radius * .6, z1));
    shell.face(top, top.map(plan), shade);
  }
}

/** Both faces' words: each reads left to right for whoever is looking at it, the name first. */
function buildLettering(shell: Shell, y: number, layout: ReturnType<typeof armLayout>, atlas: ReturnType<typeof atlasLayout>) {
  const z = ARM.thickness / 2 + .0006, white = () => [1, 1, 1] as Vec;
  for (const [set, from, cap, squeeze] of [[layout.name, layout.nameAt, TEXT.name, layout.squeeze], [layout.distance, layout.distanceAt, TEXT.distance, 1]] as const) {
    const unit = cap / CAP_UNITS, base = y - cap / 2;
    for (const { char, x } of set.glyphs) {
      const cell = atlas.cells.get(char)!, glyph = GLYPHS[char];
      const x0 = from + (x - PAD_UNITS) * unit * squeeze, x1 = from + (x + glyph.w + PAD_UNITS) * unit * squeeze;
      const y0 = base - PAD_UNITS * unit, y1 = base + (CAP_UNITS + PAD_UNITS) * unit;
      const u0 = cell.x / atlas.width, u1 = (cell.x + glyph.w * CAP_PX / CAP_UNITS + PAD * 2) / atlas.width;
      // Rows run down the glyph: its top is the smaller v.
      const top = cell.y / atlas.height, bottom = (cell.y + CAP_PX + PAD * 2) / atlas.height;
      const uvs: UV[] = [[u0, bottom], [u1, bottom], [u1, top], [u0, top]];
      shell.face([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], uvs, white);
      // The back face is read from the other side, so it is laid out from the other end of the same stretch of board.
      const mirror = layout.nameAt + layout.end;
      shell.face([[mirror - x0, y0, -z], [mirror - x1, y0, -z], [mirror - x1, y1, -z], [mirror - x0, y1, -z]], uvs, white);
    }
  }
}

/** Dissolve by distance from the post's foot with the scatter's dither, and take the island's far shadow past the sun's own map. */
function fadeByPost(material: THREE.Material, fade: readonly [number, number], farShadow?: FarShadow) {
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.uniforms.uSignFade = { value: new THREE.Vector2(fade[0], fade[1]) };
    if (farShadow) Object.assign(shader.uniforms, farShadow.uniforms);
    shader.vertexShader = `uniform vec2 uSignFade;attribute vec3 aPost;varying float vSignFade;varying vec3 vSignWorld;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      vSignFade=1.-smoothstep(uSignFade.x,uSignFade.y,distance(aPost.xz,cameraPosition.xz));vSignWorld=(modelMatrix*vec4(transformed,1.)).xyz;`);
    shader.fragmentShader = `varying float vSignFade;varying vec3 vSignWorld;\n${farShadow ? farShadowGLSL : ''}\n${shader.fragmentShader}`
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  if(vSignFade<1.&&vSignFade<fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715)))))discard;')
      .replace('#include <lights_fragment_end>', farShadow ? '#include <lights_fragment_end>\n  {float w=smoothstep(26.,34.,distance(vSignWorld.xz,cameraPosition.xz));if(w>0.){float far=mix(1.,farShadow(vSignWorld,.6),w);reflectedLight.directDiffuse*=far;reflectedLight.directSpecular*=far;}}' : '#include <lights_fragment_end>');
  };
  material.customProgramCacheKey = () => `${key}-sign${farShadow ? '-far' : ''}`;
}

export type SignpostOptions = { scene: THREE.Scene; heightAt: (x: number, z: number) => number; posts: readonly Signpost[]; farShadow?: FarShadow };

export function createSignposts({ scene, heightAt, posts, farShadow }: SignpostOptions) {
  const root = new THREE.Group(); root.name = 'Finger posts';
  const wood = createShell(), iron = createShell(), paint = createShell(), atlas = atlasLayout();
  const colliders: SolidCollider[] = [], replaced = new Set<string>(posts.flatMap(p => p.replaces));
  const foot = new THREE.Vector3();
  posts.forEach((post, index) => {
    // Driven in at the lowest of the ground under it, like the waymark it stands for.
    let ground = heightAt(post.x, post.z);
    for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) ground = Math.min(ground, heightAt(post.x + x * SIDE / 2, post.z + z * SIDE / 2));
    ground -= .015;
    foot.set(post.x, ground, post.z);
    const tint = .92 + hash(index, 1) * .16;
    wood.frame(foot, post.arms[0].dx, post.arms[0].dz, foot);
    buildPost(wood, tint, hash(index, 2) * 7);
    post.arms.forEach((arm, k) => {
      const y = ARM.top - ARM.step * k, layout = armLayout(arm.label, arm.metres);
      // Boards are a later repair, darker oak than the post, and no two weathered alike.
      for (const shell of [wood, iron, paint]) shell.frame(foot, arm.dx, arm.dz, foot);
      buildArm(wood, y, layout.length, .68 + hash(index, k + 3) * .14, hash(k, index) * 5, hash(index + 9, k) * 5);
      buildBolts(iron, y);
      buildLettering(paint, y, layout, atlas);
    });
    colliders.push({ kind: 'capsule', ax: post.x, az: post.z, bx: post.x, bz: post.z, radius: .085, minY: ground - .05, maxY: ground + TOP + .07, tag: 'waymark' });
  });

  // The glyphs as data textures (a canvas would premultiply away the paint's colour round each letter, a dark fringe in the mips).
  const painted = posts.length ? paintAtlas(atlas) : undefined;
  const texture = (data: Uint8Array | undefined, colorSpace: THREE.ColorSpace, name: string) => {
    const t = new THREE.DataTexture(data ?? new Uint8Array([228, 222, 204, 0]), painted?.width ?? 1, painted?.height ?? 1);
    t.colorSpace = colorSpace; t.name = name; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
    return t;
  };
  const color = texture(painted?.color, THREE.SRGBColorSpace, 'finger post lettering'), normal = texture(painted?.normal, THREE.NoColorSpace, 'finger post cut');

  const timber = new THREE.MeshStandardMaterial({ name: 'Finger post timber', vertexColors: true });
  timber.userData = { lib: 'timber', tint: [1.12, .98, .82], vary: 0, normal: 1.2 };
  const bolt = new THREE.MeshStandardMaterial({ name: 'Finger post iron', vertexColors: true, metalness: .55, roughness: .9 });
  bolt.userData = { lib: 'iron', tint: [.16, .15, .14], vary: 0, normal: 1 };
  const lettering = new THREE.MeshStandardMaterial({ name: 'Finger post lettering', map: color, normalMap: normal, transparent: true, depthWrite: false,
    roughness: .62, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  // The engine gives see-through materials' textures the leaf cards' 2x anisotropy; a texture an opaque material also holds takes
  // the solid props' 8x or 16x, which lettering read at an angle needs.
  Object.assign(timber, { signLettering: color, signCut: normal });

  const meshes = ([['timber', wood, timber, true], ['iron', iron, bolt, true], ['lettering', paint, lettering, false]] as const).map(([name, shell, material, casts]) => {
    const mesh = new THREE.Mesh(shell.geometry(), material);
    mesh.name = `Finger posts ${name}`; mesh.castShadow = casts; mesh.receiveShadow = true; mesh.visible = false;
    mesh.matrixAutoUpdate = false; root.add(mesh);
    return mesh;
  });
  let disposed = false;
  const show = () => { if (!disposed) for (const mesh of meshes) mesh.visible = true; };
  // The shared scans first (dressProp patches the materials at once and resolves when the maps are in), then the fade over its patch.
  const dressed = dressProp(root);
  fadeByPost(timber, WOOD_FADE, farShadow); fadeByPost(bolt, WOOD_FADE, farShadow); fadeByPost(lettering, LETTER_FADE, farShadow);
  if (posts.length) scene.add(root);
  const ready = dressed.then(() => {
    const warm = perfOn('streamWarmup') ? scene.userData.gpuWarmup as GpuWarmup | undefined : undefined;
    if (warm && posts.length) warm.add({ label: 'finger posts', textures: [color, normal], object: root, cancelled: () => disposed, onDone: show });
    else show();
  });

  return {
    root,
    /** The plain waymarks these posts stand in the place of. */
    replaced,
    colliders,
    /** Settles once the shared maps are in (the meshes stay hidden until then). */
    ready,
    dispose() {
      disposed = true; scene.remove(root);
      for (const mesh of meshes) { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); }
      color.dispose(); normal.dispose();
    },
  };
}
