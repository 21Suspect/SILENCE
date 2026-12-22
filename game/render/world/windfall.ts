import * as THREE from 'three';
import { Parts, random, splinter, tube, v3 } from './tree-parts';

/**
 * What tells a windfall from a sawn log (forest.ts lays them on the scanned trunk): a taper, the stumps of its branches, a
 * root plate torn out of the ground at the butt, or a splintered break at the thin end. The extra pieces are sized in trunk
 * radii and scaled evenly, so no length of log stretches them.
 */
export { windfallOf, type Windfall } from '../../sim/world/windfall-kind';

/** The scanned trunk (lying along x, length 1) thinned from the butt (-x) to the top. */
export function taperedTrunk(source: THREE.BufferGeometry) {
  const geometry = source.clone(), p = geometry.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const t = Math.min(1, Math.max(0, p.getX(i) + .5)), k = 1.18 - .52 * t;
    p.setXYZ(i, p.getX(i), p.getY(i) * k, p.getZ(i) * k);
  }
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  return geometry;
}

/** A branch broken off short: along +y from the trunk's axis, in trunk radii. */
export function stubGeometry() {
  const parts = new Parts(), rnd = random(517);
  const path = (t: number) => v3(.14 * t * t, .5 + 1.5 * t, .06 * Math.sin(t * 4));
  tube(parts, path, t => .26 * (1 + .6 * Math.exp(-t * 7)) * (1 - .35 * t), 7, 4, 0, 0, () => 1);
  splinter(parts, 7, v3(.18, 1, 0).normalize(), rnd, 0, .7, [1.5, 1.3, 1.05]);
  return parts.geometry(false);
}

/** A snapped end: long pale splinters standing out along +x from a disc of radius 1. */
export function breakGeometry() {
  const rnd = random(881), parts = new Parts();
  for (let k = 0; k < 13; k++) {
    const a = k * 2.4 + rnd() * .5, r = Math.sqrt((k + .5) / 13) * .8, y = Math.sin(a) * r, z = Math.cos(a) * r;
    const long = .35 + rnd() * rnd() * 2.2 * (1 - r * .4), from = v3(-.25, y, z), along = v3(long, y * long * .08, z * long * .08);
    tube(parts, t => from.clone().addScaledVector(along, t), t => .25 * (1 - .93 * t), 4, 2, 0, 0, () => 1, 1, 0, [1.55, 1.3, 1]);
  }
  return parts.geometry(false);
}

/** Several geometries as one, a material group each. */
function grouped(parts: readonly THREE.BufferGeometry[]) {
  const out = new THREE.BufferGeometry(), total = parts.reduce((n, g) => n + g.getAttribute('position').count, 0), index: number[] = [];
  for (const name of ['position', 'normal', 'uv', 'color'] as const) {
    const size = parts[0].getAttribute(name).itemSize, array = new Float32Array(total * size);
    let at = 0;
    for (const g of parts) { array.set(g.getAttribute(name).array as Float32Array, at); at += g.getAttribute(name).count * size; }
    out.setAttribute(name, new THREE.BufferAttribute(array, size));
  }
  let first = 0;
  parts.forEach((g, material) => {
    out.addGroup(index.length, g.index!.count, material);
    for (let i = 0; i < g.index!.count; i++) index.push(g.index!.getX(i) + first);
    first += g.getAttribute('position').count;
  });
  out.setIndex(index);
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}

/** A stone held in the earth: a lumpy pebble, `r` across. */
function stone(out: Parts, at: THREE.Vector3, r: number, rnd: () => number) {
  const rings = 4, around = 7, start = out.p.length / 3, tone = .7 + rnd() * .6;
  const lumps = Array.from({ length: (rings + 1) * around }, () => .72 + rnd() * .56), squash = .55 + rnd() * .3;
  for (let j = 0; j <= rings; j++) for (let i = 0; i <= around; i++) {
    const v = j / rings * Math.PI, u = i / around * Math.PI * 2, l = j === 0 || j === rings ? 1 : lumps[j * around + i % around];
    out.p.push(at.x + Math.sin(v) * Math.cos(u) * r * l * squash, at.y + Math.cos(v) * r * l, at.z + Math.sin(v) * Math.sin(u) * r * l);
    out.uv.push(i / around, j / rings); out.c.push(tone, tone * .98, tone * .94); out.root.push(0); out.detail.push(0);
    if (j < rings && i < around) { const n = start + j * (around + 1) + i, m = n + around + 1; out.idx.push(n, n + 1, m, n + 1, m + 1, m); }
  }
}

