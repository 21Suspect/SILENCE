import * as THREE from 'three';

/**
 * The two incisors at the centre of the bite, in the unscaled sculpt's axes.
 * Head-local Z points out through the lips, Y runs up towards the eyes.
 */
export const BITE = { y: 1.075, upper: .946, lower: .935 } as const;

export type JawPose = { angle: number; dy: number; dz: number };

/** The exported jaw pivot (1.2, .79) sits high and close to the teeth. Move
 * the rotation centre to the hinge at the rear edge of the cheek. The small
 * slide along the socket lets the lower incisors arc down and back. */
export function jawPose(value: number, out: JawPose = { angle: 0, dy: 0, dz: 0 }) {
  const x = THREE.MathUtils.clamp(value, 0, 1), f = x * (.225 + .775 * x);
  const a = THREE.MathUtils.degToRad(38) * f, c = Math.cos(a), s = Math.sin(a);
  const y = 1.149 - 1.2, z = .674 - .79;
  out.angle = a;
  out.dy = y * (1 - c) + z * s - .021 * f;
  out.dz = z * (1 - c) - y * s + .023 * f;
  return out;
}

type Point = [number, number, number];
type Path = readonly Point[];
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const { abs, sin, cos, PI, pow, sqrt, round } = Math;
const smooth = THREE.MathUtils.smoothstep;
const lerp = THREE.MathUtils.lerp;

// Sockets taken along the actual gum line in the existing face atlas. The
// lower and upper arc lengths differ, especially in the corners of the grin.
const upper: Path = [
  [0, 1.169, .946], [.028, 1.171, .943], [.052, 1.173, .934], [.067, 1.178, .920],
  [.083, 1.185, .900], [.096, 1.190, .877], [.109, 1.195, .858], [.123, 1.198, .843],
  [.138, 1.201, .833], [.147, 1.202, .819],
];
const lower: Path = [
  [0, .985, .936], [.021, .989, .934], [.042, .996, .928], [.060, 1.015, .918],
  [.074, 1.042, .902], [.087, 1.070, .879], [.098, 1.091, .860], [.110, 1.111, .845],
  [.121, 1.131, .837], [.130, 1.149, .828],
];
const bite: Path = [
  [0, 1.075, .946], [.027, 1.075, .944], [.051, 1.081, .935], [.067, 1.088, .920],
  [.083, 1.097, .9], [.096, 1.107, .877], [.108, 1.119, .857], [.119, 1.134, .846],
  [.13, 1.153, .834], [.14, 1.177, .825],
];

function along(curve: Path, t: number): Point {
  const u = Math.min(abs(t), curve.length - 1), i = Math.min(Math.floor(u), curve.length - 2);
  const a = curve[i], b = curve[i + 1];
  return [Math.sign(t) * lerp(a[0], b[0], u - i), lerp(a[1], b[1], u - i), lerp(a[2], b[2], u - i)];
}

function between(a: Point, b: Point, f: number): Point {
  return [lerp(a[0], b[0], f), lerp(a[1], b[1], f), lerp(a[2], b[2], f)];
}

