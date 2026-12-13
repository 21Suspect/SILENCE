import * as THREE from 'three';
import { kit, FACE, SIDE, TAU, type Kit, type XYZ } from './salvage-kit';
import { BLACK, BRASS, IRON, IVORY, OAK, OCHRE, ROPE, RUST, SABLE, SIGNAL, STEEL, finish } from './salvage-finish';

const HULL = finish(0x36554f, .52, .11, .23), WET = finish(0x203a33, .29, .17, .15, .29);
const INNER = finish(0x79877a), OUTBOARD = finish(0xb64320, .43, .14, .15, .29);
const BENCH = finish(0xa17a50, .79, .01, 0, .63, 8), JET = finish(0x252928, .48, .36);
const RING = finish(0xd56224, .69, .03, .065), BINDING = finish(0xe4dab3, .71, .05, .09);
const GOUGE = finish(0xd4a15f, .8, .03, .02, .38);

function lifeRing(k: Kit, center: XYZ, r: number, lying = false) {
  const t = r * .24, [x, y, z] = center;
  k.ring(r, t, center, RING, lying ? FACE : undefined, 44, TAU, 12);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + .75;
    k.ring(r, t + .003, center, BINDING, lying ? [Math.PI / 2, .19 - a, 0] : [0, 0, a - .19], 6, .38, 12);
    for (const angle of [a - .19, a + .19]) {
      const u = r * Math.cos(angle), v = r * Math.sin(angle);
      k.disc(t + .003, .007, lying ? [x + u, y, z + v] : [x + u, y + v, z],
        BINDING, lying ? [Math.PI / 2, -angle, 0] : [0, 0, angle]);
    }
    // Grab line tied at the four canvas bindings, with a little slack between them.
    const path: XYZ[] = [];
    for (let j = 0; j <= 4; j++) {
      const angle = a + j * Math.PI / 8;
      const radius = r + t * (.89 + .72 * Math.sin(j * Math.PI / 4));
      const u = radius * Math.cos(angle), v = radius * Math.sin(angle);
      path.push(lying ? [x + u, y - .012, z + v] : [x + u, y + v - .019, z]);
    }
    k.pipe(path, .008, ROPE, 10, 5);
  }
}

/** Creosoted pilings with a tide mark, a rescue buoy on the tall one and a tyre fender on the low one. */
export function launchPost(long: boolean) {
  const k = kit(), { box, disc, lathe, pipe, ring } = k;
  const h = long ? 2.45 : .95;
  const tar = finish(0x47372c, .58, .02, 0, .97, 6);
  lathe([[-.52, .114], [.26, .109], [h, .098], [h, 0]], [0, 0, 0], OAK, undefined, 20);
  lathe([[-.52, .116], [.21, .111], [.31, .11], [.34, .108]], [0, 0, 0], tar, undefined, 20);
  for (const y of [h - .085, h - .315]) disc(.105, .086, [0, y, 0], BINDING, undefined, 20);
  disc(.105, .144, [0, h - .2, 0], OCHRE, undefined, 20);
  disc(.111, .046, [0, h, 0], IRON, undefined, 20, .006);
  disc(.059, .01, [0, h + .023, 0], RUST, undefined, 12);
  const coil: XYZ[] = [];
  for (let i = 0; i < 49; i++) {
    const a = i * TAU / 12;
    coil.push([.118 * Math.sin(a), .419 + i * .0024, .118 * Math.cos(a)]);
  }
  pipe([[-.072, .243, .107], [-.083, .32, .114], ...coil, [.071, .54, .118], [.113, .476, .074], [.104, .337, .077]], .014, ROPE, 90, 7);
  if (long) {
    // The upper return of the bracket catches the inside of the ring.
    lifeRing(k, [0, 1.49, .174], .274);
    box([.13, .52, .045], [0, 1.49, .11], IRON, .004);
    box([.138, .03, .132], [0, 1.68, .169], STEEL, .004);
    for (const y of [1.315, 1.618]) disc(.016, .018, [0, y, .137], BRASS, FACE, 6);
    ring(.053, .012, [0, 1.026, .14], IRON, [0, Math.PI / 2, 0], 24);
  } else {
    lathe([[-.062, .178], [-.075, .216], [-.061, .272], [-.048, .284], [.048, .284], [.061, .272],
      [.075, .216], [.062, .178], [.046, .178], [-.046, .178], [-.062, .178]], [0, .317, .175], BLACK, FACE, 36);
    for (const dz of [-.074, .074]) ring(.224, .007, [0, .317, .175 + dz], JET);
    ring(.088, .014, [0, .522, .155], ROPE, [0, Math.PI / 2, 0]);
  }
  return k.mesh('Strand • mooring post');
}

