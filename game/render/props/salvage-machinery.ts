import { kit, FACE, TAU, type Kit, type XYZ } from './salvage-kit';
import { BLACK, BRASS, DIAL, IRON, IVORY, OCHRE, OAK, RUST, SABLE, SIGNAL, STEEL, finish } from './salvage-finish';

const ENAMEL = finish(0x53695a, .51, .16, .21, .46), CAST = finish(0x424e49, .72, .5, .25, .71);
const PULLEY = finish(0x6d7068, .36, .76, .12, .23), STONE = finish(0x645f52, .94, 0, 0, .85);
const PLATE = finish(0x556660, .49, .36, .22, .39), WET = finish(0x293832, .31, .45, .16, .66);
const RED_INK = finish(0xbd2b13, .52, .03, 0, .08);

export const PULLEY_X = .21, AXLE_Y = .551, AXLE_Z = .306;
export const GAUGE: XYZ = [-.21, .951, .205], PILOT: XYZ = [.28, .96, .215];
export const WHEEL_AT: XYZ = [0, 1.11, .26], GATE_LAMP: XYZ = [0, 1.958, .197];

function pump(k: Kit) {
  const { box, lathe, disc, pipe, ring } = k;
  // Plinth below the motor skids. The suction and delivery lines go underground.
  box([1.088, .222, .74], [0, .011, 0], STONE, .013);
  for (const z of [-.21, .18]) {
    box([1.038, .074, .089], [0, .148, z], IRON, .005);
    for (const x of [-.456, .458]) disc(.025, .022, [x, .189, z], RUST, undefined, 6);
  }
  for (const x of [-.477, .477]) {
    const s = Math.sign(x);
    pipe([[x, .158, .331], [x, .407, .331], [x, .773, .33], [x, .848, .284],
      [x, .854, .185], [x, .854, -.2], [x, .836, -.284], [x, .741, -.321], [x, .179, -.321]], .023, OCHRE, 23);
    for (const z of [.331, -.321]) disc(.032, .186, [x, .205, z], IRON, undefined, 12, .005);
    box([.021, .055, .029], [s * .488, .385, .343], STEEL, .004);
  }

  for (const x of [-PULLEY_X, PULLEY_X]) {
    box([.317, .061, .437], [x, .203, -.024], CAST, .01);
    box([.207, .171, .359], [x, .299, -.011], CAST, .011);
    disc(.045, .211, [x, AXLE_Y, .239], PULLEY, FACE, 20, .007);
  }
  // Motor, cooling fins and terminal box.
  disc(.193, .481, [.21, AXLE_Y, -.02], ENAMEL, FACE, 28, .022);
  for (let i = 0; i < 7; i++) disc(.219, .018, [.21, AXLE_Y, -.188 + i * .055], ENAMEL, FACE, 24, .004);
  disc(.102, .034, [.21, AXLE_Y, .228], CAST, FACE, 18, .007);
  box([.295, .128, .284], [.21, .782, -.041], IRON, .009);
  // Separate governor housing and start button.
  box([.263, .242, .205], [.215, .926, .073], SIGNAL, .017);
  box([.277, .234, .048], [.215, .93, .173], RUST, .012);
  disc(.045, .026, [.28, .96, .202], IRON, FACE, 16, .005);
  disc(.027, .014, [.28, .96, .215], BLACK, FACE, 16);
  disc(.044, .03, [.157, .932, .211], SABLE, FACE, 18);
  disc(.032, .022, [.157, .932, .227], OCHRE, FACE, 18, .006);
  box([.045, .006, .003], [.157, .932, .239], IVORY);
  for (const z of [-.122, -.06, 0]) box([.231, .014, .014], [.21, .844, z], IRON);
  pipe([[.221, .949, -.026], [.246, .946, -.191], [.352, .811, -.263], [.348, .667, -.226]], .017, BLACK, 14);

  // The casting behind the driven pulley widens into two connecting flanges.
  lathe([[-.262, 0], [-.262, .156], [-.227, .184], [-.083, .212], [.092, .221],
    [.149, .208], [.165, .144], [.199, .132], [.211, 0]], [-.21, AXLE_Y, 0], CAST, FACE, 28);
  disc(.222, .027, [-.21, AXLE_Y, .138], ENAMEL, FACE, 28, .004);
  for (let i = 0; i < 9; i++) {
    const a = i * TAU / 9;
    disc(.015, .016, [-.21 + .195 * Math.cos(a), AXLE_Y + .195 * Math.sin(a), .155], BRASS, FACE, 6);
  }
  pipe([[-.346, .574, -.135], [-.351, .643, -.103], [-.356, .769, -.087], [-.31, .81, -.141], [-.18, .806, -.221],
    [-.078, .755, -.266], [-.059, .605, -.283], [-.059, -.098, -.283]], .052, ENAMEL, 23, 12);
  for (const y of [.726, .752]) disc(.074, .021, [-.355, y, -.089], IRON, undefined, 14, .005);
  disc(.075, .346, [-.382, .263, -.248], CAST, undefined, 16);
  disc(.09, .04, [-.382, .313, -.248], RUST, undefined, 16);
  // Dial with a painted red sector. The actual needle is a separate moving part.
  disc(.031, .202, [-.21, .801, .113], BRASS, undefined, 12);
  disc(.046, .044, [-.21, .806, .113], STEEL, undefined, 6);
  disc(.124, .103, [-.21, .951, .134], IRON, FACE, 32, .009);
  disc(.102, .024, [-.21, .951, .187], DIAL, FACE, 32);
  ring(.107, .013, [-.21, .951, .194], BRASS);
  for (let i = 0; i <= 20; i++) {
    const a = i * .225 - 2.25;
    box([i % 5 ? .0045 : .008, i % 5 ? .015 : .025, .003], [-.21 + .081 * Math.sin(a), .951 + .081 * Math.cos(a), .2],
      i >= 16 ? RED_INK : BLACK, 0, [0, 0, -a]);
  }
  disc(.011, .018, [-.21, .951, .205], BLACK, FACE, 12);
  // Kick rail protects feet from the lower run of the belt.
  box([.945, .086, .054], [0, .253, .329], OCHRE, .012);
  for (let i = -4; i <= 4; i++) box([.037, .064, .003], [i * .092, .253, .357], BLACK, 0, [0, 0, -.49]);
}