/** A ragged but unbroken outline: a few slow lobes and a little tooth, per step of angle. */
function ragged(steps: number, rnd: () => number) {
  const phase = [rnd() * 6, rnd() * 6, rnd() * 6];
  return Array.from({ length: steps }, (_, i) => {
    const a = i / steps * Math.PI * 2;
    return .84 + .13 * Math.sin(2 * a + phase[0]) + .09 * Math.sin(5 * a + phase[1]) + .06 * Math.sin(9 * a + phase[2]) + (rnd() - .5) * .08;
  });
}

/** The underside's face (`side` -1) bulges further out than the trunk's (1): how far at `d` of the way to the rim. */
const plateFace = (d: number, side: number) => (side < 0 ? .3 : .2) * (1 - Math.min(1, d) ** 3) + .035;
/** Bark of buried wood: brown with the earth rubbed into it, against the log's own grey-green. */
const BURIED = [.5, .34, .24] as const;

/**
 * An upturned root plate on edge (its face along x), radius about 1 in its plane: a slab of the earth it took with it
 * (group 0, soilMaterial), the stones in it (1) and its roots (2, bark). A shallow-rooted tree tips over with a disc of roots that ran
 * out flat from the stem just under the moss: they lie half sunk in the slab's two faces, wander, fork, and snap a hand's width
 * past its ragged rim, with the fine ones hanging off it. (They were 17 smooth tubes standing out all round like canes.)
 */
