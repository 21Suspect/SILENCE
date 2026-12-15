/**
 * The notice board at the cabin, read: a choice of escape plans and their parts.
 * Shown over the game in the face of the other panels (inventory.ts): quiet type on a dark ground, here a pale sheet. E, Escape or a
 * click closes it, and so does walking away from the board. Nothing here moves the game on: the panel only reads.
 */
import { keyLabel } from '../core/settings';
import { ESCAPE_PLANS } from '../sim/objectives/guide';
import { routeTabs, type RoutePicker } from './routes';

export type BoardPanelOptions = {
  routes?: RoutePicker;
  onClose?: () => void;
  lines: () => string[];
  /** Key codes that close it (the interact key, Escape). */
  closeKeys?: () => string[];
  /** The island's map as drawn for the board (the same print, pencil rings and all); shown beside the list when there is one. */
  map?: () => HTMLCanvasElement | undefined;
  /** Called each time the board is opened: the run notes that the player has read it. */
  onOpen?: () => void;
};

export function createBoardPanel(container: HTMLElement, options: BoardPanelOptions) {
  const doc = container.ownerDocument;
  let tabs: ReturnType<typeof routeTabs> | undefined;
  // Built when it is first opened, not before: most runs read the board a few times and the world is built long before the first.
  let el!: HTMLElement, paper!: HTMLElement, summary!: HTMLElement, title!: HTMLElement, list!: HTMLElement, hint!: HTMLElement, mapView!: HTMLCanvasElement, built = false;
  let heading!: HTMLElement;
  function build() {
    built = true;
    el = doc.createElement('div'); paper = doc.createElement('div'); const column = doc.createElement('div'); title = doc.createElement('h2'); summary = doc.createElement('p'); list = doc.createElement('ul'); hint = doc.createElement('div'); mapView = doc.createElement('canvas');
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Notice board');
    el.style.cssText = 'position:absolute;inset:0;z-index:30;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.45);opacity:0;transition:opacity 180ms ease;font:400 14px/1.4 system-ui,sans-serif;letter-spacing:.04em;color:#2c2a22';
    paper.className = 'sl-board-sheet';
    if (options.routes) {
      heading = doc.createElement('h2'); heading.className = 'sl-board-title';
      tabs = routeTabs(doc, options.routes, render);
      column.append(heading, tabs.el);
    }
    summary.className = 'sl-board-summary';
    title.textContent = 'Parts and repairs';
    title.style.cssText = 'margin:0 0 6px;font:600 12px/1.2 system-ui,sans-serif;letter-spacing:.26em;text-transform:uppercase;color:#4a4636';
    list.style.cssText = 'margin:0;padding:0;list-style:none';
    hint.style.cssText = 'margin-top:16px;font:600 12px/1.3 system-ui;letter-spacing:.08em;color:#4a4636;text-align:right';
    mapView.style.display = 'none';
    column.appendChild(summary); column.appendChild(title); column.appendChild(list); column.appendChild(hint); paper.appendChild(mapView); paper.appendChild(column); el.appendChild(paper); container.appendChild(el);
  }

  let shown = false, openedAt = -Infinity;
  const keys = () => options.closeKeys?.() ?? ['KeyE', 'Escape'];
  const onKey = (e: KeyboardEvent) => {
    if (shown && e.type === 'keydown' && tabs?.key(e.code)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (!shown || !keys().includes(e.code)) return;
    // Swallowed: the interact key must not also reach for whatever is behind the board, nor Escape pause the game.
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.type === 'keydown' && !e.repeat && Date.now() - openedAt > 150) close();
  };
  const onClick = (e: Event) => { e.stopPropagation(); close(); };

  function render() {
    const route = options.routes?.current(), choosing = !!options.routes && !route;
    if (options.routes) {
      heading.textContent = route ? ESCAPE_PLANS[route].title : 'Choose your escape';
      summary.textContent = route ? ESCAPE_PLANS[route].summary : 'You can change plans on your map. Repairs carry over.';
    }
    title.hidden = list.hidden = choosing;
    list.textContent = '';
    const src = options.map?.();
    if (src) { mapView.width = src.width; mapView.height = src.height; mapView.getContext('2d')?.drawImage(src, 0, 0); mapView.style.display = 'block'; } else mapView.style.display = 'none';
    const lines = options.lines();
    for (const text of choosing ? [] : lines.length ? lines : ['Nothing is listed.']) {
      const li = doc.createElement('li');
      // "# Heading" starts a group (boardLines): a small caps line, no rule.
      if (text.startsWith('# ')) { li.textContent = text.slice(2); li.style.cssText = 'padding:8px 0 3px;font:600 11px/1.3 system-ui,sans-serif;letter-spacing:.2em;text-transform:uppercase;color:#4a4636'; list.appendChild(li); continue; }
      const cut = text.indexOf(':');
      li.style.cssText = 'padding:3px 0;border-bottom:1px dashed rgba(70,60,40,.35)';
      if (cut > 0) { const name = doc.createElement('b'), where = doc.createElement('span'); name.textContent = text.slice(0, cut + 1); name.style.cssText = 'font-weight:600;color:#2c2a22'; where.textContent = text.slice(cut + 1); where.style.color = '#4a4636'; li.appendChild(name); li.appendChild(where); }
      else li.textContent = text;
      list.appendChild(li);
    }
    // The numbered tabs take precedence over a binding on the same key.
    const closeKey = keys().find(code => !tabs || !/^Digit[123]$/.test(code)) ?? 'Escape';
    const control = typeof matchMedia !== 'undefined' && matchMedia('(pointer:coarse)').matches ? 'Tap the page' : keyLabel(closeKey);
    hint.textContent = control + ' to close';
  }
  function open() {
    if (shown) return;
    if (!built) build();
    shown = true; openedAt = Date.now(); paper.scrollTop = 0; tabs?.refresh(); render(); options.onOpen?.();
    el.style.display = 'flex'; void el.offsetWidth; el.style.opacity = '1';
    doc.defaultView?.addEventListener('keydown', onKey, true); doc.defaultView?.addEventListener('keyup', onKey, true);
    el.addEventListener('click', onClick);
  }
  function close() {
    if (!shown) return;
    shown = false; el.style.opacity = '0';
    doc.defaultView?.removeEventListener('keydown', onKey, true); doc.defaultView?.removeEventListener('keyup', onKey, true);
    el.removeEventListener('click', onClick);
    options.onClose?.();
    setTimeout(() => { if (!shown) el.style.display = 'none'; }, 200);
  }
  return {
    open, close,
    /** Close when the player walks off; refresh the lines while it is up. `distance` is metres to the board. */
    update(distance: number) { if (shown && distance > 4.2) close(); },
    get isOpen() { return shown; },
    get text() { return list.textContent ?? ''; },
    dispose() { close(); if (built) el.remove(); },
  };
}
export type BoardPanel = ReturnType<typeof createBoardPanel>;
