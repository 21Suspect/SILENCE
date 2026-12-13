import { gradientNoise } from './mountain-noise';
import { riverX, smooth } from './world-noise';

// X, Z and rise (metres) over the existing eroded massifs. The broad western summit drops through a saddle to a second
// shoulder. Across the headwaters the longer eastern ridge has a steep sea face and a broken stair down to the valley.
// The shortest step is still several vertices wide on the 4 m horizon, so both meshes carry the same skyline.
const crest = [
  [-410,529,0],[-367,531,11],[-344,523,2],[-329,523,4],[-307,527,4],[-290,530,2],[-264,527,-3],[-248,523,4],
  [-219,513,4],[-207,521,10],[-189,527,30],[-178,525,33],[-164,525,31],[-151,522,38],[-138,537,31],[-127,534,16],
  [-112,526,7],[-86,529,-7],[-59,536,-10],[-43,541,-18],[-34,549,-12],[-9,566,-29],[35,592,0],[103,573,0],
  [141,578,-15],[165,560,-13],[175,555,-8],[190,561,0],[204,553,7],[221,563,8],[236,576,16],[254,563,17],
  [264,559,22],[283,551,27],[296,541,29],[310,546,34],[324,537,32],[332,531,14],[350,535,-4],[380,533,-2],[402,539,0],
] as const;

// Differential weathering leaves a lip with a bench above it. The dip of the bed carries across the spurs.
const shelf = (d: number) => (smooth(d, -5, 5) - .5) * (1 - smooth(Math.abs(d), 5, 25));

/** Upper faces only, before roads, footpaths and water are cut. The survey used to choose sites stays independent. */
export function mountainCrest(x: number, z: number, h: number) {
  if (z <= 450 || h <= 54 || Math.abs(x) >= 400) return h;
  const channel = smooth(Math.abs(x - riverX(z)), 25, 76);
  if (!channel) return h;

  // Carry each spur down the face, bending with the rock. Cuts on the same axis split it into smaller outcrops.
  const along = x + (z - 525) * (.27 + .26 * gradientNoise(x * .008, z * .004))
    + 7 * gradientNoise(z * .023, x * .014 + 2.4);
  const fold = gradientNoise(x * .018, z * .012), rib = gradientNoise(along * .042 + 3.1, z * .018 + 1.9);
  const cleft = gradientNoise(along * .084 - 13, z * .036 - 5.3);
  const u = along + 9 * fold + 3.7 * rib + 1.5 * cleft;
  if (Math.abs(u) >= 400) return h;
  let lo = 0, hi = crest.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (crest[mid][0] < u) lo = mid; else hi = mid;
  }
  const [x0, z0, y0] = crest[lo], [x1, z1, y1] = crest[hi];
  const t = (u - x0) / (x1 - x0), v = t * .76 + .24 * t * t * (3 - 2 * t);
  const across = z - z0 - (z1 - z0) * v + 5 * gradientNoise(x * .033 - 12, z * .023) - 2 * cleft;
  const rise = (y0 + (y1 - y0) * v) * (1 - smooth(Math.abs(across), 1, across > 0 ? 52 : 92));
  const flanks = (8 * rib + 4 * cleft + 9 * fold) * (1 - smooth(Math.abs(across), 38, 96));
  const headlands = (1 - smooth(Math.abs(u), 364, 400)) * (1 - smooth(Math.abs(x), 365, 400));
  const weight = channel * headlands * smooth(h, 54, 108) * smooth(z, 450, 500);
  const bed = h + .41 * rise + .22 * x - .27 * (z - 490) + rib * 7 + fold * 7 + cleft * 5;
  const banks = shelf(bed - 20) * 8 + shelf(bed - 59) * 11 + shelf(bed - 105) * 10
    + shelf(bed - 144) * 8 + shelf(bed - 185) * 10 + shelf(bed - 219) * 8;
  const split = 3.8 * (1 - 2.9 * Math.abs(gradientNoise(along * .066 + 11.8, z * .031 + x * .011)))
    + 2 * gradientNoise(x * .103, z * .09);
  // The ledges fade on the exposed crest. Finer fractures extend farther down the wall into the loose stone.
  const ledges = banks * (.37 + .63 * smooth(Math.abs(across), 7, 27));
  const relief = channel * headlands * smooth(h, 54, 80) * smooth(z, 450, 470);
  return h + (rise + flanks + ledges) * weight + split * relief;
}
