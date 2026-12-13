import * as THREE from 'three';
import { kit, SIDE, type Kit, type XYZ } from './salvage-kit';
import { BLACK, IRON, STEEL, finish } from './salvage-finish';
import { behindGlass, flightDeck } from './helicopter-flight-deck';

const YELLOW = finish(0xffbf39, .44, .12, .09, .19);
const ENAMEL = finish(0xefede2, .5, .15, .12, .17);
const REEF = finish(0x263230, .73, .02, .014, .64, 1.8);
const WEB = finish(0x6a6754, .75, .02, .06, .68, 3.2);
const VERMILION = finish(0xc73519, .45, .08, .08, .24);
const TRIM = finish(0x222929, .54, .38, .08, .3);
const GLASS = finish(0x233440, .18, .24, 0, .04);
const TREAD = finish(0x62685f, .52, .31, .092, .29);

/** The rear doors and their glass are baked into two indexed meshes.
 * Split on the skin's existing station rings, keeping the actual curved,
 * weathered surfaces. Both doors run on the same pair of parallel rails. */
function* unseat(mesh: THREE.Mesh, slide: THREE.Group, opaque = false) {
  const geo = mesh.geometry, src = geo.index, positions = geo.attributes.position;
  if (!src || !positions) return;
  const region = new Uint8Array(positions.count);
  const panelVertex = 1, hidden = 2;
  for (let j = 0; j < positions.count; j++) {
    const x = Math.abs(positions.getX(j)), y = positions.getY(j), z = positions.getZ(j);
    // The seams overlap the stations a little. Exclude the two roof
    // fairings and the lower sill, and include the door latch and glass.
    if (z >= .835 && z <= 1.801 && x >= .30 && x < .79 && y >= .85 && y < 2.10) region[j] = panelVertex;
    else if (opaque && behindGlass(x,y,z)) region[j] = hidden;
  }
  const index = src.array, moving = positions.count > 65535 ? new Uint32Array(src.count) : new Uint16Array(src.count);
  let fixed = 0, split = 0;
  for (let start=0; start<src.count; start+=12288) {
    yield;
    const end = Math.min(start+12288,src.count);
    for (let i=start; i<end; i+=3) {
      const a = index[i], b = index[i+1], c = index[i+2];
      if (region[a] === hidden && region[b] === hidden && region[c] === hidden) continue;
      if (region[a] === panelVertex && region[b] === panelVertex && region[c] === panelVertex) {
        moving[split++] = a; moving[split++] = b; moving[split++] = c;
      } else {
        index[fixed++] = a; index[fixed++] = b; index[fixed++] = c;
      }
    }
  }
  geo.setDrawRange(0, fixed);
  if (!split) return;
  const panel = new THREE.BufferGeometry();
  for (const [k, attr] of Object.entries(geo.attributes)) panel.setAttribute(k, attr);
  panel.setIndex(new THREE.BufferAttribute(moving.slice(0,split),1));
  const piece = new THREE.Mesh(panel, mesh.material);
  piece.name = mesh.name + ' passenger doors';
  piece.castShadow = mesh.castShadow; piece.receiveShadow = mesh.receiveShadow;
  slide.add(piece);
}

// The side of the cabin is a superellipse, 1.34 m across at the waist.
// The panel reaches its highest point as it folds into the roof.
function arch(sign: number, z: number, inset = 0): XYZ[] {
  return [[.60, .85], [.643, .99], [.671, 1.27], [.659, 1.535], [.616, 1.75], [.522, 1.90], [.45, 1.97], [.32, 2.035]]
    .map(([x, y]) => [sign * (x - inset), y, z]);
}

