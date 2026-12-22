import * as THREE from 'three';
import { kit, FACE, SIDE, TAU, type XYZ } from './salvage-kit';
import { finish, BLACK, BRASS, DIAL, IRON, IVORY, OAK, ROPE, SIGNAL, STEEL } from './salvage-finish';

/**
 * The three things the places with a job are worked by (docs/next-level.md, section 2), built from the field kit's shapes so they
 * share its weathered material and program: the chapel's bell rope with its woollen sally, the water tower's hand-wound siren and
 * the lookout's fire finder. Each is one mesh for what stands still and one for each part that moves; a few thousand triangles each.
 */
const SIREN_RED = finish(0x6f2418, .56, .34, .2, .42), CONCRETE = finish(0x827d72, .92, .01, .12, .9, 1.7),
  SALLY_BLUE = finish(0x2a3b61, .96, .01, 0, .95, 2.4), SALLY_RED = finish(0x8a2a21, .96, .01, 0, .95, 2.4),
  SALLY_IVORY = finish(0xc9bd9c, .96, .01, 0, .95, 2.4), INK = finish(0x4a3521, .7, .02, 0, .1), WATER_INK = finish(0x2f5a66, .6, .02, 0, .1);

/** The rope's lengths above the floor, metres: the sally is caught with raised hands, the tail hangs to the hip. */
export const ROPE_AT = { sallyFoot: 1.3, sally: .8, tail: .55 } as const;

/** Origin on the rope's line at y 0 of the chapel's frame; `floor` and `ceiling` are that frame's heights. */
export function bellRope(floor: number, ceiling: number) {
  const root = new THREE.Group(); root.name = 'Bell rope';
  const foot = floor + ROPE_AT.sallyFoot, top = foot + ROPE_AT.sally;
  // The hole the rope comes through: a turned boss under the boards with a greased iron bush.
  const boss = kit();
  boss.disc(.085, .03, [0, ceiling - .025, 0], OAK, undefined, 16, .006);
  boss.ring(.026, .007, [0, ceiling - .042, 0], IRON, FACE, 16, TAU, 6);
  const guide = boss.mesh('Bell rope • guide');
  // A unit length hung from the guide, stretched down to wherever the sally is.
  const hemp = kit();
  hemp.disc(.015, 1, [0, -.5, 0], ROPE, undefined, 8);
  const line = hemp.mesh('Bell rope • line');
  line.position.y = ceiling - .04;
  const soft = kit();
  const radius = (t: number) => .019 + .029 * Math.sqrt(Math.max(0, Math.sin(Math.PI * t)));
  const bands = [SALLY_RED, SALLY_IVORY, SALLY_BLUE];
  for (let i = 0; i < 12; i++) {
    const profile: [number, number][] = [0, .5, 1].map(f => { const t = (i + f) / 12; return [t * ROPE_AT.sally, radius(t)]; });
    soft.lathe(profile, [0, foot, 0], bands[i % 3], undefined, 12);
  }
  soft.disc(.02, .02, [0, top + .004, 0], ROPE, undefined, 8, .006);
  // The tail: the end of the rope, doubled back into a short loop and whipped.
  const end = foot - ROPE_AT.tail;
  soft.pipe([[0, foot + .02, 0], [0, foot - .18, 0], [0, end + .2, 0]], .015, ROPE, 8, 8);
  soft.ring(.044, .013, [0, end + .156, 0], ROPE, [0, 0, 0], 20, TAU, 7);
  soft.disc(.021, .075, [0, end + .21, 0], ROPE, undefined, 9, .008);
  soft.disc(.022, .018, [0, end + .23, 0], SALLY_BLUE, undefined, 9, .004);
  const grip = soft.mesh('Bell rope • sally');
  root.add(guide, line, grip);
  /** How far down the rope has been drawn, metres. */
  const pose = (drop: number) => { grip.position.y = -drop; line.scale.y = ceiling - .04 - top + drop; };
  pose(0);
  return { root, pose, hold: foot + ROPE_AT.sally * .5 };
}

