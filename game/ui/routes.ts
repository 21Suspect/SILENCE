import { EXITS, EXIT_NAME } from '../sim/objectives/guide';
import type { Exit } from '../sim/objectives/objectives';

export type RoutePicker = { current: () => Exit; choose: (route: Exit) => void };

/** Same three choices on the field map and the cabin notice. Each player tracks a route independently. */
export function routeTabs(doc: Document, picker: RoutePicker, changed: () => void, dark = false) {
  const el = doc.createElement('div'), ink = dark ? '#e7dfc9' : '#392f22', paper = dark ? '#191a16' : '#d8d1b9';
  el.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;padding:2px 0 14px;max-width:96vw';
  const select = (i: number) => { picker.choose(EXITS[i]); refresh(); changed(); };
  const buttons = EXITS.map((route, i) => {
    const b = doc.createElement('button'); b.type = 'button'; b.textContent = (i + 1) + '  ' + EXIT_NAME[route];
    b.style.cssText = `cursor:pointer;flex:auto;padding:9px 7px;font:600 11px system-ui;letter-spacing:.08em;text-transform:uppercase;border:1px solid ${ink}66`;
    b.addEventListener('click', e => { e.stopPropagation(); select(i); });
    el.appendChild(b); return b;
  });
  function refresh() {
    buttons.forEach((b, i) => {
      const active = EXITS[i] === picker.current();
      b.style.color = active ? paper : ink; b.style.background = active ? ink : 'transparent';
      b.setAttribute('aria-pressed', String(active));
    });
  }
  refresh();
  return { el, refresh, key(code: string) {
    if (!/^Digit[123]$/.test(code)) return false;
    select(Number(code[5]) - 1); return true;
  } };
}