export function drivePulley() {
  const { disc, ring, box, lathe, mesh } = kit();
  lathe([[-.043, .109], [-.043, .142], [-.033, .148], [-.027, .148], [-.021, .131], [.021, .131],
    [.027, .148], [.037, .148], [.043, .141], [.043, .111], [.036, .107], [-.032, .107], [-.043, .109]],
    [0, 0, 0], PULLEY, FACE, 30);
  ring(.124, .006, [0, 0, .043], RUST, undefined, 28, TAU, 5);
  for (let i = 0; i < 5; i++) {
    const a = i * TAU / 5;
    box([.021, .089, .042], [.072 * Math.sin(a), .072 * Math.cos(a), 0], CAST, .004, [0, 0, -a]);
    disc(.006, .006, [.072 * Math.sin(a), .072 * Math.cos(a), .022], STEEL, FACE, 6);
  }
  disc(.046, .091, [0, 0, 0], IRON, FACE, 16, .006);
  disc(.031, .016, [0, 0, .048], BRASS, FACE, 6, .003);
  box([.029, .021, .004], [0, .126, .044], IVORY);
  return mesh('Sump pump • sheave');
}

export function pumpBelt() {
  const { quad, mesh } = kit();
  // Straight tangent spans and half a turn around each pulley. The closed belt is
  // 1.70 m long, the same as the two turns stored in the supply case.
  const path: XYZ[] = [];
  for (const side of [-1, 1]) for (let i = 0; i <= 20; i++) {
    const a = i * Math.PI / 20;
    path.push([side * PULLEY_X, side * Math.sin(a), side * Math.cos(a)]);
  }
  const corner = (p: XYZ, r: number, z: number): XYZ => [p[0] + r * p[1], r * p[2], z];
  const section = (p: XYZ) => [corner(p, .131, -.016), corner(p, .144, -.021), corner(p, .144, .021), corner(p, .131, .016)];
  let u = 0;
  path.forEach((p, i) => {
    const a = section(p), b = section(path[(i + 1) % path.length]);
    for (let j = 0; j < 4; j++) quad(a[j], a[(j + 1) % 4], b[(j + 1) % 4], b[j], BLACK, 1, 0, u);
    u += i % 21 === 20 ? .42 : Math.PI * .137 / 20;
  });
  return mesh('Sump pump • belt');
}