export const PATCH_AT: XYZ = [.413, .263, 1.878];
export const CORD_AT: XYZ = [0, .711, 2.243];
const CLEAT: XYZ = [-.599, .503, 1.852];

/** One draped line, pinned to a turn around the fender post. The eye follows the
 * rolling transom until the crew lifts it clear and slips it into the wash. */
export function sternLine(boat: THREE.Mesh, post: THREE.Mesh) {
  const k = kit(), length = 1.7;
  k.pipe([[0, 0, 0], [0, -.171, .42], [0, -.239, .84], [0, -.183, 1.27], [0, 0, length - .036]], .013, ROPE, 16, 7);
  k.ring(.043, .012, [0, 0, length], ROPE, FACE, 20, TAU, 7);
  const mesh = k.mesh('Survey launch • stern line');
  mesh.position.set(.059, .489, -.102).applyQuaternion(post.quaternion).add(post.position);
  const eye = new THREE.Vector3(), aim = new THREE.Matrix4();
  const loose = boat.position.clone().add(new THREE.Vector3(-.751, .008, 1.798));
  function update(slack: number) {
    eye.set(...CLEAT).applyQuaternion(boat.quaternion).add(boat.position);
    const lift = THREE.MathUtils.smoothstep(slack, 0, .62), fall = THREE.MathUtils.smoothstep(slack, .3, 1);
    eye.x += (loose.x - eye.x) * lift; eye.z += (loose.z - eye.z) * lift;
    eye.y += (loose.y - eye.y) * fall + .096 * Math.sin(slack * Math.PI);
    mesh.quaternion.setFromRotationMatrix(aim.lookAt(eye, mesh.position, mesh.up));
    mesh.scale.z = eye.distanceTo(mesh.position) / length;
  }
  update(0);
  return { mesh, update };
}

/** The transom has a scraped split. Its dark core and exposed edges fit entirely under
 * the replacement plate, so placing the patch really does hide the damage. */
function split(k: Kit) {
  const [x, y, z] = PATCH_AT;
  const cuts = [[-.125, -.049, .003], [-.092, -.018, .013], [-.078, -.021, .021], [-.034, -.004, .022],
    [-.021, -.009, .029], [.011, .012, .038], [.038, .013, .018], [.051, .027, .023], [.086, .022, .01], [.124, .064, .001]];
  for (const [depth, width, c] of [[.0006, 1.28, GOUGE], [.0016, .69, SABLE]] as const) {
    const lip = (q: number[], direction: number): XYZ => [x + q[0], y + q[1] + q[2] * direction * width, z + depth];
    for (let i = 1; i < cuts.length; i++) {
      const a = cuts[i - 1], b = cuts[i];
      k.quad(lip(a, -1), lip(b, -1), lip(b, 1), lip(a, 1), c);
    }
  }
  for (const dx of [-.121, .121]) for (const dy of [-.066, .066]) k.disc(.011, .004, [x + dx, y + dy, z], BRASS, FACE, 8);
}

