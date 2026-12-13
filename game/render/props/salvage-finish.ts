import * as THREE from 'three';

/** Local material properties packed into the vertex buffer so painted castings, brass fasteners
 * and soft goods can share a draw. The same field kit has to look right both at sea and in hand. */
export function finish(rgb: number, roughness = .61, metalness = .09, wear = .16, relief = .37, grain = 1) {
  return { color: new THREE.Color(rgb), roughness, metalness, wear, relief, grain };
}
export type Finish = ReturnType<typeof finish>;

export const IRON = finish(0x474945, .59, .66, .22),
  STEEL = finish(0x989687, .39, .76, .12, .21),
  RUST = finish(0x834326, .84, .21, .22, .89),
  BRASS = finish(0xc59758, .38, .77, .12, .27),
  OCHRE = finish(0xd05d20, .58, .08, .18),
  SIGNAL = finish(0xad3821, .52, .11, .15),
  IVORY = finish(0xdccfac, .68, .06, .2),
  DIAL = finish(0xe4dbba, .4, .04, .024, .065),
  BLACK = finish(0x201e1c, .76, .02, 0, .32),
  SABLE = finish(0x171813, .92, .01, 0, .2),
  ROPE = finish(0xb39363, .95, .01, 0, .95, 2.4),
  OAK = finish(0x876142, .81, .02, 0, .79, 6);

/** One 64 KiB seamless field for all pieces. RG carries surface slopes, B the slower
 * corrosion pattern and A the grit. Weathering stays on the moving part in its own UVs. */
function makePatina() {
  const size = 128, count = size * size, pixels = new Uint8Array(count * 4);
  let seed = 0x7d9137;
  const rand = () => {
    seed = Math.imul(1664525, seed) + 1013904223 >>> 0;
    return seed / 4294967296 - .5;
  };
  const mask = new Float32Array(count), grit = new Float32Array(count);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (const [grid, amount] of [[4, .45], [8, .39], [16, .34], [32, .3], [64, .25]]) {
    const field = Float32Array.from({ length: grid * grid }, rand);
    for (let y = 0; y < size; y++) {
      const v = y * grid / size, j = Math.floor(v), t = smooth(v - j);
      const above = j * grid, below = (j + 1) % grid * grid;
      for (let x = 0; x < size; x++) {
        const u = x * grid / size, i = Math.floor(u), s = smooth(u - i), k = (i + 1) % grid;
        const a = field[above + i] * (1 - s) + field[above + k] * s;
        const b = field[below + i] * (1 - s) + field[below + k] * s;
        mask[y * size + x] += (a + (b - a) * t) * amount;
      }
    }
  }
  for (let i = 0; i < count; i++) grit[i] = mask[i] * .61 + rand() * .52;
  const byte = (value: number) => Math.round(THREE.MathUtils.clamp(.5 + value, 0, 1) * 255);
  for (let i = 0; i < count; i++) {
    const x = i % size;
    const dx = grit[i + (x ? -1 : size - 1)] - grit[i + (x < size - 1 ? 1 : 1 - size)];
    const dy = grit[(i + count - size) % count] - grit[(i + size) % count];
    pixels[4 * i] = byte(dx * .47); pixels[4 * i + 1] = byte(dy * .47);
    pixels[4 * i + 2] = byte(mask[i]); pixels[4 * i + 3] = byte(grit[i] * 1.35);
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.name = 'Survey hardware • patina';
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter; map.magFilter = THREE.LinearFilter;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.needsUpdate = true;
  return map;
}

let patina: THREE.DataTexture | undefined, references = 0;
export function salvageFinish() {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, normalMap: patina ??= makePatina() });
  material.name = 'Survey hardware';
  references++;
  function release() {
    material.removeEventListener('dispose', release);
    if (--references === 0) { patina?.dispose(); patina = undefined; }
  }
  material.addEventListener('dispose', release);
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute vec4 coating; varying vec4 vCoat;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vCoat = coating;');
    shader.fragmentShader = 'varying vec4 vCoat;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        vec4 patina = texture2D(normalMap, vNormalMapUv);
        // A second scale of the same field keeps carried pieces sharp at arm's length.
        vec4 fine = texture2D(normalMap, vNormalMapUv * 4.77 + vec2(.37, .82));
        float pit = .67 * patina.b + .24 * patina.a + .09 * fine.a;
        float chip = smoothstep(.88, 1.02, pit + vCoat.b) * min(1., 9. * vCoat.b);
        vec3 oxide = mix(vec3(.047, .019, .008), vec3(.24, .175, .104), patina.a * patina.a);
        float stain = min(.39, .074 + vCoat.a);
        diffuseColor.rgb = mix(diffuseColor.rgb, oxide, chip) * (1. + stain * (1. - patina.b - patina.a + .41 * (.5 - fine.a)));
      `)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vCoat.r + (pit - .5) * .32 + chip * .1, .22, 1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(vCoat.g, .24, chip);')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(tbn * vec3((patina.xy * 1.63 + fine.xy * .72 - 1.175) * vCoat.a, 1.));');
  };
  material.customProgramCacheKey = () => 'silence-survey-patina-2';
  return material;
}