export function gaugeNeedle() {
  const k = kit();
  k.box([.0085, .099, .004], [0, .026, 0], RED_INK, .001);
  k.disc(.012, .006, [0, .004, 0], BLACK, FACE, 10);
  return k.mesh('Sump pump • pressure needle');
}

export function lockingBolt() {
  const { box, mesh } = kit();
  box([.328, .079, .044], [0, 0, 0], STEEL, .006);
  box([.019, .081, .046], [.031, 0, 0], OCHRE, .001);
  return mesh('Lower gallery • locking bolt');
}

function door(k: Kit) {
  const { box, disc, lathe, ring, pipe } = k;
  box([1.605, 2.055, .173], [0, 1.238, 0], PLATE, .041);
  box([1.534, 1.974, .061], [0, 1.237, .068], ENAMEL, .029);
  for (const x of [-.726, .726]) {
    box([.097, 2.005, .102], [x, 1.24, .104], CAST, .014);
    for (const y of [.34, .861, 1.447, 2.108]) disc(.027, .028, [x, y, .158], STEEL, FACE, 6, .005);
  }
  for (const y of [.304, 1.938, 2.164]) box([1.398, .12, .076], [0, y, .111], CAST, .007);
  for (const y of [.513, 1.781]) {
    box([.312, .109, .084], [-.674, y, .111], RUST, .011);
    disc(.062, .233, [-.814, y, .083], IRON, undefined, 16, .004);
    for (const x of [-.563, -.655]) disc(.019, .025, [x, y, .16], BRASS, FACE, 6);
  }
  disc(.033, .51, [-.814, .255, .083], CAST, undefined, 14);
  // The cover has a gasket, a dry-machined flange and four locking dogs.
  const at: XYZ = [0, 1.11, 0];
  disc(.625, .038, [0, 1.11, .107], SABLE, FACE, 48, .009);
  lathe([[.116, .405], [.118, .61], [.161, .61], [.179, .596], [.179, .506],
    [.168, .485], [.138, .467], [.134, 0]], at, CAST, FACE, 48);
  for (const r of [.49, .605]) ring(r, .009, [0, 1.11, .171], STEEL, undefined, 44, TAU, 6);
  disc(.456, .021, [0, 1.11, .136], PLATE, FACE, 48, .007);
  for (let i = 0; i < 16; i++) {
    const a = i * TAU / 16, x = .552 * Math.sin(a), y = 1.11 + .552 * Math.cos(a);
    disc(.032, .012, [x, y, .179], IRON, FACE, 12);
    disc(.022, .026, [x, y, .194], i % 3 ? STEEL : BRASS, FACE, 6, .003);
  }
  for (let i = 0; i < 4; i++) {
    const a = i * TAU / 4 + .62;
    const radial = (r: number, z: number): XYZ => [Math.sin(a) * r, 1.11 + Math.cos(a) * r, z];
    box([.057, .32, .04], radial(.26, .158), CAST, .011, [0, 0, -a]);
    box([.104, .119, .061], radial(.393, .174), RUST, .013, [0, 0, -a]);
    disc(.025, .023, radial(.393, .213), STEEL, FACE, 6);
  }
  lathe([[.143, .16], [.16, .171], [.188, .171], [.192, .135],
    [.225, .094], [.236, .078], [.236, 0]], at, IRON, FACE, 32);
  disc(.072, .029, [0, 1.11, .249], BRASS, FACE, 20, .007);
  // The hand wheel slips over a 26 mm spindle through its 28 mm hub.
  disc(.013, .081, [0, 1.11, .289], STEEL, FACE, 8, .003);
  box([.127, .187, .095], [.731, 1.11, .163], CAST, .01);
  for (const y of [.98, 1.24]) disc(.037, .033, [.629, y, .111], IRON, FACE, 10, .005);
  pipe([[.629, .98, .107], [.629, .98, .222], [.629, 1.01, .237], [.629, 1.21, .237],
    [.629, 1.24, .222], [.629, 1.24, .107]], .018, PULLEY, 16);
  // Warning chevrons on the upper locking bar and a caged status lens.
  box([1.188, .093, .015], [0, 2.163, .155], SABLE, .005);
  for (let i = -6; i <= 6; i++) box([.037, .077, .006], [.087 * i, 2.164, .164], OCHRE, 0, [0, 0, -.5]);
  disc(.076, .051, [0, 1.958, .161], IRON, FACE, 20, .007);
  ring(.048, .012, [0, 1.958, .192], BRASS, undefined, 24);
  for (const x of [-.035, .035]) box([.005, .086, .02], [x, 1.958, .209], STEEL);
}