function createInterior(head: number, jaw: number) {
  const xyz: number[] = [], bones: number[] = [], weights: number[] = [], colours: number[] = [], triangles: number[] = [];
  let seed = 19372;
  const rand = () => ((seed = Math.imul(1664525, seed) + 1013904223 | 0) >>> 0) / 4294967296;
  function point(x: number, y: number, z: number, influence: number, r: number, g: number, b: number, kind: number) {
    xyz.push(x, y, z);
    bones.push(head, jaw, 0, 0);
    weights.push(1 - influence, influence, 0, 0);
    // Square-root encoding preserves dark tones in the palate and enamel.
    colours.push(round(255 * sqrt(r)), round(255 * sqrt(g)), round(255 * sqrt(b)), round(255 * kind));
  }
  // Loft cross-sections. Rings share their seam vertices, even on a hair-thin
  // strand of saliva, so there is no glinting vertical seam as it stretches.
  function loft(n: number, spans: number, at: (u: number, v: number) => void, loop = true, reverse = false, cap = false) {
    const base = xyz.length / 3, count = n + (loop ? 0 : 1);
    for (let j = 0; j <= spans; j++) for (let i = 0; i < count; i++) {
      at(i / n, j / spans);
      if (j === 0 || i === n) continue;
      const a = base + (j - 1) * count + i, b = base + (j - 1) * count + (i + 1) % count, c = a + count, d = b + count;
      if (reverse) triangles.push(a, c, b, b, c, d);
      else triangles.push(a, b, c, b, d, c);
    }
    if (cap) {
      const end = base + n * spans;
      for (let i = 1; i < n - 1; i++) {
        if (reverse) triangles.push(base, base + i, base + i + 1, end, end + i + 1, end + i);
        else triangles.push(base, base + i + 1, base + i, end, end + i, end + i + 1);
      }
    }
  }

  // Human incisor shapes at the front. Behind them, a shorter hooked row is
  // revealed only as the chin pulls away. Each crown belongs to one bone.
  for (const down of [0, 1]) {
    const arc = down ? lower : upper, sign = down ? -1 : 1;
    for (const inner of [false, true]) for (let i = -9; i < 9; i++) {
      const t = i + .5, k = abs(t);
      if ((inner && (k > 5 || k === 1.5 || k === 3.5)) || (down && k > 7.5)) continue;
      const root = along(arc, t), tip = along(bite, t), a = along(arc, i), b = along(arc, i + 1);
      const yaw = Math.atan2(a[2] - b[2], b[0] - a[0]);
      const lateral = cos(yaw), forward = sin(yaw);
      const inset = (down ? .013 : 0) + (inner ? .022 : 0);
      tip[0] -= forward * inset; tip[2] -= lateral * inset;
      const lean = (rand() - .5) * .005, twist = (rand() - .5) * .22, nick = rand() > .59 ? rand() * .007 : 0;
      const fang = k === 2.5 || k === 5.5;
      const length = fang ? .006 + rand() * .005 : down ? .001 : .004;
      tip[1] += sign * ((rand() - .46) * .006 - length);
      root[1] += sign * .005;
      // The lower arch climbs steeply towards the hinge. Tuck those sockets
      // under the rim, then cant their tips inward to clear the cheek wall.
      if (down) {
        const rear = smooth(k, 4.7, 7.5);
        tip[0] -= Math.sign(t) * .020 * rear;
        tip[1] += .009 * rear;
        tip[2] += .015 * rear;
      }
      const sink = down ? .0065 + .005 * smooth(k, 1, 3) : .0025;
      root[0] -= forward * sink; root[2] -= lateral * sink;
      if (inner) {
        root[0] -= forward * .014; root[2] -= lateral * .014;
        tip[1] -= sign * (.009 + rand() * .011);
      }
      const hook = down && k > 6;
      const breadth = Math.hypot(a[0] - b[0], a[2] - b[2]) * (inner ? .26 : .527);
      const light = (.63 + rand() * .31) * (inner ? .43 : 1) * (1 - .55 * smooth(k, 3, 9)) * (hook ? .71 : 1);
      const crack = 2 * PI * rand();
      const count = inner ? 7 : 12;
      loft(count, inner ? 6 : 9, (u, h) => {
        // Blunted, chipped tips on the outer row. Their sockets and shoulders
        // narrow into the wet gingiva. Each profile is slightly different.
        const v = 1 - (1 - h) ** 1.92;
        const alpha = 2 * PI * u;
        const sharp = inner || hook ? .082 + .9 * pow(1 - v, .55) : 1 - .04 * smooth(v, .57, .97) - (fang ? .64 : 0) * smooth(v, .62, 1);
        const boxy = inner || hook ? .85 : .51;
        const sx = cos(alpha), sz = sin(alpha), edge = 1 - .33 * smooth(v, .965, 1) - .25 * (1 - smooth(v, 0, .24));
        const dx = Math.sign(sx) * pow(abs(sx), boxy) * breadth * sharp * edge;
        const dz = Math.sign(sz) * pow(abs(sz), boxy) * (.0067 - .0027 * v) * sharp * edge;
        const angle = yaw + twist * v;
        const ridge = .0015 * sin(v * PI), shift = lean * v + dx * cos(angle) + dz * sin(angle);
        const [x, y, z] = between(root, tip, v);
        const bow = inner ? -.006 * v * v : .002 * sin(PI * v);
        const stain = .061 + .94 * smooth(v, .05, .79);
        const groove = .95 - .36 * pow(clamp(cos(alpha * 3 + crack + v * .45)), 11);
        const tone = stain * light * (.39 + .61 * sz * sz) * (.76 + .24 * rand()) * groove;
        point(x + shift + forward * bow, y + sign * (nick * clamp(sx + .15) * v ** 5 - ridge * .3 + sx * .0017 * v),
          z + dz * cos(angle) - dx * sin(angle) + lateral * bow,
          down, tone * .61, tone * (.35 + .14 * v), tone * (.17 + .17 * v), 1);
      }, true, !!down, true);
    }
  }

  // The vault recedes behind both rows. Transverse ridges fold around the
  // throat and the two rims follow their respective arches.
  loft(36, 24, (u, v) => {
    const t = (u * 2 - 1) * 8.55;
    const top = along(upper, t), bottom = along(lower, t);
    const [x, y, z] = between(top, bottom, v);
    const d = sin(PI * v), rim = pow(abs(t / 8.55), 2);
    // At full gape the original smooth back wall advances through the middle
    // of the vault. Carry the ridges over that bulge and down to the tongue.
    const side = smooth(abs(t), 1.3, 3.7);
    const fold = smooth(v, .17, .4) * (1 - smooth(v, .53 + side * .06, .74 + side * .07));
    const recess = .009 + d * (.094 - .056 * rim) - fold * (.020 + .021 * side);
    const rolls = sin(v * PI * 15 + u * .81) * .0034 * rim + sin(v * PI * 22 + rim * 3.1) * .0034 * (1 - v);
    const shade = (.018 + .92 * pow(abs(2 * v - 1), 3) + .23 * rim) * (.7 + .24 * rand());
    point(x * (1 - .12 * d), y + cos(v * PI) * .007, z - recess + rolls,
      v, shade * .104, shade * .024, shade * .029, .5 + .21 * d * d);
  }, false, true);

  // The inner rims hold both roots. This fuller, darker shelf lies just
  // inside the existing scanned gum, following its arc all the way around.
  for (const down of [0, 1]) {
    const arc = down ? lower : upper;
    loft(10, 48, (u, v) => {
      const t = (v * 2 - 1) * 8.9, [x, y, z] = along(arc, t), phi = t / 8.9 * 1.41;
      const ripple = 1 + .08 * sin(t * PI * 2);
      const depth = .0125 * ripple * cos(2 * PI * u) - .015;
      const h = .0113 * ripple * sin(2 * PI * u);
      const shade = (.47 + .28 * cos(2 * PI * u)) * (.76 + .24 * rand());
      point(x + sin(phi) * depth, y + h + (down ? .003 : .004), z + cos(phi) * depth,
        down, shade * .112, shade * .022, shade * .024, .5);
    }, true, true, true);
  }

  // Stretch the folds inside each cheek between the moving arches.
  for (const side of [-1, 1]) for (let i = 0; i < 4; i++) {
    const top = along(upper, side * (4.9 + i * .83)), bottom = along(lower, side * (5.2 + i * .75));
    const thread = i === 0;
    loft(thread ? 5 : 7, 9, (u, v) => {
      const [x, y, z] = between(top, bottom, v);
      const sag = sin(PI * v);
      const spread = thread ? .00085 + .0018 * (1 - sag) ** 2 : .0038 + i * .00046 + .004 * (1 - sag);
      const radius = spread * (1 + .11 * sin(v * 8.6 + i) + .09 * rand());
      const base = thread ? .077 : .058 + .032 * cos(u * PI * 2);
      const tone = base * (1 - .57 * sag) * (.76 + .23 * rand());
      point(x + cos(u * 2 * PI) * radius - side * (.012 + .005 * sag), y + sin(2 * PI * v) * .002,
        z + sin(u * 2 * PI) * radius - .009 - .032 * sag,
        v, tone, tone * (thread ? .52 : .19), tone * (thread ? .39 : .18), thread ? .25 : .5);
    });
  }

  // Two very fine wet threads. Each endpoint follows a socket, and the
  // middle stretches with the softer tissue, all on the same pair of bones.
  for (const side of [-1, 1]) {
    const top = along(upper, side * (3.52 + side * .68)), bottom = along(lower, side * 3.86);
    loft(5, 12, (u, v) => {
      const [x, y, z] = between(top, bottom, v);
      const radius = .00051 + .0018 * pow(abs(2 * v - 1), 8);
      const sag = sin(v * PI);
      point(x + cos(u * 2 * PI) * radius + side * .004 * sag, y, z + sin(u * 2 * PI) * radius - .015 - .006 * sag, v, .052, .03, .021, .25);
    });
  }

  // A low wet pad over the floor of the mouth bows upward just behind the
  // lower teeth. Its base trails the mandible to leave the throat in shadow.
  loft(18, 10, (u, v) => {
    const a = PI * u * 2;
    const w = sin(.21 + v * 2.88), x = cos(a) * w;
    const shade = (.065 + .52 * v) * (.53 + .33 * rand()) * (1 - .61 * abs(x));
    const crest = .015 * w * (1 - .49 * pow(1 - abs(x), 8) + .13 * sin(v * 29 + abs(x) * 3));
    point(x * .055 - .007 * w, 1.009 + .009 * w + sin(a) * crest - x * .003,
      .827 + .081 * v, .55 + .45 * v, shade * .15, shade * .036, shade * .04, .5);
  }, true, false, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  geo.setAttribute('mouthTone', new THREE.Uint8BufferAttribute(colours, 4, true));
  geo.setIndex(triangles); geo.computeVertexNormals();
  return geo;
}

/** The source bake made one continuous distance field for both rows. A single
 * triangle often joins two opposite teeth. Locate the baked field by skin
 * weights and bounds, so alternate creatures can keep their authored rigs. */
function toothRun(g: THREE.BufferGeometry, head: number, jaw: number) {
  const { position: p, skinIndex: j, skinWeight: w } = g.attributes;
  let start = 0, first = 0, last = 0;
  for (let i = 0; i <= p.count; i++) {
    if (i < p.count) {
      const bone = j.getX(i), y = p.getY(i);
      if ((bone === head || bone === jaw) && w.getX(i) > .99999 &&
        abs(p.getX(i)) < .171 && y > .95 && y < 1.22 && p.getZ(i) > .79) continue;
    }
    if (i - start > last - first) { first = start; last = i; }
    start = i + 1;
  }
  return { first, last };
}

export function fitMouth(g: THREE.BufferGeometry, head: number, jaw: number) {
  if (!g.index || head < 0 || jaw < 0 || g.hasAttribute('mouthTone')) return false;
  for (const attr of ['position', 'normal', 'skinIndex', 'skinWeight', 'uv']) {
    const a = g.attributes[attr];
    if (!(a instanceof THREE.BufferAttribute) || a.normalized) return false;
  }
  const { first, last } = toothRun(g, head, jaw);
  if (last - first < 2000) return false;
  const { position: p, skinIndex: j, skinWeight: w } = g.attributes;
  // Blender writes the tooth field in a single run of whole triangles. If a
  // different sculpt joins the teeth to skin, keep its original jaw intact.
  const src = g.index.array;
  let begin = 0;
  while (begin < src.length && (src[begin] < first || src[begin] >= last)) begin++;
  let end = begin;
  while (end < src.length && src[end] >= first && src[end] < last) end++;
  if (begin === end || begin % 3 || end % 3) return false;
  for (let i = end; i < src.length; i++) if (src[i] >= first && src[i] < last) return false;

  const inner = createInterior(head, jaw);
  const count = inner.attributes.position.count, indices = inner.index!.array;
  if (count > last - first || indices.length > end - begin) return false;
  // Occupy the old field's slots and close up the index buffer in place.
  // One existing skinned draw, no per-frame mesh work or extra maps.
  for (let i = 0; i < indices.length; i++) src[begin + i] = first + indices[i];
  src.copyWithin(begin + indices.length, end);
  g.setIndex(new THREE.BufferAttribute(src.subarray(0, src.length + indices.length - (end - begin)), 1));
  for (const attr of ['position', 'normal', 'skinIndex', 'skinWeight']) {
    const dst = g.attributes[attr];
    dst.array.set(inner.attributes[attr].array, first * dst.itemSize);
  }
  g.attributes.uv.array.fill(0, first * 2, (first + count) * 2);
  const tone = new THREE.BufferAttribute(new Uint8Array(4 * p.count), 4, true);
  tone.array.set(inner.attributes.mouthTone.array, first * 4);
  g.setAttribute('mouthTone', tone);
  inner.dispose();
  // Place the point of the chin under the tooth roots. Transform its normals
  // with the same taper, leaving the scanned lip and its UVs undisturbed.
  const n = g.attributes.normal;
  for (let i = 0; i < first; i++) {
    const x = abs(p.getX(i)), y = p.getY(i), z = p.getZ(i);
    if (y >= 1.255 || z <= .585) continue;
    if (y < .99) {
      const t = clamp((y - .849) / (.99 - .849));
      const offset = 1 - t * t * (3 - 2 * t), slope = 6 * t * (t - 1) / (.99 - .849);
      p.setY(i, y - .004 * offset);
      p.setZ(i, z + .045 * offset);
      const nx = n.getX(i), nz = n.getZ(i), ny = (n.getY(i) - .045 * slope * nz) / (1 - .004 * slope);
      const k = 1 / Math.hypot(nx, ny, nz);
      n.setXYZ(i, nx * k, ny * k, nz * k);
    }
    // The upper lip belongs to the skull. Soft tissue on the back of the
    // chin follows less far than a tooth, rounding the underside in profile.
    const line = 1.074 + .092 * pow(x / .147, 1.8);
    const r = lerp(.045, .018, smooth(x, .07, .15));
    const front = 1 - smooth(y, line - r, line + r);
    const back = 1 - smooth(y, .91, 1.165);
    const pad = 1 - .28 * (1 - smooth(y, .86, 1.18)) * (1 - smooth(z, .73, .91));
    const weight = lerp(back, front, smooth(z, .71, .829)) * pad;
    j.setXYZW(i, head, jaw, 0, 0); w.setXYZW(i, 1 - weight, weight, 0, 0);
  }
  return true;
}
