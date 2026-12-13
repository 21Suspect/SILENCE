import type { RepairPart } from '../../sim/objectives/objectives';
import { kit, FACE, SIDE, TAU, type Kit } from './salvage-kit';
import { BLACK, BRASS, DIAL, IRON, IVORY, OCHRE, RUST, SABLE, SIGNAL, STEEL, finish } from './salvage-finish';

export { launchPost, skiffModel } from './salvage-launch';
export { stationModel } from './salvage-machinery';

const KIT = finish(0xba4919, .56, .09, .18), RIB = finish(0x9a3716, .64, .1, .22);
const LINER = finish(0x726651, .91, .01, 0, .91);
const ENAMEL = finish(0xbf3824, .38, .11, .13);
const BRAID = finish(0xd0b27a, .86, .01, 0, .88, 3);

function wheel(k: Kit) {
  k.ring(.154, .019, [0, .019, 0], SIGNAL, FACE, 40, TAU, 12);
  // Raised hub with an open centre. It seats over the locking spindle in the gallery.
  k.lathe([[.003, .016], [.003, .039], [.011, .046], [.041, .046], [.052, .037], [.052, .016], [.003, .016]], [0, 0, 0], SIGNAL);
  k.lathe([[.049, .033], [.056, .035], [.064, .028], [.064, .014], [.049, .014]], [0, 0, 0], BRASS, undefined, 12);
  for (let i = 0; i < 6; i++) {
    const a = i * TAU / 6, x = Math.sin(a), z = Math.cos(a);
    k.box([.023, .017, .114], [x * .094, .023, z * .094], SIGNAL, .007, [.077, a, 0]);
    k.box([.031, .024, .023], [x * .132, .02, z * .132], SIGNAL, .008, [0, a, 0]);
  }
}

function cord(k: Kit) {
  const coil: [number, number, number][] = [];
  for (let i = 0; i <= 74; i++) {
    const a = i * TAU / 20 - .2, r = .058 + i * .00076;
    coil.push([r * Math.sin(a), .008 + .001 * Math.sin(.5 * a), r * Math.cos(a)]);
  }
  k.pipe(coil, .007, BRAID, 118, 7);
  k.pipe([coil[0], [.027, .026, .044], [.049, .029, -.069], [0, .022, -.102]], .007, BRAID, 12);
  for (const x of [-.082, .082]) k.box([.071, .032, .027], [x, .016, .002], OCHRE, .004);
  k.disc(.019, .064, [0, .022, -.105], SIGNAL, FACE, 14, .004);
  k.box([.147, .042, .038], [0, .021, -.138], BLACK, .013);
  for (const x of [-.069, .069]) k.disc(.021, .009, [x, .021, -.138], SIGNAL, SIDE, 10);
}

function belt(k: Kit) {
  // Coiled twice for storage. The pale bands are removed when the belt goes on the drive.
  for (const r of [.127, .141]) {
    k.lathe([[0, r - .004], [0, r + .004], [.003, r + .007], [.047, r + .007], [.05, r + .004],
      [.05, r - .004], [.047, r - .007], [.003, r - .007], [0, r - .004]], [0, 0, 0], BLACK, undefined, 40);
    for (const y of [.008, .041]) k.ring(r + .006, .002, [0, y, 0], IRON, FACE, 32, TAU, 5);
  }
  for (const s of [-1, 1]) {
    k.box([.065, .054, .042], [0, .027, s * .134], IVORY, .006);
    k.box([.061, .003, .009], [0, .054, s * .14], OCHRE);
    for (const x of [-.023, -.017, -.006, -.003, .009, .014]) k.box([.002, .003, .011], [x, .054, s * .124], BLACK);
  }
}

function patch(k: Kit) {
  // A 300 × 190 mm plate clears the tray at any of the seeded pickup angles.
  k.box([.3, .021, .19], [0, .011, 0], BLACK, .009);
  k.box([.297, .014, .187], [0, .023, 0], STEEL, .006);
  k.box([.281, .009, .17], [0, .031, 0], OCHRE, .004);
  for (const x of [-.121, .121]) for (const z of [-.066, .066]) {
    k.disc(.014, .004, [x, .036, z], IRON);
    k.disc(.009, .006, [x, .039, z], BRASS, undefined, 6);
  }
  for (const x of [-.05, 0, .05]) k.box([.023, .002, .108], [x, .036, 0], IVORY, .001, [0, -.38, 0]);
}