export function rootPlateGeometry() {
  const rnd = random(1297), soil = new Parts(), stones = new Parts(), roots = new Parts();
  // Along the root the bark is drawn out four times its width: buried bark is fibrous, and square it repeated in rings.
  roots.barkAspect = 4;
  const around = 40, rings = 6, phase = [rnd() * 6, rnd() * 6, rnd() * 6, rnd() * 6];
  // Roots hold the earth in tongues, with bites torn out between them.
  const edge = Array.from({ length: around }, (_, i) => {
    const a = i / around * Math.PI * 2;
    return .84 + .1 * Math.sin(2 * a + phase[0]) + .09 * Math.sin(5 * a + phase[1]) + .07 * Math.sin(9 * a + phase[2]) - .16 * Math.max(0, Math.sin(3 * a + phase[3])) ** 6 + (rnd() - .5) * .1;
  });
  const rimAt = (a: number) => { const k = ((a / (Math.PI * 2)) % 1 + 1) % 1 * around, i = Math.floor(k); return edge[i % around] * (1 - k + i) + edge[(i + 1) % around] * (k - i); };
  for (const side of [-1, 1]) {
    const start = soil.p.length / 3;
    for (let r = 0; r <= rings; r++) for (let i = 0; i <= around; i++) {
      const s = r / rings, a = i / around * Math.PI * 2, d = s * edge[i % around];
      const lump = r < rings && r > 0 ? (rnd() - .5) * .12 * Math.min(1, r / 2) : 0;
      soil.p.push(side * plateFace(s, side) + lump, Math.sin(a) * d, Math.cos(a) * d);
      soil.uv.push(Math.cos(a) * d, Math.sin(a) * d); soil.c.push(1, 1, 1); soil.root.push(0); soil.detail.push(0);
      // Smooth round the seam of the outline and across the hub, where many corners share a point.
      if (i === around) soil.seams.push(start + r * (around + 1), start + r * (around + 1) + around);
      if (r === 0) soil.weld.push([start + i, side, 0, 0, 1]);
      if (r < rings && i < around) {
        const n = start + r * (around + 1) + i, m = n + around + 1;
        if (side > 0) soil.idx.push(n, n + 1, m, n + 1, m + 1, m); else soil.idx.push(n, m, n + 1, n + 1, m, m + 1);
      }
    }
  }
  for (let k = 0; k < 12; k++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * .72, side = k < 8 ? -1 : 1, size = .02 + rnd() * rnd() * .075;
    stone(stones, v3(side * (plateFace(d, side) - size * .25), Math.sin(a) * d, Math.cos(a) * d), size, rnd);
  }
  /** A root on one face from `d0` out at angle `a`, thick as `r0`, to `past` beyond the rim; returns where it runs, for its forks. */
  const root = (side: number, a: number, d0: number, r0: number, past: number, wander: number, sides: number, steps: number) => {
    const w = [rnd() * 6, rnd() * 6], end = rimAt(a) + past, droop = .25 + rnd() * .5, sag = .1 + rnd() * .5, away = rnd() * .5 - .1;
    const angle = (t: number) => a + wander * t * (Math.sin(t * 3.6 + w[0]) - Math.sin(w[0]) + .16 * Math.sin(t * 7.5 + w[1]) - .16 * Math.sin(w[1]));
    const thick = (t: number) => r0 * (1 - .74 * t ** .8) * (1 + .1 * Math.sin(t * 9 + w[0]));
    const at = (t: number) => {
      const d = d0 + (end - d0) * t, th = angle(t), rim = rimAt(th), out = Math.max(0, d - rim), c = Math.cos(th), sn = Math.sin(th);
      // Two thirds sunk near the stem, riding up out of the soil towards the rim; past it, free and drooping.
      const x = plateFace(d / rim, side) - thick(t) * (.45 - .5 * t) + out * away;
      return v3(side * x, sn * d - out * droop * (.5 + out * 2) - out * sag * .4, c * d);
    };
    tube(roots, at, thick, sides, steps, 0, 0, t => .82 + .18 * Math.sin(t * 13 + w[1]), 1, rnd(), BURIED);
    splinter(roots, sides, at(1).sub(at(.94)).normalize(), rnd, 0, .9, [1.15, .86, .6]);
    return { angle, thick, d: (t: number) => d0 + (end - d0) * t };
  };
  for (const [side, count, big] of [[-1, 11, .085], [1, 7, .1]] as const) for (let k = 0; k < count; k++) {
    const a = (k + rnd() * .7) / count * Math.PI * 2, r0 = big * (.55 + .75 * rnd());
    const main = root(side, a, side < 0 ? .05 + rnd() * .12 : .16, r0, .02 + rnd() * rnd() * .34, .3, 6, 7);
    if (rnd() < .75) {
      const t = .32 + rnd() * .3;
      root(side, main.angle(t) + (rnd() < .5 ? -1 : 1) * (.12 + rnd() * .22), main.d(t) - .03, main.thick(t) * .72, .02 + rnd() * .22, .22, 4, 5);
    }
  }
  // Fine roots: matted over the faces and hanging off the rim, each its own length and curl.
  for (let k = 0; k < 40; k++) {
    const a = rnd() * Math.PI * 2, d = rimAt(a) * (k < 26 ? .86 + rnd() * .14 : .3 + rnd() * .5), side = rnd() < .65 ? -1 : 1, long = .1 + rnd() * rnd() * .42, curl = (rnd() - .5) * .5;
    const from = v3(side * plateFace(d / rimAt(a), side) * .96, Math.sin(a) * d, Math.cos(a) * d), lean = side * (.03 + rnd() * .14), r = .004 + rnd() * .006;
    tube(roots, t => v3(from.x + lean * Math.sin(t * 2.2), from.y + Math.sin(a) * long * .35 * t - long * t * t, from.z + (Math.cos(a) * .4 + curl * t) * long * t), t => r * (1 - .75 * t), 3, 3, 0, 0, () => 1, 1, 0, BURIED);
  }
  return grouped([soil.geometry(false), stones.geometry(false), roots.geometry(false)]);
}

/**
 * Where a plate tore out: a patch of bare earth lying on the ground, radius about 1 (group 0, soilMaterial; 1 stones), its
 * rim heaped with spoil so the middle reads as a hollow, its edge tucked under the ground.
 */