function* jamb(k: Kit, s: number) {
  for (const z of [.902, 1.79]) {
    const path = arch(s, z);
    k.pipe(path, .033, TRIM, 14);
    k.pipe(arch(s, z, .045), .029, BLACK, 14);
    yield;
    for (let i = 0; i < 6; i++) {
      const [x,y] = path[i];
      k.disc(.009, .017, [x + s * .030, y, z], STEEL, SIDE, 6);
    }
  }
  // Sill, slide tracks and the split rail a hiker sees when climbing aboard.
  k.box([.17, .072, .94], [s * .56, .873, 1.346], TRIM, .014);
  for (let i=0; i<14; i++) k.box([.089, .008, .015], [s*.563, .923, 1.039 + i*.049], TRIM);
  for (const z of [1.01, 1.70]) for (const x of [.514,.617]) k.disc(.009,.013,[s*x,.922,z],STEEL,undefined,6);
  k.box([.14, .012, .74], [s * .563, .915, 1.356], STEEL);
  k.box([.10, .061, .97], [s * .34, 2.022, 1.34], TRIM, .013);
  for (const [x, y] of [[.62, .835], [.35, 2.037]]) {
    k.box([.043, .033, 1.82], [s * x, y, .889], STEEL, .006);
    for (const z of [.03, .76]) {
      const mount = y > 1 ? .20 : z > .5 ? .52 : .345;
      k.pipe([[s*x, y, z], [s*mount, y, z], [s*mount, y > 1 ? 2.16 : (z > .5 ? .98 : 1.53), z]], .023, IRON, 8, 6);
    }
  }
  yield;
  const g = 1.782;
  for (const t of [-1, 1]) k.pipe([[s * .625, 1.256 + t*.299, g], [s * .725, 1.256 + t*.254, g],
    [s * .753, 1.256 + t*.188, g], [s * .753, 1.256 + t*.1, g]], .017, YELLOW, 10);
  k.disc(.022, .224, [s * .753, 1.255, g], BLACK, undefined, 9);
  for (const y of [1.146, 1.364]) k.disc(.023, .017, [s * .753, y, g], STEEL, undefined, 9);
  // Treaded rescue step supported at both ends by the original step plates.
  k.box([.232, .045, 1.08], [s * .891, .292, 1.50], IRON, .011);
  k.box([.225, .015, 1.06], [s * .891, .320, 1.50], BLACK);
  k.box([.018, .032, 1.036], [s * 1.004, .311, 1.50], YELLOW);
  for (let i = 0; i < 21; i++) k.box([.175, .007, .019], [s * .892, .33, .997 + .05 * i], TREAD);
  for (const z of [1.05, 1.95]) for (const x of [.828, .966]) k.disc(.011, .013, [s * x, .33, z], STEEL, undefined, 6);
  // Scuff guards where the cross tubes meet the runners, including a flat
  // rubber shoe on the slab. The baked skid tubes start 30 mm above it.
  for (const z of [.95, 2.45]) {
    k.box([.106, .043, .264], [s * .95, .0215, z], BLACK, .012);
    k.box([.107, .071, .106], [s * .95, .077, z], TRIM, .012);
    for (const t of [-1, 1]) k.disc(.009, .015, [s * 1.002, .069, z + t*.03], STEEL, SIDE, 6);
  }
}

function* passengerBay(k: Kit) {
  k.box([1.13, .072, 1.14], [0, .815, 1.346], TRIM, .012);
  k.box([.77, .063, 1.04], [0, 1.998, 1.345], BLACK, .01);
  // Inset bulkheads close off the backs of the cockpit seats and the engine bay.
  for (const z of [.87, 1.834]) {
    k.box([1.235, .821, .085], [0, 1.237, z], BLACK, .018);
    k.box([1.01, .246, .084], [0, 1.736, z], TRIM, .012);
    k.box([.78, .135, .083], [0, 1.914, z], TRIM, .01);
  }
  for (const s of [-1,1]) {
    yield;
    const x = s * .272;
    k.box([.476, .135, .451], [x, .924, 1.179], TRIM, .04);
    k.box([.48, .102, .446], [x, 1.027, 1.179], REEF, .038);
    k.box([.46, .562, .109], [x, 1.336, .993], REEF, .045, [-.095, 0, 0]);
    k.box([.29, .166, .114], [s * .258, 1.73, .957], REEF, .039);
    for (const j of [-1,1]) {
      k.disc(.013, .12, [x + j*.084, 1.626, .96], STEEL);
      k.box([.052, .546, .022], [x + j*.113, 1.357, 1.049], WEB, .004, [-.093, 0, j*.178]);
      k.box([.068, .048, .023], [x + j*.107, 1.306, 1.069], STEEL, .006, [-.093, 0, j*.178]);
      k.box([.050, .013, .010], [x + j*.105, 1.306, 1.081], BLACK);
    }
    k.box([.381, .013, .052], [x, 1.08, 1.181], WEB, .004);
    k.box([.456, .028, .26], [x, .86, 1.553], BLACK);
    for(let i=0;i<8;i++) k.box([.024,.007,.19],[x-.176+i*.05,.877,1.553],TRIM);
    k.box([.095, .032, .062], [x, 1.091, 1.179], TRIM, .008);
    k.box([.042, .01, .05], [x, 1.108, 1.178], VERMILION, .003);
    k.box([.43, .448, .065], [x, 1.411, 1.764], REEF, .027);
    for (const y of [1.263, 1.468]) k.box([.405, .034, .012], [x, y, 1.729], WEB, .005);
  }
}

