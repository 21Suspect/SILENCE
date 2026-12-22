import { ESCAPE_PLANS, type Point, type ProgressRow } from '../sim/objectives/guide';
import type { MapItem } from '../sim/world/map-shapes';
import { islandName } from './map-art';
import { routeTabs, type RoutePicker } from './routes';

export type MapFrame = Point & {
  yaw: number; checks: ProgressRow[];
  day: string; clock: string;
  items?: Record<string, MapItem>; searched?: readonly string[]; slip?: string;
  crew: readonly (Point & { down?: boolean; slot?: number })[];
  mark?: Point; dropped: readonly Point[];
  /** Unopened tool cases seen from the lookout. */
  seen?: readonly Point[];
};

/** A choice of escapes, personal discoveries and a list of repairs.
 * Opening a case may add evidence, but never chooses the next outing. */
export function createMapJournal(container: HTMLElement, routes: RoutePicker, changed: () => void) {
  const doc = container.ownerDocument;
  function make<K extends keyof HTMLElementTagNameMap>(tag: K, name: string, label?: string) {
    const node = doc.createElement(tag); node.className = 'sl-map' + (name && '-' + name);
    if (label) node.textContent = label;
    return node;
  }
  const button = (name: string, title: string) => {
    const el = make('button', name); el.title = title; el.setAttribute('aria-label', title); el.type = 'button'; return el;
  };
  const root = make('div', ''), book = make('div', 'book'), chart = make('div', 'chart');
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Island map and escape plans');
  root.setAttribute('aria-hidden', 'true'); root.inert = true;
  const frame = make('div', 'frame'), view = make('canvas', 'view');
  const loading = make('span', 'loading', 'Unfolding the survey…');
  view.setAttribute('aria-label', islandName() + ' island survey, north up'); frame.append(view, loading);

  const bar = make('div', 'bar'), key = make('div', 'legend');
  const symbol = (name: string, label: string) => {
    const entry = make('span', name, label); key.appendChild(entry); return entry;
  };
  symbol('you', 'You');
  symbol('trail', 'Main trail');
  symbol('road', 'Road'); symbol('path', 'Path'); symbol('ford', 'Crossing');
  const searched = symbol('searched', 'Searched'), left = symbol('left', 'Gear left'), dropped = symbol('drop', 'Dropped');
  const crew = symbol('crew', 'Crew'), mark = symbol('mark', 'Signal'), help = symbol('aid', 'Help');
  const seen = symbol('seen', 'Seen from the lookout');
  // Said on the sheet's own key, so nobody has to be told the map takes a pin.
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const pinned = symbol('pin', '');
  const zoom = button('zoom', 'Zoom to my position');
  bar.append(key, zoom); chart.append(frame, bar);

  const panel = make('section', 'journal'), head = make('div', 'head'), close = button('close', 'Close map');
  close.textContent = '×';
  head.append(make('h2', 'name', islandName()), close);
  const pages = make('div', 'pages'), mission = make('div', 'mission'), summary = make('p', 'summary');
  const tabs = routeTabs(doc, routes, () => { pages.scrollTop = 0; changed(); }, true);
  const heading = make('h3', 'label'), title = make('h3', 'action');
  mission.append(heading, tabs.el, title, summary);
  const slip = make('aside', 'slip'), clue = make('p', 'clue');
  slip.append(make('h4', 'label', 'Packing slip'), clue);
  const checks = make('section', 'checks'), list = make('ul', 'list');
  checks.append(make('h3', 'label', 'Checklist'), list);
  const time = make('div', 'time'), day = make('span', 'day'), clock = make('span', 'clock');
  time.append(day, clock);
  pages.append(mission, checks, slip); panel.append(head, pages, time);
  book.append(chart, panel); root.appendChild(book); container.appendChild(root);

  function write(el: HTMLElement, text = '') { if (text !== el.textContent) el.textContent = text; }
  function show(el: HTMLElement, visible: boolean) { if (el.hidden === visible) el.hidden = !visible; }
  let previous: readonly ProgressRow[] = [];
  function update(data: MapFrame, hasRings: boolean, hasPin = false) {
    write(pinned, hasPin ? 'Your pin' : touch ? 'Tap to pin' : 'Click to pin');
    const selected = routes.current(), plan = selected && ESCAPE_PLANS[selected], steps = data.checks;
    write(heading, plan ? 'Escape plan' : 'Choose your escape');
    write(title, plan?.title);
    show(title, !!plan); show(checks, !!plan);
    write(summary, plan?.summary ?? 'You can switch plans at any time. Repairs carry over.');
    show(slip, !!data.slip); write(clue, data.slip);
    write(day, data.day); write(clock, data.clock);
    show(searched, !!data.searched?.length);
    show(left, hasRings); show(dropped, !!data.dropped.length); show(seen, !!data.seen?.length);
    show(crew, data.crew.some(p => !p.down)); show(mark, !!data.mark); show(help, data.crew.some(p => !!p.down));
    if (steps.length !== previous.length || steps.some((r, i) => r.label !== previous[i].label || r.state !== previous[i].state || r.done !== previous[i].done)) {
      previous = steps;
      list.replaceChildren(...steps.map(step => {
        const li = make('li', step.done ? 'done' : 'todo');
        li.append(make('span', 'item', step.label), make('span', 'state', step.state)); return li;
      }));
    }
  }
  return { root, book, frame, view, loading, close, zoom, tabs, pages, update };
}