export function pitGeometry() {
  const rnd = random(2203), soil = new Parts(), stones = new Parts();
  const around = 40, profile: readonly (readonly [number, number])[] = [[0, .012], [.3, .016], [.55, .04], [.74, .13], [.9, .1], [1.05, .035], [1.22, -.06]];
  const edge = ragged(around, rnd);
  for (let r = 0; r < profile.length; r++) for (let i = 0; i <= around; i++) {
    const a = i / around * Math.PI * 2, [d, h] = profile[r], reach = d * edge[i % around] * (r > 2 ? .92 + rnd() * .16 : 1), heap = r > 1 && r < 5 ? .55 + rnd() * .9 : 1;
    soil.p.push(Math.cos(a) * reach, h * heap, Math.sin(a) * reach);
    soil.uv.push(Math.cos(a) * reach, Math.sin(a) * reach); soil.c.push(1, 1, 1); soil.root.push(0); soil.detail.push(0);
    if (r < profile.length - 1 && i < around) { const n = r * (around + 1) + i, m = n + around + 1; soil.idx.push(n, n + 1, m, n + 1, m + 1, m); }
  }
  // Clods and stones thrown about, the thickest on the heaped rim.
  for (let k = 0; k < 22; k++) {
    const a = rnd() * Math.PI * 2, d = .25 + rnd() * .85, size = .022 + rnd() * rnd() * .075;
    stone(stones, v3(Math.cos(a) * d, size * .25 + (d > .6 && d < .95 ? .08 : 0), Math.sin(a) * d), size, rnd);
  }
  return grouped([soil.geometry(false), stones.geometry(false)]);
}

/**
 * A stem torn off by the wind, radius 1 at the foot and about 1 tall: bark outside (group 0), and a crown of splinters that
 * taper to nothing, each its own height and a little curved, pale wood on their inner faces and across the break (1).
 */
export function tornStumpGeometry() {
  const rnd = random(3301), bark = new Parts(), wood = new Parts();
  const around = 16, shoulder = .5;
  const wave = Array.from({ length: around }, () => .9 + rnd() * .2), lift = Array.from({ length: around }, () => (rnd() - .5) * .1);
  const radiusAt = (y: number, i: number) => wave[i % around] * (1 - .08 * y + .34 * Math.exp(-Math.max(0, y) * 9) * (1 + .5 * Math.sin(i * 2.4)));
  const rows = [-.08, 0, .07, .18, .34, shoulder];
  const vertex = (out: Parts, angle: number, r: number, y: number, u: number, v: number, tone: number) => {
    out.p.push(Math.cos(angle) * r, y, Math.sin(angle) * r); out.uv.push(u, v); out.c.push(tone, tone, tone); out.root.push(0); out.detail.push(0);
  };
  for (let j = 0; j < rows.length; j++) for (let i = 0; i <= around; i++) {
    const y = j === rows.length - 1 ? rows[j] + lift[i % around] : rows[j];
    vertex(bark, i / around * Math.PI * 2, radiusAt(rows[j], i), y, i / around * 4, y * 1.4, 1);
    if (j < rows.length - 1 && i < around) { const n = j * (around + 1) + i, m = n + around + 1; bark.idx.push(n, m, n + 1, n + 1, m, m + 1); }
  }
  // The break across: a rough floor of torn wood a little below the shoulder.
  const floor = wood.p.length / 3;
  for (let i = 0; i <= around; i++) vertex(wood, i / around * Math.PI * 2, radiusAt(shoulder, i) * .97, shoulder + lift[i % around], i / around * 3, 0, .9);
  vertex(wood, 0, 0, shoulder - .06, 1.5, 1, .9);
  wood.c.splice(-3, 3, .72, .52, .4);
  for (let i = 0; i < around; i++) wood.idx.push(floor + i, floor + around + 1, floor + i + 1);
  // Splinters standing on the rim, and a few inside it.
  for (let k = 0; k < 24; k++) {
    const i = k < around ? k : Math.floor(rnd() * around), inside = k < around ? 1 : .35 + rnd() * .45;
    const step = Math.PI * 2 / around, a = i * step, base = shoulder + lift[i] - .02;
    const long = k % 5 === 0 ? .2 + rnd() * .12 : .05 + rnd() * rnd() * .18, bend = (rnd() - .35) * .24, skew = (rnd() - .5) * step * 1.4;
    const broad = .28 + rnd() * .62, pale = .65 + rnd() * .5;
    const r0 = radiusAt(shoulder, i) * inside;
    for (const [out, depth, tone] of [[bark, 0, 1], [wood, .11, pale]] as const) {
      const start = out.p.length / 3;
      for (let s = 0; s <= 3; s++) {
        const t = s / 3, width = step * broad * (1 - t) ** 1.1, at = a + step / 2 + skew * t;
        const r = (r0 - depth * (1 - t) - .04 * t) + bend * t * t, y = base + long * t;
        const shade = depth === 0 ? tone : tone * (.72 + .45 * t);
        vertex(out, at - width, r, y, (i - .5) / around * 4, y * 1.4, shade);
        vertex(out, at + width, r, y, (i + .5) / around * 4, y * 1.4, shade);
      }
      for (let s = 0; s < 3; s++) {
        const n = start + s * 2;
        // The bark faces out, the wood in toward the heart.
        if (depth === 0) out.idx.push(n, n + 2, n + 1, n + 1, n + 2, n + 3); else out.idx.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
      }
    }
  }
  return grouped([bark.geometry(false), wood.geometry(false)]);
}