const parts = { wheel, cord, belt, patch };
export function salvageModel(kind: RepairPart) {
  const k = kit();
  parts[kind](k);
  return k.mesh('Salvage • ' + kind);
}

// At full closure the bell's nut sits 156 mm above the foot. The packed cord
// and its 42 mm pull handle must fit underneath it before the lid swings open.
export const CASE_BED = .106;

/** Canvas first-aid roll with stitched webbing, a brass zip pull and a pale
 * cross. The high point fits under the service log on a closed case. */
export function firstAidPouch() {
  const { box, disc, mesh, ring } = kit();
  const canvas = finish(0x398460, .91, .01, 0, .87, 2.4);
  const seam = finish(0x26593d, .87, .01, 0, .69, 3.2);
  const tape = finish(0x1b402d, .95, .01, 0, .95, 4);
  const patch = finish(0xf4eed1, .84, .01, 0, .43);
  box([.251, .028, .16], [0, .014, 0], seam, .012);
  box([.275, .063, .178], [0, .033, 0], canvas, .028);
  box([.279, .015, .18], [0, .037, 0], tape, .007);
  box([.28, .005, .181], [0, .037, 0], BLACK, .002);
  box([.245, .027, .155], [0, .059, 0], seam, .012);
  box([.232, .021, .147], [0, .065, 0], canvas, .01);
  for (const s of [-1, 1]) {
    box([.017, .014, .147], [s * .098, .069, 0], tape, .005);
    box([.003, .003, .135], [s * .098, .076, 0], canvas);
    box([.034, .013, .021], [.139, .04, s * .044], seam, .005);
  }
  box([.016, .018, .107], [.155, .04, 0], tape, .006);
  box([.024, .012, .012], [-.096, .037, .093], BRASS, .003);
  ring(.011, .0025, [-.096, .037, .108], BRASS, FACE, 14, TAU, 5);
  box([.014, .009, .034], [-.096, .037, .127], OCHRE, .003);
  disc(.003, .003, [-.096, .042, .13], BRASS, undefined, 8);
  box([.035, .004, .115], [0, .0765, 0], patch, .001);
  for (const x of [-.037, .037]) box([.039, .004, .035], [x, .0765, 0], patch, .001);
  return mesh('Survey kit • first-aid pouch');
}

/** All eight cases have the same silhouette. The broad rubber boot sinks into uneven
 * ground, while the top, foam insert and lid hinge stay level. */
export function salvageCase() {
  const { box, disc, mesh } = kit();
  box([.504, .163, .396], [0, -.074, 0], BLACK, .015);
  box([.521, .139, .411], [0, .03, 0], KIT, .024);
  box([.532, .023, .419], [0, .018, 0], RIB, .009);
  box([.504, .009, .39], [0, CASE_BED - .0045, 0], LINER);
  for (const s of [-1, 1]) {
    box([.031, .151, .411], [s * .248, .1475, 0], KIT, .009);
    box([.514, .151, .022], [0, .1475, s * .198], KIT, .008);
    box([.022, .012, .414], [s * .246, .22, 0], BLACK, .004);
    box([.517, .012, .019], [0, .22, s * .198], BLACK, .004);
    for (const end of [-1, 1]) {
      box([.061, .13, .046], [end * .234, .068, s * .188], IRON, .011);
      disc(.007, .01, [end * .234, .104, s * .21], STEEL, FACE, 6);
    }
    const x = s * .151;
    box([.061, .099, .018], [x, .153, .212], IRON, .007);
    box([.044, .079, .013], [x, .171, .225], STEEL, .005);
    box([.027, .045, .011], [x, .158, .235], BRASS, .003);
    for (const y of [.134, .198]) disc(.006, .048, [x, y, .234], BLACK, SIDE, 8);
    box([.041, .05, .02], [s * .075, .059, .21], IRON, .007);
    box([.018, .021, .046], [s * .075, .059, .233], STEEL, .006);
    box([.099, .07, .034], [x, .192, -.202], IRON, .004);
    disc(.016, .098, [x, .243, -.21], STEEL, SIDE, 12);
  }
  box([.163, .029, .028], [0, .059, .251], BLACK, .011);
  for (const x of [-.045, -.017, .017, .045]) box([.011, .032, .031], [x, .059, .251], BLACK, .004);
  return mesh('Survey kit • tray');
}

