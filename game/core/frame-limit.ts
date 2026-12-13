/** A cumulative deadline avoids halving a 75 Hz display to 37.5 fps under the 60 cap.
 * A late frame can spend one refresh of slack. Pauses never generate a catch-up burst. */
export function createFrameLimit() {
  let next = -Infinity, lastCap = 0;
  return (now: number, cap: number) => {
    if (cap <= 0) { next = -Infinity; lastCap = 0; return true; }
    const interval = 1000 / cap;
    if (lastCap !== cap || now - next > interval || now < next - 2 * interval) next = now;
    lastCap = cap;
    if (now + .45 < next) return false;
    next += interval;
    return true;
  };
}