/** The front lamp and the lead back to the pump indicator are part of the static
 * frame. The first log set is 1.1 m into the yard from the mine model's origin. */
export function portalLamp(depth: number): XYZ { return [0, 3.018, depth + 1.523]; }

// Bolted end straps follow the slope of the mine.glb cart's two sloping
// plates. The broken ore sits below the original load's highest point.
function oreCart({ box, disc, quad }: Kit, depth: number) {
  const yaw = -.03, c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (x: number, y: number, z: number): XYZ => [x * c + z * s, y, depth + 3.2 + z * c - x * s];
  const oxide = finish(0x754533, .71, .46, .22, .71);
  const dark = finish(0x302f2b, .83, .11, 0, .94), shale = finish(0x534e47, .77, .16, 0, .91);
  const ore = [shale, dark, finish(0x393e3d, .64, .21, 0, .96), finish(0x56493d, .76, .12, 0, .92)];
  for (const end of [-1, 1]) {
    const tilt: XYZ = [end * .16, yaw, 0];
    box([.776, .05, .033], at(0, .559, end * .59), oxide, .004, tilt);
    box([1.019, .042, .027], at(0, 1.095, end * .684), IRON, .004, tilt);
    for (const x of [-.357, .357]) {
      box([.065, .59, .035], at(x, .825, end * .637), oxide, .004, tilt);
      for (const y of [.563, .772, 1.084]) {
        disc(.018, .021, at(x, y, end * (.659 + (y - .825) * .16)), STEEL, [end * (Math.PI / 2 + .16), yaw, 0], 6);
      }
    }
  }
  // The tub flares out beyond the narrow floor. Keep the aggregate embedded
  // in the load with no overhanging corners at either end of the wagon.
  box([.762, .516, 1.097], at(0, .814, 0), dark, 0, [0, yaw, 0]);
  box([.867, .096, 1.18], at(0, 1.04, 0), dark, .01, [0, yaw, 0]);
  // Splinter each piece along six uneven planes. The shoulders taper at
  // different angles to avoid a regular grid when looking down into the tub.
  let serial = 0;
  function chip(x: number, y: number, z: number, rx: number, ry: number, rz: number) {
    const stone = ore[++serial % ore.length], phase = serial * 2.37;
    const base: XYZ[] = [], edge: XYZ[] = [], cap: XYZ[] = [];
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6 + phase + .11 * Math.sin(i * 5 + phase);
      const u = rx * Math.sin(a), v = rz * Math.cos(a), cut = .64 + .2 * Math.sin(i * 3.14 + phase);
      base.push(at(x + .72 * u, y - .92 * ry, z + .78 * v));
      edge.push(at(x + u, y + ry * .24 * Math.sin(a + phase), z + v));
      cap.push(at(x + cut * u, y + ry * (.62 + .32 * Math.cos(a - phase)), z + v * cut));
    }
    const apex = at(x + rx * .19 * Math.cos(phase), y + ry, z);
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6, next = (i + 2) % 6;
      quad(base[i], base[j], edge[j], edge[i], stone, .76);
      quad(edge[i], edge[j], cap[j], cap[i], stone);
      if (i % 2 === 0) quad(apex, cap[i], cap[j], cap[next], stone, 1.08);
    }
  }
  for (const end of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const a = i * 1.31 + end * 2.4;
      chip((i - 1.5) * .211, 1.089, end * (.45 + .029 * Math.sin(a)), .146, .122 + .059 * Math.cos(a), .16);
      chip(end * .349, 1.114, (i - 1.5) * .169, .123, .13 + .061 * Math.sin(a), .159);
    }
    chip(.164 * end, 1.225, .213 * end, .207, .173, .212);
    chip(-.189 * end, 1.182, .216 * end, .191, .205, .219);
    chip(.069 * end, 1.18, -.35 * end, .128, .123, .179);
  }
}

