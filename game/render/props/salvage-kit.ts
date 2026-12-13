import * as THREE from 'three';
import { salvageFinish, type Finish } from './salvage-finish';

export type XYZ = [number, number, number];
export const TAU = Math.PI * 2;
export const FACE: XYZ = [Math.PI / 2, 0, 0], SIDE: XYZ = [0, 0, -Math.PI / 2];
const ORIGIN: XYZ = [0, 0, 0];
const STRIDE = 11;
const byte = (value: number) => Math.round(Math.min(value, 1) * 255);
const circles = new Map<number, XYZ[]>();
function circle(sides: number) {
  let points = circles.get(sides);
  if (!points) {
    points = [];
    for (let i = 0; i <= sides; i++) {
      const a = i / sides * TAU;
      points.push([Math.sin(a), a, Math.cos(a)]);
    }
    circles.set(sides, points);
  }
  return points;
}

/** Dimensions and UVs are in metres. The builder writes indexed surfaces directly into one
 * buffer for each moving piece, including the bevel highlights, studs and lettering. */
export function kit() {
  const index: number[] = [];
  let count = 0, capacity = 2048;
  let vertices = new Float32Array(capacity * STRIDE), surface = new Uint8Array(capacity * 4);
  function grow() {
    capacity *= 2;
    const data = new Float32Array(capacity * STRIDE), paint = new Uint8Array(capacity * 4);
    data.set(vertices); paint.set(surface);
    vertices = data; surface = paint;
  }
  const rotation = new THREE.Matrix4(), angles = new THREE.Euler(0, 0, 0, 'ZYX');
  const origin = new THREE.Vector3(), first = new THREE.Vector3(), second = new THREE.Vector3();
  const faceNormal: XYZ = [0, 0, 0];
  let at: XYZ, coat: Finish, u0 = 0, v0 = 0, du = 0, dv = 0;
  let rough = 0, metal = 0, wear = 0, rim = 0, relief = 0;
  function set(c: Finish, center: XYZ, r = ORIGIN) {
    at = center; coat = c;
    if (r[0] !== angles.x || r[1] !== angles.y || r[2] !== angles.z) {
      rotation.makeRotationFromEuler(angles.set(r[0], r[1], r[2], 'ZYX'));
    }
    // Different cuts of a plank or a sheet should never have the same scars.
    u0 = (center[0] * 2.19 + center[2]) % 1;
    v0 = (center[1] * 3.2 + center[2] * 1.77) % 1;
    const grain = Math.sqrt(c.grain);
    du = 1.83 * grain; dv = 1.83 / grain;
    rough = byte(c.roughness); metal = byte(c.metalness);
    wear = byte(c.wear); rim = byte(c.wear * 2.85); relief = byte(c.relief);
  }
  function vertex(p: XYZ, n: XYZ, u: number, v: number, edge = 0, shade = 1) {
    // The local transform is always a rotation. Write the two triples straight
    // into the stream and pack the finish once per surface instead of per point.
    if (count === capacity) grow();
    const m = rotation.elements, i = count * STRIDE, j = count * 4;
    const ny = m[1] * n[0] + m[5] * n[1] + m[9] * n[2];
    vertices[i] = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + at[0];
    vertices[i + 1] = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + at[1];
    vertices[i + 2] = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + at[2];
    vertices[i + 3] = m[0] * n[0] + m[4] * n[1] + m[8] * n[2];
    vertices[i + 4] = ny;
    vertices[i + 5] = m[2] * n[0] + m[6] * n[1] + m[10] * n[2];
    const { color } = coat;
    const gain = shade * (.91 + .1 * ny + .075 * edge);
    vertices[i + 6] = color.r * gain; vertices[i + 7] = color.g * gain; vertices[i + 8] = color.b * gain;
    vertices[i + 9] = u0 + u * du; vertices[i + 10] = v0 + v * dv;
    surface[j] = rough; surface[j + 1] = metal; surface[j + 2] = edge ? rim : wear; surface[j + 3] = relief;
    return count++;
  }
  function face(a: number, b: number, c: number, d: number) {
    index.push(a, b, d, b, c, d);
  }

  /** For long pieces the smaller faces are end grain. For the other faces the texture
   * runs along the longest side. Bevel corners share normals with their neighbours. */
  function box(size: XYZ, center: XYZ, c: Finish, bevel = 0, turn?: XYZ) {
    set(c, center, turn);
    const h = size.map(a => a * .5), r = Math.min(bevel, ...h) * .97;
    const steps = r > 0 ? 4 : 2;
    const grid = h.map(t => r > 0 ? [-t, -t + r, t - r, t] : [-t, t]);
    const v: XYZ = [0, 0, 0], n: XYZ = [0, 0, 0];
    for (let k = 0; k < 3; k++) for (const sign of [-1, 1]) {
      const a = (k + 1) % 3, b = (k + 2) % 3, alongA = h[a] > h[b];
      for (let j = 0; j < steps; j++) for (let i = 0; i < steps; i++) {
        const u = grid[a][i], w = grid[b][j] * sign;
        const x = r && (!i || i === 3) ? Math.sign(u) : 0;
        const y = r && (!j || j === 3) ? Math.sign(w) : 0;
        const inv = 1 / Math.sqrt(1 + x * x + y * y);
        n[a] = x * inv; n[b] = y * inv; n[k] = sign * inv;
        v[a] = u + (n[a] - x) * r; v[b] = w + (n[b] - y) * r; v[k] = sign * (h[k] - r) + n[k] * r;
        const id = vertex(v, n, alongA ? w : u, alongA ? u : w, x || y ? 1 : 0);
        if (i && j) face(id - steps - 1, id - steps, id, id - 1);
      }
    }
  }

  /** A ring of cast metal, a pulley, cap or bolt. Profiles are [along the axis, radius],
   * from the back to the front, and can double back through a hollow centre. */
  function lathe(profile: [number, number][], center: XYZ, c: Finish, turn?: XYZ, sides = 24) {
    set(c, center, turn);
    let offset = 0;
    const radius = Math.max(...profile.map(p => p[1])), unit = circle(sides);
    for (let j = 1; j < profile.length; j++) {
      const [y0, r0] = profile[j - 1], [y1, r1] = profile[j];
      const dy = y1 - y0, dr = r1 - r0, l = Math.hypot(dy, dr);
      if (l === 0 || !r0 && !r1) continue;
      const edge = dr && dy ? 1 : 0;
      // Flat end caps share the centre and all the radial vertices. Only the
      // curved surface needs a seam where the cylindrical UV wraps around.
      if (!dy && (!r0 || !r1)) {
        const n: XYZ = [0, -Math.sign(dr), 0];
        const mid = vertex([0, y0, 0], n, 0, 0), r = r0 || r1;
        for (let i = 0; i < sides; i++) {
          const x = unit[i][0] * r, z = unit[i][2] * r;
          const a = vertex([x, y0, z], n, x, z), b = i === sides - 1 ? mid + 1 : a + 1;
          if (r0) index.push(a, b, mid); else index.push(mid, b, a);
        }
        offset += l;
        continue;
      }
      // A hard corner really does separate the face normal of a cap from its rim.
      for (let i = 0; i <= sides; i++) {
        const [x, a, z] = unit[i];
        const n: XYZ = [x * dy / l, -dr / l, z * dy / l];
        const va = vertex([x * r0, y0, z * r0], n, dy ? a * radius : x * r0, dy ? offset : z * r0, edge);
        const vb = vertex([x * r1, y1, z * r1], n, dy ? a * radius : x * r1, dy ? offset + l : z * r1, edge);
        if (i && r0) index.push(va - 2, va, vb);
        if (i && r1) index.push(va - 2, vb, vb - 2);
      }
      offset += l;
    }
  }
  function disc(radius: number, length: number, center: XYZ, c: Finish, turn?: XYZ, sides = 12, bevel = 0) {
    const h = length / 2, b = Math.min(h * .77, bevel);
    const profile: [number, number][] = b ? [[-h, 0], [-h, radius - b], [-h + b, radius], [h - b, radius], [h, radius - b], [h, 0]] :
      [[-h, 0], [-h, radius], [h, radius], [h, 0]];
    lathe(profile, center, c, turn, sides);
  }
  function add(shape: THREE.BufferGeometry, center: XYZ, c: Finish, turn: XYZ | undefined, width: number, height: number) {
    set(c, center, turn);
    const a = shape.attributes, p = a.position, n = a.normal, off = count;
    for (let i = 0; i < p.count; i++) vertex([p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)], a.uv.getX(i) * width, a.uv.getY(i) * height);
    if (shape.index) for (const i of shape.index.array) index.push(off + i);
    else for (let i = 0; i < p.count; i++) index.push(off + i);
    shape.dispose();
  }
  function ring(radius: number, thickness: number, center: XYZ, c: Finish, turn?: XYZ, segments = 32, arc = TAU, sides = 8) {
    set(c, center, turn);
    const section = circle(sides), path = circle(segments);
    for (let j = 0; j <= sides; j++) {
      const [sin, angle, cos] = section[j], r = radius + thickness * cos;
      for (let i = 0; i <= segments; i++) {
        const a = i / segments * arc;
        const x = arc === TAU ? path[i][2] : Math.cos(a), y = arc === TAU ? path[i][0] : Math.sin(a);
        const id = vertex([r * x, r * y, thickness * sin], [cos * x, cos * y, sin], a * radius, angle * thickness);
        if (i && j) face(id - segments - 2, id - segments - 1, id, id - 1);
      }
    }
  }
  function pipe(path: XYZ[], r: number, c: Finish, segments = path.length * 3, sides = 8, closed = false) {
    const curve = new THREE.CatmullRomCurve3(path.map(q => new THREE.Vector3(...q)), closed);
    add(new THREE.TubeGeometry(curve, segments, r, sides, closed), ORIGIN, c, undefined, curve.getLength(), TAU * r);
  }
  function quad(a: XYZ, b: XYZ, c: XYZ, d: XYZ, paint: Finish, shade = 1, u = 0, v = 0) {
    set(paint, ORIGIN);
    origin.fromArray(a); first.fromArray(b).sub(origin); second.fromArray(d).sub(origin);
    const n = origin.crossVectors(first, second).normalize().toArray(faceNormal);
    const du = first.length(), dv = second.length();
    face(vertex(a, n, u, v, 0, shade), vertex(b, n, u + du, v, 0, shade),
      vertex(c, n, u + du, v + dv, 0, shade), vertex(d, n, u, v + dv, 0, shade));
  }
  function geometry(coating = true) {
    const g = new THREE.BufferGeometry();
    const stream = new THREE.InterleavedBuffer(vertices.slice(0, count * STRIDE), STRIDE);
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(stream, 3, 0));
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(stream, 3, 3));
    g.setAttribute('color', new THREE.InterleavedBufferAttribute(stream, 3, 6));
    g.setAttribute('uv', new THREE.InterleavedBufferAttribute(stream, 2, 9));
    if (coating) g.setAttribute('coating', new THREE.BufferAttribute(surface.slice(0, count * 4), 4, true));
    g.setIndex(index);
    return g;
  }
  function mesh(name: string) {
    const result = new THREE.Mesh(geometry(), salvageFinish());
    result.name = name;
    result.castShadow = result.receiveShadow = true;
    return result;
  }
  return { box, lathe, disc, ring, pipe, quad, mesh, geometry };
}

export type Kit = ReturnType<typeof kit>;