/** Fresh-broken wood: pale straw, matt, its fibres from the log's own normal map. */
export function paleWoodMaterial(fibres: THREE.Texture | null) {
  const material = new THREE.MeshStandardMaterial({ color: new THREE.Color(.25, .17, .092), normalMap: fibres, roughness: .85, vertexColors: true, side: THREE.DoubleSide });
  material.name = 'Torn wood';
  return material;
}

/** Stones in the torn earth. */
export function stoneMaterial() {
  const material = new THREE.MeshStandardMaterial({ color: new THREE.Color(.095, .082, .066), roughness: .9, vertexColors: true });
  material.name = 'Plate stones';
  return material;
}

/**
 * The earth a root plate carries: crumbly brown soil with pale grit and fine roots' flecks, moss where it faces the sky,
 * its relief a perturbed normal. All from noise over the world's own positions: no texture, no painted shade.
 */
export function soilMaterial() {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .97, metalness: 0, side: THREE.DoubleSide });
  material.name = 'Torn earth';
  material.onBeforeCompile = shader => {
    shader.vertexShader = `varying vec3 vSoilAt;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      {vec4 soilAt=vec4(transformed,1.);
      #ifdef USE_INSTANCING
        soilAt=instanceMatrix*soilAt;
      #endif
      vSoilAt=(modelMatrix*soilAt).xyz;}`);
    shader.fragmentShader = `varying vec3 vSoilAt;
      float soilHash(vec3 p){p=fract(p*.3183099+vec3(.1,.17,.13));p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
      float soilNoise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
        return mix(mix(mix(soilHash(i),soilHash(i+vec3(1,0,0)),f.x),mix(soilHash(i+vec3(0,1,0)),soilHash(i+vec3(1,1,0)),f.x),f.y),
          mix(mix(soilHash(i+vec3(0,0,1)),soilHash(i+vec3(1,0,1)),f.x),mix(soilHash(i+vec3(0,1,1)),soilHash(i+vec3(1,1,1)),f.x),f.y),f.z);}
      ${shader.fragmentShader}`
      .replace('#include <map_fragment>', `
        {vec3 p=vSoilAt;float a=soilNoise(p*6.),b=soilNoise(p*21.),c=soilNoise(p*67.);
        vec3 soil=mix(vec3(.05,.034,.021),vec3(.135,.096,.06),smoothstep(.3,.72,a*.55+b*.45))*(.6+.8*c);
        // Grit, here and there: over the whole face it was a pattern of pale dots.
        soil=mix(soil,vec3(.16,.128,.088),smoothstep(.8,.9,soilNoise(p*47.+3.))*smoothstep(.5,.7,soilNoise(p*4.+11.)));
        diffuseColor.rgb=soil;}`)
      .replace('#include <normal_fragment_maps>', `
        {vec3 p=vSoilAt*19.;float h=soilNoise(p);
        vec3 slope=vec3(soilNoise(p+vec3(.3,0.,0.))-h,soilNoise(p+vec3(0.,.3,0.))-h,soilNoise(p+vec3(0.,0.,.3))-h);
        normal=normalize(normal-(viewMatrix*vec4(slope,0.)).xyz*1.7);
        // Moss is creeping back over what faces up, in patches.
        float upward=inverseTransformDirection(normal,viewMatrix).y;
        float moss=smoothstep(.55,.95,upward+(soilNoise(vSoilAt*5.)-.5)*.8)*smoothstep(.52,.7,soilNoise(vSoilAt*2.3+7.));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.045,.066,.014)*(.5+1.1*soilNoise(vSoilAt*90.)),moss);}`);
  };
  material.customProgramCacheKey = () => 'silence-torn-earth-v4';
  return material;
}