function timberSet(k: Kit, depth: number) {
  const { box, disc, pipe, ring } = k;
  const timber = finish(0x584735, .91, .01, 0, .9, 8), strap = finish(0x624b3b, .69, .58, .24, .69);
  const post = depth + 1.1;
  for (const s of [-1, 1]) {
    // Lap the roof boards over the wall lining behind the first post, where
    // the blasted edge of the bore recedes from the timber near the roof.
    box([.158, 2.76, .158], [1.525 * s, 1.455, post - .04], timber, .007);
    box([.223, .457, 1.95], [1.501 * s, 2.751, depth + .236], timber, .007);
    // Chocks transfer the weight of the cross beam back into the leaning
    // uprights. The straps wrap the step from the round log to the flat cap.
    box([.157, .831, .179], [1.046 * s, 2.329, post], timber, .012, [0, 0, .79 * s]);
    box([.177, .296, .042], [1.32 * s, 2.098, post + .109], IRON, .004);
    box([.136, .606, .046], [1.345 * s, 2.619, post + .152], strap, .006);
    box([.136, .046, .208], [1.345 * s, 2.899, post + .243], strap);
    box([.136, .296, .041], [1.345 * s, 3.023, post + .33], strap, .004);
    for (const y of [2.023, 2.16, 2.427, 2.728, 2.963, 3.092]) {
      const z = y < 2.3 ? .13 : y < 2.9 ? .175 : .351;
      disc(.029, .028, [(y < 2.3 ? 1.32 : 1.345) * s, y, post + z], STEEL, FACE, 6);
    }
    box([.247, .047, .035], [.762 * s, 2.603, post + .107], strap);
    disc(.032, .027, [.762 * s, 2.603, post + .127], RUST, FACE, 6);
  }
  // The conduit disappears behind the pressure-door jamb. Its low points
  // stay along the wall above head height, clear of the cart and the lamps.
  pipe([[1.21, 2.46, -.046], [1.21, 2.6, depth - 4.3], [1.18, 2.44, depth - 3.4],
    [1.21, 2.61, depth - 2.5], [1.21, 2.47, depth - 1.6], [1.21, 2.6, depth - .7],
    [1.17, 2.42, depth + .31], [1.186, 2.502, post], [1.124, 2.751, post + .247],
    [.938, 2.915, post + .353], [.568, 2.87, post + .342], [.112, 3.018, post + .352]], .021, BLACK, 39, 6);
  box([.041, .149, .055], [.915, 2.939, post + .329], STEEL, .004);
  const [, y, z] = portalLamp(depth);
  disc(.159, .076, [0, y, z - .127], IRON, FACE, 20, .008);
  disc(.128, .084, [0, y, z - .058], OCHRE, FACE, 20, .007);
  disc(.098, .017, [0, y, z - .011], BLACK, FACE, 20);
  ring(.112, .018, [0, y, z - .002], BRASS, undefined, 20, TAU, 5);
  for (const x of [-.058, 0, .058]) box([.012, x ? .198 : .231, .022], [x, y, z + .018], IRON);
  box([.231, .012, .017], [0, y, z + .032], IRON);
}