function outboard(k: Kit) {
  const { box, disc, pipe } = k;
  box([.173, .492, .182], [0, .205, 1.995], JET, .023);
  box([.104, .202, .138], [0, .004, 2.003], JET, .031);
  box([.217, .017, .273], [0, -.043, 2.024], IRON, .006);
  k.lathe([[-.109, 0], [-.043, .048], [.084, .048], [.096, .039], [.096, 0]], [0, -.117, 2.012], JET, FACE, 14);
  disc(.026, .061, [0, -.117, 2.131], STEEL, FACE, 10);
  for (let i = 0; i < 3; i++) {
    const a = i * TAU / 3;
    box([.038, .054, .012], [Math.sin(a) * .046, -.117 + Math.cos(a) * .046, 2.137], STEEL, .005, [.29, 0, -a]);
  }
  for (const s of [-1, 1]) {
    box([.048, .24, .19], [s * .163, .359, 1.873], STEEL, .011);
    disc(.032, .046, [s * .163, .351, 1.98], BLACK, FACE, 12, .005);
    disc(.014, .014, [s * .163, .351, 2.006], BRASS, FACE, 6);
  }
  // Curved cowling with a cooling grille, a cream pinstripe and a recessed pull guide.
  box([.42, .143, .395], [0, .5, 2.01], JET, .065);
  box([.474, .367, .431], [0, .685, 2.01], OUTBOARD, .082);
  box([.479, .058, .437], [0, .597, 2.01], IVORY, .023);
  box([.482, .019, .439], [0, .558, 2.01], BLACK, .008);
  box([.376, .045, .333], [0, .866, 2.008], JET, .021);
  box([.32, .026, .26], [0, .89, 2.005], OUTBOARD, .012);
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) {
    box([.007, .071, .024], [s * .237, .711, 1.915 + .044 * i], BLACK, .003, [-.23, 0, 0]);
  }
  box([.218, .123, .016], [0, .71, 2.225], JET, .007);
  disc(.04, .024, [0, .711, 2.233], STEEL, FACE, 20, .005);
  disc(.023, .009, [0, .711, 2.245], SABLE, FACE, 16);
  disc(.037, .033, [.141, .74, 2.219], IRON, FACE, 14, .004);
  for (const x of [-.071, .071]) disc(.011, .009, [x, .71, 2.234], BRASS, FACE, 6);
  box([.064, .069, .478], [-.138, .574, 1.603], JET, .021, [.18, 0, 0]);
  disc(.042, .19, [-.14, .625, 1.326], BLACK, [Math.PI / 2 + .18, 0, 0], 14, .011);
  pipe([[.154, .566, 1.839], [.26, .532, 1.735], [.258, .169, 1.66], [.23, .097, 1.36], [.289, .143, .95]], .011, BLACK, 22);
}

function hull(k: Kit) {
  // The station line follows the rising sheer of a shallow-V aluminium workboat.
  // Local -Z is forward. From the keel, up the outside, over the rubber rail and
  // down the inner skin to the sole. Both halves wind outward, including the floor.
  const stations = [[1.87, .698, .463], [1.08, .794, .445], [.2, .854, .449], [-.73, .82, .47],
    [-1.22, .749, .503], [-1.68, .618, .572], [-2.08, .375, .663], [-2.304, .154, .706], [-2.42, .024, .743]];
  const line = new THREE.CatmullRomCurve3(stations.map(s => new THREE.Vector3(...s))).getPoints(28);
  const shade = [WET, WET, HULL, HULL, IVORY, OCHRE, INNER, BLACK, IRON, INNER, INNER, IRON];
  for (const side of [-1, 1]) {
    const section = ({ x: z, y: w, z: h }: THREE.Vector3) => {
      const row = [[0, -.289], [.737, -.12], [.83, .067], [.874, .092], [.969, h - .141], [.98, h - .107],
        [.994, h - .078], [1, h - .043], [1, h - .01], [.964, h + .014], [.905, h], [.768, .073], [0, .073]];
      return row.map(([t, y]): XYZ => [t * w * side, y, z]);
    };
    let u = 0;
    for (let i = 1; i < line.length; i++) {
      const a = section(line[i - 1]), b = section(line[i]);
      for (let j = 0; j < shade.length; j++) {
        const gain = j >= 10 ? .73 : 1;
        if (side > 0) k.quad(a[j], b[j], b[j + 1], a[j + 1], shade[j], gain, u, j * .12);
        else k.quad(a[j + 1], b[j + 1], b[j], a[j], shade[j], gain, u, j * .12);
      }
      u += line[i].distanceTo(line[i - 1]);
    }
    for (const [z, w, h] of stations.slice(1, -3)) {
      k.box([.046, h - .075, .056], [w * side * .831, (h + .062) / 2, z], INNER, .007, [0, 0, -side * .284]);
      k.disc(.021, .014, [w * side * .943, h + .009, z], STEEL, undefined, 8);
    }
  }
  // The cut of the foredeck follows the same rising sheer as the hull.
  const underCleat = line.filter(p => p.x < -1.77);
  for (let i = 0; i < underCleat.length; i++) {
    const { x: z, y: w, z: h } = underCleat[i];
    if (!i) k.box([1.807 * w, .054, .031], [0, h - .094, z], IRON, .006);
    else {
      const { x: lastZ, y: lastW, z: lastH } = underCleat[i - 1];
      k.quad([-.902 * lastW, lastH - .072, lastZ], [.902 * lastW, lastH - .072, lastZ],
        [.902 * w, h - .072, z], [-.902 * w, h - .072, z], INNER);
    }
  }
  k.box([.052, .989, .079], [0, .227, -2.396], IRON, .018);
  k.box([1.373, .646, .08], [0, .142, 1.838], HULL, .009);
  k.box([1.4, .038, .092], [0, .458, 1.837], IRON, .012);
  for (const x of [-.018, .018]) k.disc(.012, .057, [CLEAT[0] + x, .495, CLEAT[2]], IRON, undefined, 10);
  k.box([.118, .018, .033], [CLEAT[0], .525, CLEAT[2]], STEEL, .006);
  k.box([1.356, .025, .014], [0, .391, 1.878], IVORY);
  // The surviving launch number is stencilled on the port side of the transom.
  for (const y of [.154, .324]) k.box([.106, .024, .002], [-.491, y, 1.8785], IVORY);
  for (const x of [-.532, -.45]) k.box([.024, .147, .002], [x, .239, 1.8785], IVORY);
  k.box([.109, .024, .002], [-.348, .324, 1.8785], IVORY);
  k.box([.025, .175, .002], [-.339, .232, 1.8785], IVORY, 0, [0, 0, -.379]);
  for (const side of [-1, 1]) {
    k.box([.081, .381, .093], [side * .645, .26, 1.841], IRON, .006);
    for (const y of [.137, .39]) k.disc(.012, .012, [side * .645, y, 1.89], STEEL, FACE, 6);
  }
  split(k);
}