// A 10 cm stencil, in the same mesh as the metal behind it.
const letters = {
  R: [[0,0, 0,7, 4,7, 5,6, 5,4, 4,3, 0,3], [2,3,5,0]],
  E: [[5,7, 0,7, 0,0, 5,0], [0,3.5, 4,3.5]],
  S: [[5,6, 4,7, 1,7, 0,6, 0,4.7, 1,3.8, 4,3.2, 5,2.3, 5,1, 4,0, 1,0, 0,1]],
  C: [[5,5.5, 5,6, 4,7, 1,7, 0,6, 0,1, 1,0, 4,0, 5,1, 5,1.5]],
  U: [[0,7, 0,1, 1,0, 4,0, 5,1, 5,7]],
  '0': [[1,0, 0,1, 0,6, 1,7, 4,7, 5,6, 5,1, 4,0, 1,0]],
  '7': [[0,7, 5,7, 2,0]],
};
function lettering(k: Kit, s: number, x: number, y: number, z: number, unit: number, text: (keyof typeof letters)[]) {
  const pos = (i: number, j: number): XYZ => [s*x, y + j*unit, z - s*i*unit];
  text.forEach((letter, ch) => {
    const centre = 7.5 * (ch - (text.length-1)/2) - 2.5;
    for (const line of letters[letter]) for (let i=2; i<line.length; i+=2) {
      const dx=line[i]-line[i-2], dy=line[i+1]-line[i-1], length=Math.hypot(dx,dy);
      const u=dx/length, v=dy/length, x0=centre+line[i-2]-u*.35, y0=line[i-1]-v*.35;
      const x1=centre+line[i]+u*.35, y1=line[i+1]+v*.35;
      k.quad(pos(x0+v*.63,y0-u*.63), pos(x1+v*.63,y1-u*.63), pos(x1-v*.63,y1+u*.63), pos(x0-v*.63,y0+u*.63), ENAMEL);
    }
  });
}
function rescueStripe(k: Kit, s: number) {
  k.box([.021, .21, .805], [s * .674, 1.316, 2.236], TRIM, .007);
  k.box([.006, .021, .786], [s * .686, 1.227, 2.236], VERMILION);
  lettering(k,s,.685,1.272,2.236,.0155,['R','E','S','C','U','E']);
  for (const z of [1.859, 2.611]) k.disc(.01,.012,[s*.685,1.321,z],STEEL,SIDE,6);
  k.box([.021, .056, .155], [s*.676, 1.125, 1.955], TRIM, .006);
  k.box([.033, .02, .117], [s*.691, 1.128, 1.96], STEEL, .006);
  k.box([.044, .038, .034], [s*.679, 1.123, 2.085], YELLOW, .006);
  for (const z of [2.67, 1.807]) for (const y of [1.171, 1.454]) {
    k.box([.038, .059, .054], [s*.67,y,z], STEEL, .008);
    k.disc(.013, .075, [s*.69,y,z], TRIM, undefined, 8);
  }
}