/** Origin on the ground under the post; the horn faces +z and the crank is on +x. */
export function handSiren() {
  const root = new THREE.Group(); root.name = 'Hand siren';
  const b = kit();
  // A cast base set a little into the ground, so it never stands proud of a hollow.
  b.disc(.2, .16, [0, 0, 0], CONCRETE, undefined, 18, .02);
  b.disc(.115, .024, [0, .09, 0], IRON, undefined, 18, .006);
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * TAU + .78;
    b.disc(.013, .016, [Math.sin(a) * .085, .108, Math.cos(a) * .085], STEEL, undefined, 6, .003);
  }
  b.disc(.045, .86, [0, .52, 0], IRON, undefined, 14);
  for (const y of [.2, .86]) b.disc(.058, .04, [0, y, 0], IRON, undefined, 14, .008);
  b.box([.24, .045, .14], [0, .965, 0], IRON, .01);
  for (const x of [-.095, .095]) b.box([.035, .09, .11], [x, 1.01, 0], IRON, .008);
  // The cast drum, its parting rings and the slotted stator it breathes through.
  b.disc(.19, .23, [0, 1.2, -.01], SIREN_RED, FACE, 28, .03);
  for (const z of [-.085, .07]) b.ring(.192, .011, [0, 1.2, z], SIREN_RED, undefined, 36, TAU, 6);
  for (let i = 0; i < 14; i++) {
    const a = i / 14 * TAU;
    b.box([.022, .07, .01], [Math.sin(a) * .118, 1.2 + Math.cos(a) * .118, -.128], BLACK, 0, [0, 0, -a]);
  }
  b.disc(.05, .03, [0, 1.2, -.134], IRON, FACE, 12, .006);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * TAU + .39;
    b.disc(.009, .014, [Math.sin(a) * .158, 1.2 + Math.cos(a) * .158, -.128], STEEL, FACE, 6, .002);
  }
  // The horn: a flared throat, rolled at the lip and dark inside.
  b.disc(.092, .06, [0, 1.2, .135], IRON, FACE, 20, .008);
  b.lathe([[0, .086], [.06, .092], [.14, .12], [.22, .17], [.28, .232], [.3, .252]], [0, 1.2, .16], SIREN_RED, FACE, 28);
  b.lathe([[.3, .236], [.27, .208], [.21, .152], [.13, .105], [.05, .08], [.01, .07], [.01, 0]], [0, 1.2, .16], BLACK, FACE, 28);
  b.ring(.246, .009, [0, 1.2, .46], SIREN_RED, undefined, 40, TAU, 6);
  b.box([.004, .05, .1], [-.19, 1.2, -.01], BRASS, .0015);
  // The crank's bearing boss.
  b.disc(.042, .07, [.205, 1.2, -.01], IRON, SIDE, 14, .008);
  const body = b.mesh('Hand siren • casting');
  const c = kit();
  c.disc(.028, .03, [0, 0, 0], STEEL, SIDE, 12, .006);
  c.box([.018, .2, .032], [.012, -.085, 0], IRON, .006);
  c.disc(.009, .05, [.04, -.17, 0], STEEL, SIDE, 8);
  c.disc(.022, .1, [.105, -.17, 0], OAK, SIDE, 12, .008);
  c.disc(.014, .008, [.159, -.17, 0], BRASS, SIDE, 10);
  const crank = c.mesh('Hand siren • crank');
  crank.position.set(.245, 1.2, -.01);
  root.add(body, crank);
  return { root, crank, body, hold: [.29, 1.12, -.01] as XYZ };
}

/** A contour line: an uneven closed ring, the same every time. */
function loop(cx: number, cz: number, r: number, phase: number): XYZ[] {
  return Array.from({ length: 14 }, (_, i) => {
    const a = i / 14 * TAU, wob = 1 + .17 * Math.sin(a * 3 + phase) + .09 * Math.sin(a * 5 + phase * 2);
    return [cx + Math.cos(a) * r * wob, .0085, cz + Math.sin(a) * r * wob * .8];
  });
}

/**
 * Osborne's fire finder: a map turned to north under a graduated ring, and an alidade with a peep at one end and a hair across a
 * window at the other. Origin on the top of the pedestal the lookout already carries. The alidade turns about y.
 */
export function fireFinder() {
  const root = new THREE.Group(); root.name = 'Fire finder';
  const b = kit();
  b.disc(.36, .008, [0, .004, 0], DIAL, undefined, 40);
  b.ring(.362, .006, [0, .008, 0], BRASS, FACE, 48, TAU, 6);
  for (const [x, z, r, p] of [[-.11, -.08, .06, .4], [-.11, -.08, .11, 1.3], [.13, .09, .07, 2.6], [.13, .09, .13, 3.4], [.15, -.17, .05, 5]])
    b.pipe(loop(x, z, r, p), .0014, INK, 36, 3, true);
  b.pipe([[-.33, .0085, .09], [-.2, .0085, .05], [-.09, .0085, .11], [.0, .0085, .06], [.04, .0085, -.07], [.16, .0085, -.02], [.3, .0085, -.14]], .0028, WATER_INK, 36, 3);
  b.box([.022, .002, .022], [0, .009, 0], SIGNAL, 0);
  // The azimuth ring, engraved every ten degrees and boldly at the quarters.
  b.ring(.394, .012, [0, .012, 0], BRASS, FACE, 64, TAU, 8);
  for (let i = 0; i < 36; i++) {
    const a = i / 36 * TAU, quarter = i % 9 === 0;
    b.box([quarter ? .007 : .003, .003, quarter ? .034 : .02], [Math.sin(a) * .394, .0245, Math.cos(a) * .394], quarter ? BLACK : IRON, 0, [0, a, 0]);
  }
  // North is stamped as an ivory lozenge outside the quarter mark.
  b.box([.022, .006, .022], [0, .022, -.425], IVORY, .002, [0, Math.PI / 4, 0]);
  const base = b.mesh('Fire finder • map');
  const s = kit();
  s.box([.82, .01, .036], [0, .032, 0], BRASS, .003);
  s.disc(.022, .022, [0, .048, 0], BRASS, undefined, 14, .005);
  s.disc(.011, .014, [0, .064, 0], STEEL, undefined, 10, .003);
  // The peep sight (-x): a plate split by a narrow slot.
  for (const z of [-.011, .011]) s.box([.007, .12, .017], [-.39, .097, z], BRASS, .0015);
  s.box([.009, .012, .042], [-.39, .159, 0], BRASS, .002);
  // The object sight (+x): a window crossed by one hair.
  for (const z of [-.021, .021]) s.box([.009, .14, .008], [.39, .107, z], BRASS, .0015);
  s.box([.009, .01, .05], [.39, .178, 0], BRASS, .002);
  s.pipe([[.39, .037, 0], [.39, .174, 0]], .0009, BLACK, 2, 3);
  const alidade = s.mesh('Fire finder • alidade');
  root.add(base, alidade);
  return { root, alidade, hold: [0, .07, 0] as XYZ };
}