function deck(k: Kit) {
  const { box, disc, pipe } = k;
  // Floor boards cut shorter at the sides, rising over the narrowing bow.
  for (let j = -4; j <= 4; j++) {
    const length = 3.64 - Math.abs(j) ** 2 * .027;
    box([.112, .027, length], [j * .119, .084, 1.763 - length / 2], j % 3 === 0 ? OAK : BENCH, .004);
  }
  for (const [z, w] of [[1.24, 1.395], [-.35, 1.51], [-1.26, 1.266]]) {
    for (const side of [-1, 1]) {
      box([.069, .25, .261], [side * w * .356, .201, z], IRON, .009);
      box([w, .063, .139], [0, .334, z + side * .073], BENCH, .005);
      for (const sign of [-1, 1]) disc(.011, .006, [sign * w * .356, .366, z + side * .073], STEEL, undefined, 6);
    }
  }
  // A pair of clipped oars along the port side, and the portable tank in the stern.
  for (const [x, y] of [[-.507, .414], [-.424, .423]]) {
    disc(.023, 2.693, [x, y, -.015], BENCH, FACE, 10, .003);
    box([.076, .031, .477], [x, y, -1.499], BENCH, .014);
    disc(.026, .176, [x, y, 1.315], BLACK, FACE, 10);
    disc(.027, .137, [x, y, .34], IRON, FACE, 10);
  }
  for (const z of [1.186, -.355, -1.242]) box([.192, .042, .078], [-.466, .382, z], BLACK, .009);
  box([.35, .218, .358], [.297, .2, .829], SIGNAL, .03);
  disc(.042, .048, [.403, .318, .739], BLACK, undefined, 16);
  pipe([[.223, .306, .822], [.224, .337, .821], [.372, .337, .821], [.374, .304, .822]], .014, BLACK, 12);
  lifeRing(k, [.157, .412, -1.24], .209, true);
  // A coil of line on the sole and a belaying cleat on the bow.
  for (let i = 0; i < 4; i++) k.ring(.104 + .014 * i, .008, [-.203, .105, .557], ROPE, FACE, 22, TAU, 6);
  pipe([[-.18, .109, .41], [-.082, .109, .336], [-.031, .111, .271], [.057, .109, .358]], .008, ROPE, 11);
  for (const x of [-.039, .039]) disc(.021, .062, [x, .59, -1.99], IRON);
  box([.193, .033, .045], [0, .631, -1.99], STEEL, .012);
}

export function skiffModel() {
  const k = kit();
  hull(k); deck(k); outboard(k);
  return k.mesh('Survey launch • north strand');
}

/** The packaged rope becomes a pull grip. The attachment point is the centre of its ferrule. */
export function starterGrip() {
  const { box, disc, mesh } = kit();
  disc(.018, .052, [0, 0, .023], SIGNAL, FACE, 14, .004);
  box([.182, .043, .048], [0, 0, .057], BLACK, .014);
  for (const s of [-1, 1]) {
    disc(.025, .059, [s * .054, 0, .057], JET, SIDE, 14, .006);
    disc(.025, .007, [s * .085, 0, .057], SIGNAL, SIDE, 14);
  }
  return mesh('Survey launch • pull grip');
}