export function galleryFrame(depth: number) {
  const k = kit();
  const { box, disc, mesh } = k;
  timberSet(k, depth);
  oreCart(k, depth);
  // The workings have a 3 m span. Seal both sides of the leaf to the existing timber
  // lining and keep the track just under the threshold when the leaf swings open.
  for (const s of [-1, 1]) {
    box([.727, 2.715, .26], [s * 1.167, 1.314, -.119], STONE, .014);
    for (let i = 0; i < 6; i++) {
      box([.602, .365, .078], [s * 1.224, .218 + i * .399, .011], i === 0 ? WET : OAK, .01);
    }
    box([.156, 2.434, .152], [s * .897, 1.174, .042], CAST, .014);
    box([.082, 2.44, .093], [s * 1.415, 1.187, .078], WET, .011);
    // Grout around the feet of the frame seals in the buried timber ends.
    box([.726, .379, .424], [s * 1.17, .143, .095], STONE, .019);
    box([.701, .032, .404], [s * 1.17, .33, .082], WET, .006);
    for (const x of [.891, 1.413]) disc(.035, .031, [s * x, .351, .222], RUST, undefined, 6);
    for (const y of [.25, .83, 1.407, 2.151]) disc(.027, .025, [s * .919, y, .119], RUST, FACE, 6, .006);
  }
  for (const y of [.342, .686, 1.607, 1.955]) disc(.068, .117, [-.814, y, .083], CAST, undefined, 16, .011);
  box([3.077, .453, .219], [0, 2.499, -.074], STONE, .018);
  box([3.022, .137, .161], [0, 2.353, .022], CAST, .019);
  box([1.67, .185, .253], [0, .096, -.027], WET, .019);
  // Two cheeks and a keeper on the stationary jamb. The bolt clears them
  // before the player starts pulling the leaf towards the camera.
  for (const y of [1.046, 1.174]) box([.105, .036, .107], [.898, y, .162], RUST, .006);
  box([.106, .164, .025], [.898, 1.11, .212], IRON, .004);
  for (const y of [1.046, 1.174]) disc(.013, .016, [.898, y, .23], STEEL, FACE, 6);
  // Backplate for the column of water on the right of the gallery door.
  box([.184, 1.307, .088], [1.124, 1.166, .091], IRON, .014);
  box([.119, 1.166, .025], [1.124, 1.167, .146], DIAL, .006);
  for (const x of [1.045, 1.203]) disc(.019, 1.166, [x, 1.167, .166], BRASS);
  for (const y of [.58, 1.76]) box([.216, .1, .075], [1.124, y, .159], BRASS, .013);
  for (let i = 0; i <= 20; i++) box([i % 5 ? .018 : .036, .008, .016], [1.087, .663 + .05 * i, .158], BLACK);
  return mesh('Lower gallery • sill and water gauge');
}

export function stationModel(mine: boolean) {
  const k = kit();
  if (mine) door(k); else pump(k);
  return k.mesh(mine ? 'Lower gallery • pressure door' : 'Sump pump');
}
