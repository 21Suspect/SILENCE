import * as THREE from 'three';
import { surveyHeightAt } from '../../sim/world/world';
import { MOUNTAIN_LAIR } from '../../sim/world/lair';
import { hash, smooth } from '../../sim/world/world-noise';
import { mountainGLSL, mountainLayers } from './mountain-surface';

/** A broken bedding plane, wider on the left where a slab has come away.
 * Follow it back into the hill, then out over the lip and into the uncut
 * rock above. The terrain itself forms the ledge and the floor. */
export function caveGeometry() {
  const {x, level, z, side} = MOUNTAIN_LAIR;
  const vertices: number[] = [], sky: number[] = [];
  let i = 0;
  const random = () => hash(++i + x, z);
  type Point = [number, number, number, number];
  function triangle(...points: [Point, Point, Point]) {
    for (const [u,h,d,a] of points) {
      vertices.push(x + u * side, level + h, z + d);
      sky.push(a);
    }
  }
  const fault = [
    [-7.8,-6],[-8.1,-.8],[-7.6,1.9],[-6.3,2.4],[-6.9,4.7],[-5.7,5.1],[-5.5,6.6],
    [-3,7.9],[-1.3,7.5],[.5,9.7],[2.5,10],[3.3,8.7],[4.4,8.1],[4.9,6.4],[6.5,5.2],
    [6,4.1],[7.5,2.4],[7,1.3],[7.8,-2],[8.6,-7],
  ];
  // Depth, width, height, exposure to the sky. From the dark end wall
  // towards the daylight, then back up the spalled face into the mountain.
  const beds = [
    [24,.78,.85,.009],[14,.78,.82,.014],[8,.96,.93,.033],[4.6,.89,.91,.08],
    [1.4,1,1,.22],[.15,1.05,1.08,.42],[-.35,1.22,1.26,.78],
    [3.6,1.42,1.49,.92],[7.8,1.62,1.67,.97],[13,1.81,1.98,1],[19,1.74,2.12,1],[29,1.82,1.7,.98],
  ];
  let last: Point[] = [];
  for (const [depth, width, height, light] of beds) {
    const ring = fault.map(([a,b], j): Point => {
      const t = smooth(width, 1, 2), top = smooth(b, 1, 8);
      const u = a * width + (random() - .5) * (.8 + t * 2.3);
      const h = b * height + (random() - .5) * (.8 + t * 3.2);
      const d = depth + .14 * a + top * 1.4 + (hash(j, z) - .5) * 1.7 + (random() - .5) * (1.3 + t * 3.7);
      return [u,h,d,light * (.85 + random() * .23)];
    });
    if (last.length) for (let j = 1; j < ring.length; j++) {
      const a = last[j-1], b = last[j], c = ring[j], d = ring[j-1];
      if (random() < .5) { triangle(a,b,c); triangle(c,d,a); }
      else { triangle(b,c,d); triangle(d,a,b); }
    }
    last = ring;
  }
  // Jointed angular slabs crossing the seams, with smaller fallen pieces
  // on the shoulders. All belong to one static draw, sharing the cliff scans.
  const stone = new THREE.IcosahedronGeometry(1, 1), pos = stone.getAttribute('position');
  function slab(u:number, h:number, d:number, w:number, r:number, l:number, shade:number) {
    const seed = random() * 98;
    const point = (j: number): Point => {
      const a = pos.getX(j), b = pos.getY(j), c = pos.getZ(j);
      const scale = 1 + .34 * (hash(a + 13 * c + seed, b + seed) - .5);
      const dx = (a - .21 * b) * scale * w;
      return [u + dx, h + THREE.MathUtils.clamp(b * scale,-.7,.76) * r + .21 * dx, d + c * l * scale + dx * .14, shade * (.85 + .15 * b)];
    };
    for (let j = 0; j < pos.count; j += 3) triangle(point(j),point(j+1),point(j+2));
  }
  for (const sign of [-1,1]) {
    // Anchor the broken corners in the actual shoulder rather than the
    // level of the sill. The hillside drops several metres between blocks.
    for (let j = 0; j < 19; j++) {
      const u = sign * (8.5 + random() * 5.2), d = random() * 12 - (sign < 0 ? 8 : 5);
      const h = surveyHeightAt(x + side * u, z + d) - level;
      const size = .5 + random() * 1.65;
      slab(u, h, d, size, size * (.84 + random() * .8), size * 1.12, .76 + random() * .21);
    }
    for (let j = 0; j < 22; j++) {
      const size = .18 + 1.3 * random() ** 2;
      const u = sign * (4.4 + random() * 3.5), d = random() * 3.8;
      slab(u, surveyHeightAt(x + side * u, z + d) - level, d, size * 1.1, size, size * 1.15, .31 + random() * .42);
    }
  }
  stone.dispose();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('exposure', new THREE.Float32BufferAttribute(sky, 1));
  geometry.computeVertexNormals();
  return geometry;
}

export function createMountainLair(renderer?: THREE.WebGLRenderer) {
  const layers = mountainLayers(renderer);
  const material = new THREE.MeshStandardMaterial({roughness: .93, side: THREE.DoubleSide});
  material.onBeforeCompile = shader => {
    shader.uniforms.uMountainColor = {value: layers.color};
    shader.uniforms.uMountainSurface = {value: layers.surface};
    const varyings = 'varying vec3 vCrag, vFace; varying float vExposure;\n';
    shader.vertexShader = varyings + 'attribute float exposure;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vCrag=position; vFace=normal; vExposure=exposure;');
    shader.fragmentShader = varyings + mountainGLSL + shader.fragmentShader
      .replace('#include <map_fragment>', `
        vec3 rockN=normalize(vFace)*(gl_FrontFacing?1.:-1.);
        Mountain crag=mountainLook(vCrag,rockN,vec4(.59,.17,0.,0.),dFdx(vCrag),dFdy(vCrag));
        diffuseColor.rgb=crag.albedo;`)
      .replace('#include <normal_fragment_maps>', 'normal=normalize(mat3(viewMatrix)*crag.normal);')
      .replace('#include <opaque_fragment>', 'outgoingLight*=vExposure;\n#include <opaque_fragment>');
  };
  const mesh = new THREE.Mesh(caveGeometry(), material);
  mesh.name = 'Mountain hollow';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.layers.enable(2); mesh.layers.enable(3);
  mesh.matrixAutoUpdate = false;
  return mesh;
}
