import { noiseGrade, NOISE } from '../noise/noise-scale';
import type { NoiseEvent } from './creature-brain';

/**
 * Daylight noises are remembered for dusk. The only immediate response is a
 * distant call. A single loud alarm or a sustained run can disturb the den,
 * but walking, a stray hurried step and a generator left running cannot keep
 * setting it off.
 */
export function createLairWarning(random: () => number) {
  let answered = 0, due = Infinity, available = 0, last = -Infinity, burst = 0;
  let running = false, previousDay = -1;
  return {
    update(now: number, day: number, quiet: boolean, noises: readonly NoiseEvent[], machinery: boolean) {
      if (day !== previousDay) {
        previousDay = day;
        answered = available = burst = 0; last = -Infinity; due = Infinity; running = false;
      }
      if (quiet) {
        due = Infinity; burst = 0; last = -Infinity; running = false;
        return false;
      }
      const start = machinery && !running;
      running = machinery;
      if (answered >= 2 || now < available) return false;
      if (now >= due) {
        answered++; due = Infinity; available = now + 100 + random() * 45;
        return true;
      }
      if (due !== Infinity) return false;
      if (now - last > 1.1) burst = 0;
      let disturb = start;
      for (const n of noises) {
        if (noiseGrade(n.loudness, n.sustained) === 'faint') continue;
        if (n.sustained || n.loudness >= NOISE.bell) disturb = true;
        // Simultaneous events from a single action count once.
        if (now - last > .12) { last = now; burst++; }
      }
      if (disturb || burst >= 5) { due = now + 1.4 + random() * 2.2; burst = 0; }
      return false;
    },
  };
}
