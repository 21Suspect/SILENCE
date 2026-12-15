import { ESCAPE_PLANS, EXITS, EXIT_NAME } from '../sim/objectives/guide';
import type { Exit } from '../sim/objectives/objectives';

export type RoutePicker = { current: () => Exit | undefined; choose: (route: Exit) => void };

// Ink silhouettes on the survey. Each choice can be made with its number, a click or a tap.
const paths: Record<Exit, string> = {
  boat: 'M3 13h21l5-3-4 8H7z M10 13l2-7h6l4 7 M16 6V3 M3 22q3-3 6 0t6 0 6 0 6 0',
  mine: 'M3 19V9l4-5h18l4 5v10 M8 18V9h16v9 M10 4v5m12-5v5 M14 13l-6 10m10-10 6 10 M12 17h8m-10 4h12',
  helicopter: 'M2 7l12 5h4l2-4h5q5 1 5 7l-4 2h-9l-4-4L2 10z M2 7V4m18 4V4M11 4h18 M24 8v5h5 M19 17l-2 4m9-4v4m-12 0h14l2-1',
};

/** Same three choices on the field map and the cabin notice. Each player tracks a route independently. */
export function routeTabs(doc: Document, picker: RoutePicker, changed: () => void, map = false) {
  const el = doc.createElement('div');
  el.className = 'sl-route-tabs';
  const select = (i: number) => { picker.choose(EXITS[i]); refresh(); changed(); };
  const buttons = EXITS.map((route, i) => {
    const b = doc.createElement('button'); b.type = 'button';
    if (map) {
      const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = doc.createElementNS(svg.namespaceURI, 'path');
      svg.setAttribute('viewBox', '0 0 32 26'); svg.setAttribute('aria-hidden', 'true');
      path.setAttribute('d', paths[route]); svg.appendChild(path);
      const key = doc.createElement('kbd'); key.textContent = String(i + 1);
      b.append(svg, key);
    } else {
      const key = doc.createElement('kbd'); key.textContent = String(i + 1); b.appendChild(key);
    }
    const name = doc.createElement('span'), info = doc.createElement('small');
    name.textContent = EXIT_NAME[route]; info.textContent = ESCAPE_PLANS[route].choice;
    b.append(name, info);
    b.addEventListener('click', e => { e.stopPropagation(); select(i); });
    el.appendChild(b); return b;
  });
  function refresh() {
    const selected = picker.current();
    el.className = 'sl-route-tabs' + (selected ? '' : ' choosing');
    buttons.forEach((b, i) => {
      const active = EXITS[i] === selected;
      b.setAttribute('aria-pressed', String(active));
    });
  }
  refresh();
  return { el, refresh, key(code: string) {
    if (!/^Digit[123]$/.test(code)) return false;
    select(Number(code[5]) - 1); return true;
  } };
}