// Use the original mould's stations to keep the rubber trim and wiper
// blades against the curved glass (models_heli.py, skin and glazing).
const sections = [
  [0, .06, .06, 1.08, 2], [.18, .38, .36, 1.12, 2.1], [.50, .58, .58, 1.20, 2.3],
  [1, .655, .72, 1.28, 2.5], [1.70, .67, .76, 1.31, 2.8], [2.90, .67, .76, 1.31, 2.8],
  [3.4, .63, .70, 1.34, 2.6], [3.9, .48, .52, 1.46, 2.3], [4.5, .29, .3, 1.56, 2.1],
  [5.4, .2, .21, 1.62, 2], [7.8, .14, .145, 1.70, 2], [9.08, .11, .115, 1.74, 2],
];
function shell(s: number, aft: number, degrees: number, lift: number): XYZ {
  const i = sections.findIndex(r => r[0] >= aft), a=sections[i-1], b=sections[i];
  const t=(aft-a[0])/(b[0]-a[0]), blend=(n:number)=>a[n]+t*(b[n]-a[n]);
  const angle=degrees*Math.PI/180, curve=(v:number)=>Math.sign(v)*Math.pow(Math.abs(v),2/blend(4));
  return [s * curve(Math.cos(angle)) * (blend(1)+lift), blend(3) + curve(Math.sin(angle)) * (blend(2)+lift), 4-aft];
}
function* cockpit(k: Kit) {
  const stations = [.16,.18,.29,.5,.75,1,1.3];
  k.pipe(stations.map(a => shell(1,a,90,.019)), .023, TRIM, 20);
  for (const s of [-1,1]) {
    const seal = (aft:number, arc:number) => shell(s,aft,arc,.018);
    k.pipe([...[90,73,55,33].map(a=>seal(.16,a)), ...stations.map(a=>seal(a,24))],.012,TRIM,24,7);
    k.pipe([24,36,54,70,90].map(a=>seal(1.3,a)),.014,BLACK,12,7);
    yield;
    // Each wiper has a hinged arm and a blade following the windscreen.
    k.pipe([shell(s,.223,17,-.007),shell(s,.215,17,.025),seal(.29,26),shell(s,.44,52,.055)],.011,IRON,9,6);
    k.pipe([[.226,37],[.337,45],[.44,52],[.587,59],[.746,63]].map(([d,a])=>shell(s,d,a,.029)),.014,BLACK,12,6);
    for (const d of [1.4,2.15]) k.pipe([8,17,28,40,52,62].map(a=>seal(d,a)),.012,TRIM,11,7);
    k.pipe([1.4,1.6,1.7,1.94,2.15].map(d=>seal(d,8)),.013,TRIM,8,7);
    yield;
    for (const d of [.55,1.05]) k.pipe([-26,-18,-9,2].map(a=>seal(d,a)),.013,TRIM,9,7);
    for (const a of [-26,2]) k.pipe([.55,.80,1,1.05].map(d=>seal(d,a)),.013,TRIM,6,7);
  }
  // The lens sits inside a steel collar where the halves of the fairing meet.
  const forward: XYZ = [Math.PI/2,0,0];
  k.disc(.091,.061,[0,1.083,3.988],TRIM,forward,16,.014);
  k.disc(.079,.014,[0,1.083,4.023],STEEL,forward,16,.005);
  k.disc(.063,.014,[0,1.083,4.032],GLASS,forward,16);
  k.ring(.061,.007,[0,1.083,4.038],TRIM,undefined,16);
}

function slidingPanel(k: Kit,s: number) {
  const aft = 3.15;
  k.pipe([-25,-12,0,16,30,45,56,68].map(a=>shell(s,aft-.022,a,.003)),.036,TRIM,18,8);
  k.box([.046,.048,.899],[s*.609,.9,1.292],TRIM,.008);
  k.box([.049,.077,.102],[s*.617,.879,.923],STEEL,.007);
  k.box([.049,.077,.102],[s*.617,.879,1.66],STEEL,.007);
  k.box([.026,.082,.172],[s*.667,1.124,1.052],TRIM,.01);
  k.box([.032,.024,.132],[s*.686,1.125,1.052],YELLOW,.005);
  k.box([.018,.229,.402],[s*.676,1.319,1.343],VERMILION,.008);
  lettering(k,s,.6855,1.239,1.343,.023,['0','7']);
  for (const q of [-1,1]) {
    k.box([.031,.231,.016],[s*.672,1.319,1.343+q*.219],VERMILION);
    k.disc(.008,.015,[s*.686,1.319,1.343+q*.183],STEEL,SIDE,6);
  }
}

export function* buildPassengerBay(model: THREE.Object3D) {
  const skin = model.getObjectByName('helicopter'), glass = model.getObjectByName('helicopter_glass');
  if (!(skin instanceof THREE.Mesh) || !(glass instanceof THREE.Mesh)) return;
  const slide = new THREE.Group(); slide.name = 'Rescue doors';
  const fittings = kit();
  yield* flightDeck(fittings);
  yield* passengerBay(fittings);
  yield;
  for (const sign of [-1, 1]) { yield* jamb(fittings, sign); rescueStripe(fittings, sign); yield; }
  yield* cockpit(fittings);
  yield;
  const moving = kit();
  for (const s of [-1,1]) slidingPanel(moving,s);
  const rails = moving.mesh('Rescue cabin • moving rails');
  slide.add(rails);
  const installed = fittings.mesh('Rescue cabin');
  model.add(installed, slide);
  skin.castShadow = skin.receiveShadow = true;
  glass.material.color.setHex(0x414f55);
  glass.material.opacity = .39;
  glass.material.roughness = .18;
  yield;
  yield* unseat(skin, slide, true);
  yield* unseat(glass, slide);
  return slide;
}