function alarmBell(k: Kit) {
  const { box, disc, lathe, ring } = k;
  // Shallow bell so its striker and centre nut clear the padded bed when the lid is shut.
  const at: [number, number, number] = [0, .236, 0];
  disc(.096, .02, [0, at[1], .034], IRON, FACE, 28, .005);
  lathe([[.042, .073], [.047, .084], [.054, .084], [.064, .077], [.076, .057],
    [.082, .035], [.084, 0]], at, ENAMEL, FACE, 32);
  ring(.083, .0035, [0, at[1], .05], BRASS);
  disc(.014, .008, [0, at[1], .086], BRASS, FACE, 8);
  box([.017, .081, .02], [-.104, .146, .057], STEEL, .007, [0, 0, -.275]);
  disc(.022, .021, [-.094, .185, .058], BRASS, FACE, 16, .005);
  disc(.016, .032, [-.114, .112, .042], IRON, FACE);
  ring(.02, .004, [-.114, .095, .059], BRASS);
  box([.024, .069, .004], [-.114, .049, .053], OCHRE, .002);
}

export function caseLid(alarm = false) {
  const k = kit(), { box, disc } = k;
  box([.536, .422, .045], [0, .211, 0], KIT, .018);
  box([.508, .383, .009], [0, .209, -.025], RIB, .004);
  box([.479, .355, .009], [0, .209, -.03], KIT, .004);
  for (const [y, width] of [[.314, .048], [.363, .012]]) box([.475, width, .002], [0, y, -.035], IVORY);
  // Stencilled TOOLS, with the cap line facing the hinge. Millimetres.
  const ink = (x: number, y: number, w: number, h: number) =>
    box([w / 1000, h / 1000, .001], [x / 1000, .314 + y / 1000, -.0364], BLACK);
  for (const x of [-76, -38, 0, 76]) ink(x, -14, 28, 6);
  for (const x of [-38, 0, 38, 76]) ink(x, 14, 28, 6);
  for (const x of [-49, -27, -11, 11]) ink(x, 0, 6, 22);
  ink(-76, 3, 6, 28); ink(27, -3, 6, 28);
  ink(76, 0, 28, 6); ink(65, -7, 6, 8); ink(87, 7, 6, 8);
  for (const s of [-1, 1]) {
    box([.028, .38, .019], [s * .214, .212, -.033], RIB, .007);
    box([.039, .035, .028], [s * .151, .401, -.018], STEEL, .005);
    for (const y of [.054, .365]) disc(.008, .006, [s * .214, y, -.042], BRASS, FACE, 6);
  }
  // An inset folding bail on the top, designed to be recognizable even in long grass.
  box([.259, .119, .014], [0, .179, -.036], IRON, .007);
  box([.237, .099, .013], [0, .179, -.04], SABLE, .006);
  for (const s of [-1, 1]) {
    box([.013, .062, .013], [s * .083, .188, -.048], STEEL, .005);
    disc(.012, .048, [s * .083, .213, -.046], STEEL, SIDE, 12);
  }
  box([.172, .027, .025], [0, .156, -.054], BLACK, .01);
  box([.467, .338, .01], [0, .214, .023], RIB, .004);
  box([.378, .274, .006], [0, .214, .027], IRON, .002);
  for (const side of [-1, 1]) for (const yy of [.103, .325]) disc(.008, .007, [side * .164, yy, .032], BRASS, FACE, 8);
  if (alarm) alarmBell(k);
  else {
    // Paper service log clipped behind the lid. No part or location is printed on the exterior.
    box([.216, .183, .003], [0, .213, .033], DIAL, 0, [0, 0, -.046]);
    for (let i = 0; i < 6; i++) box([.121 + (i % 3) * .022, .003, .002], [-.009, .242 - i * .017, .035], LINER, 0, [0, 0, -.046]);
    box([.102, .034, .013], [0, .302, .036], STEEL, .006);
    for (const x of [-.037, .037]) disc(.007, .005, [x, .308, .043], RUST, FACE, 8);
  }
  return k.mesh(alarm ? 'Survey kit • alarm' : 'Survey kit • lid');
}
