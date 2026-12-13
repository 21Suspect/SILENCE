import { idsKey, ringedPlaceIds, type MapItem } from '../sim/world/map-shapes';
import { routeTabs, type RoutePicker } from './routes';
import { placeOf } from '../sim/world/places';
import type { Goal, Point } from '../sim/objectives/guide';
import { loadMapData, renderMap, runSliced, paintPencil, paintHere, type MapSheet } from './map-art';

/** Seconds the sheet takes to unfold and fade in or out. */
export const MAP_FADE = .4;
/** The sheet is about 70% of the window's height (a map on the table, not the whole screen); its width is the island's own shape plus the legend strip (map-art.ts). */
export const SHEET_HEIGHT = .7, SHEET_MIN_HEIGHT = 480, STRIP = 236, ISLAND_ASPECT = 1.11;
export function sheetBox(cw: number, ch: number) {
  let h = Math.max(SHEET_MIN_HEIGHT, ch * SHEET_HEIGHT), w = h * ISLAND_ASPECT + STRIP;
  if (w > cw * .94) { w = cw * .94; h = (w - STRIP) / ISLAND_ASPECT; }
  if (h > ch * .94) { h = ch * .94; w = h * ISLAND_ASPECT + STRIP; }
  return { w: Math.round(w), h: Math.round(h) };
}

export type IslandMapOptions = {
  routes?: RoutePicker;
  /** Called as it opens and closes, so the engine can free the mouse and take it back. */
  onOpenChange?: (open: boolean) => void;
};
type Friend = Point & { down?: boolean; slot?: number };
const coats = ['#b4721c', '#205f76', '#913925', '#475423'];

/**
 * The paper map: opened and closed with M. It is the survey sheet of game/ui/map-art.ts, drawn from this run's layout, in slices after
 * start. Opening a little early leaves the survey in its slices. What is shown is that picture and what changes: the pencil
 * rings round places you searched and left gear at and a red cross where the player stands, wherever that is (it once showed only
 * inside a named place, and the user could not tell where they were going). The game goes on while it is open.
 */
export function createIslandMap(container: HTMLElement, o: IslandMapOptions = {}) {
  const style = document.createElement('style');
  style.textContent = `
  .sl-map{position:absolute;inset:0;z-index:26;display:flex;flex-direction:column;align-items:center;justify-content:center;background:rgba(6,6,5,.79);opacity:0;pointer-events:none;transition:opacity ${MAP_FADE}s ease}
  .sl-map.open{opacity:1;pointer-events:auto}
  .sl-map canvas{display:block;transform:rotate(-.5deg) scale(.96);transition:transform ${MAP_FADE}s cubic-bezier(.2,.8,.2,1);filter:drop-shadow(0 12px 28px rgba(0,0,0,.75))}
  .sl-map.open canvas{transform:rotate(-.5deg) scale(1)}`;
  document.head.appendChild(style);
  const root = document.createElement('div'); root.className = 'sl-map'; root.setAttribute('aria-hidden', 'true'); root.inert = true;
  const view = document.createElement('canvas'), frame = document.createElement('div');
  frame.style.cssText = 'position:relative;overflow:hidden;touch-action:none;flex:none;user-select:none';
  frame.appendChild(view);
  const tabs = o.routes && routeTabs(document, o.routes, () => { drawnKey = '#'; }, true);
  const top = document.createElement('div');
  top.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:6px;max-width:98vw;margin-bottom:8px;flex-wrap:wrap';
  if (tabs) { tabs.el.style.padding = '0'; top.append(tabs.el); }
  const zoom = document.createElement('button'), close = document.createElement('button');
  for (const [btn, title, symbol] of [[zoom, 'Zoom to my position', '+'], [close, 'Close map', '×']] as const) {
    btn.style.cssText = 'width:34px;height:34px;font:18px system-ui;color:#e7dfc9;border:1px solid #e7dfc966;background:#191a16;cursor:pointer';
    btn.type = 'button'; btn.title = title; btn.setAttribute('aria-label', title); btn.textContent = symbol;
    top.append(btn);
  }
  root.append(top);
  const note = document.createElement('div'); note.style.cssText = 'text-align:center;max-width:92vw;color:#e3ddca;font:500 13px/1.45 system-ui;letter-spacing:.04em;margin-top:14px';
  const checklist = document.createElement('div');
  checklist.style.cssText = 'text-align:center;max-width:94vw;color:#b1bfaf;font:11px/1.45 ui-monospace,monospace;margin-top:5px';
  root.append(frame, note, checklist); container.appendChild(root);

  let sheet: MapSheet | undefined, sheetKey = '', building: string | undefined, open = false, disposed = false;
  let ringKey = '', ringIds: Set<string> = new Set(), drawnKey = '#', started = false;
  const here = { x: 0, z: 0 };
  let heading = 0, goal: Goal | undefined, friends: readonly Friend[] = [], ping: Point | undefined;
  let dropped: readonly Point[] = [], progress: string[] = [], checked: readonly string[] = [], slip = '';
  let magnified = false, shiftX = 0, shiftY = 0;
  let pan: { id: number; x: number; y: number; ox: number; oy: number } | undefined;
  const zoomBy = () => frame.clientWidth < 540 ? 2.8 : 2;
  function panTo(x: number, y: number) {
    const z = magnified ? zoomBy() : 1;
    shiftX = Math.max(frame.clientWidth * (1 - z), Math.min(0, x));
    shiftY = Math.max(frame.clientHeight * (1 - z), Math.min(0, y));
    view.style.transformOrigin = '0 0';
    view.style.transform = magnified ? `translate(${shiftX}px,${shiftY}px) scale(${z})` : '';
  }
  function zoomToPlayer(on: boolean) {
    if (on && !sheet) return;
    magnified = on; pan = undefined;
    zoom.textContent = on ? '−' : '+';
    zoom.title = on ? 'View island' : 'Zoom to my position'; zoom.setAttribute('aria-label', zoom.title);
    view.style.cursor = on ? 'grab' : 'zoom-in';
    const [x, y] = sheet?.proj.toCanvas(here.x, here.z) ?? [0, 0];
    panTo(frame.clientWidth * (.5 - zoomBy() * x / view.width), frame.clientHeight * (.5 - zoomBy() * y / view.height));
  }
  const sheetSize = () => {
    const cw = Math.max(320, container.clientWidth || innerWidth), ch = Math.max(240, container.clientHeight || innerHeight);
    const side = Math.floor(Math.min(cw * .94, Math.max(135, ch - 163)));
    const compact = cw < 640 || ch < 560;
    const { w, h } = compact ? { w: Math.max(side, 680), h: Math.max(side, 680) } : sheetBox(cw, Math.max(135, ch - 152));
    // At 2× zoom the lettering needs two samples per CSS pixel, including
    // on a normal desktop monitor. Keep the existing three-megapixel ceiling.
    const dpr = Math.min(Math.sqrt(3e6 / (w * h)), compact ? Math.min(devicePixelRatio || 1, 1.45) : 2);
    return { w: Math.round(w), h: Math.round(h), side: compact ? side : 0, dpr, style: compact ? 'board' as const : 'sheet' as const };
  };
  const keyOf = (s: ReturnType<typeof sheetSize>) => `${s.style}${s.w}x${s.h}@${s.dpr.toFixed(2)}`;
  const sizeFrame = (s: ReturnType<typeof sheetSize>) => {
    frame.style.width = view.style.width = (s.side || s.w) + 'px';
    frame.style.height = view.style.height = (s.side || s.h) + 'px';
  };
  const install = (s: ReturnType<typeof sheetSize>, made: MapSheet) => {
    sheet = made; sheetKey = keyOf(s);
    view.width = made.canvas.width; view.height = made.canvas.height; drawnKey = '#';
    sizeFrame(sheetSize()); zoomToPlayer(magnified);
  };

  function ensure() {
    const s = sheetSize(), key = keyOf(s);
    sizeFrame(s);
    if (sheet && key === sheetKey) { building = undefined; return; }
    if (building === key) return;
    if (!sheet) note.textContent = 'Unfolding the survey…';
    building = key;
    void loadMapData().then(data => runSliced(g => renderMap(data, s, g))).then(made => { if (!disposed && building === key) { building = undefined; install(s, made); if (open) paint(); } });
  }

  /** The picture on show: the cached sheet, the rings, the cross. One blit and a few strokes, and only when they change. */
  function paint() {
    if (!sheet) return;
    // The cross to the nearest sheet pixel: standing still draws nothing again.
    const [px, py] = sheet.proj.toCanvas(here.x, here.z), key = `${ringKey}@${Math.round(px)},${Math.round(py)},${Math.round(heading * 32)},${friends.map(f => (f.slot ?? 1) + '/' + Math.round(f.x) + '/' + Math.round(f.z) + (f.down ? '+' : ''))}`;
    const line = slip || goal?.title || '';
    if (line !== note.textContent) note.textContent = line;
    const list = progress.join('  ·  ');
    if (checklist.textContent !== list) checklist.textContent = list;
    if (key === drawnKey) return;
    drawnKey = key;
    const g = view.getContext('2d')!;
    g.clearRect(0, 0, view.width, view.height);
    g.drawImage(sheet.canvas, 0, 0);
    const k = sheet.k, proj = sheet.proj;
    paintPencil(g, sheet, ringIds);
    g.save(); g.strokeStyle = '#215244'; g.lineWidth = 2.2 * k; g.lineCap = 'round';
    for (const id of checked) {
      const place = placeOf(id); if (!place || ringIds.has(id)) continue;
      const [x, y] = proj.toCanvas(place.x, place.z);
      g.beginPath(); g.moveTo(x - 9 * k, y + 4 * k); g.lineTo(x - 5 * k, y + 8 * k); g.lineTo(x + 4 * k, y - 6 * k);
      g.strokeStyle = '#f6e8cd'; g.lineWidth = 4 * k; g.stroke();
      g.strokeStyle = '#215244'; g.lineWidth = 2.2 * k; g.stroke();
    }
    g.restore();
    g.save();
    for (const p of friends) {
      const [x, y] = proj.toCanvas(p.x, p.z);
      if (p.down) continue;
      g.beginPath(); g.arc(x, y, 4.7 * k, 0, Math.PI * 2); g.fillStyle = coats[p.slot ?? 1] ?? coats[1]; g.fill(); g.strokeStyle = '#efe7d1'; g.lineWidth = 1.3 * k; g.stroke();
    }
    for (const p of dropped) {
      const [x, y] = proj.toCanvas(p.x, p.z);
      g.fillStyle = '#793720'; g.fillRect(x - k * 3, y - k * 3, k * 6, k * 6);
      g.strokeStyle = '#ebe0be'; g.lineWidth = k; g.strokeRect(x - k * 3, y - k * 3, k * 6, k * 6);
    }
    if (ping) {
      const [x, y] = proj.toCanvas(ping.x, ping.z);
      g.save();
      g.setLineDash([]); g.translate(x, y); g.rotate(Math.PI / 4); g.fillStyle = '#224f60'; g.strokeStyle = '#efe7d1';
      g.fillRect(-6 * k, -6 * k, 12 * k, 12 * k); g.strokeRect(-6 * k, -6 * k, 12 * k, 12 * k);
      g.restore();
    }
    paintHere(g, sheet, here, heading);
    // Draw the first-aid symbol last so the hiker's own distress mark or a
    // teammate standing over their jacket can't conceal the rescue.
    for (const p of friends) if (p.down) {
      const [x,y] = proj.toCanvas(p.x,p.z);
      g.beginPath(); g.arc(x,y,8*k,0,Math.PI*2); g.fillStyle='#653724';g.fill();
      g.strokeStyle='#efe7d1';g.lineWidth=k;g.stroke();g.fillStyle='#fff4d8';
      g.fillRect(x-1.6*k,y-5.5*k,3.2*k,11*k);g.fillRect(x-5.5*k,y-1.6*k,11*k,3.2*k);
    }
    g.restore();
  }

  const api = {
    get isOpen() { return open; },
    shortcut(code: string) {
      if (!open) return false;
      if (code === 'Equal' || code === 'NumpadAdd') { zoomToPlayer(true); return true; }
      if (code === 'Minus' || code === 'NumpadSubtract') { zoomToPlayer(false); return true; }
      return !!tabs?.key(code);
    },
    open() {
      if (open || disposed) return;
      tabs?.refresh(); ensure(); zoomToPlayer(false); paint();
      open = true; root.inert = false; root.classList.add('open'); root.setAttribute('aria-hidden', 'false'); o.onOpenChange?.(true);
    },
    close() {
      if (!open) return;
      open = false; root.inert = true; root.classList.remove('open'); root.setAttribute('aria-hidden', 'true'); o.onOpenChange?.(false);
    },
    toggle() { if (open) api.close(); else api.open(); },
    /** The player's ground position and what the run holds; call a few times a second. Draws only when the rings change or the cross moves. */
    update(x: number, z: number, items?: Record<string, MapItem>, yaw = 0, next?: Goal, crew: readonly Friend[] = [], mark?: Point, gear: readonly Point[] = [], steps: string[] = [], searched: readonly string[] = [], lastNote = '') {
      if (checked.length !== searched.length || searched.some((id, i) => checked[i] !== id)) drawnKey = '#';
      checked = searched; slip = lastNote;
      if (ping?.x !== mark?.x || ping?.z !== mark?.z) drawnKey = '#';
      if (gear.length !== dropped.length || gear.some((p, i) => p.x !== dropped[i].x || p.z !== dropped[i].z)) drawnKey = '#';
      ping = mark; dropped = gear; progress = steps;
      heading = yaw; goal = next; friends = crew;
      const ids = ringedPlaceIds(items), key = idsKey(ids);
      if (key !== ringKey) { ringKey = key; ringIds = ids; }
      here.x = x; here.z = z;
      if (!started && !disposed) { started = true; ensure(); }
      if (open) paint();
    },
    dispose() {
      disposed = true;
      window.removeEventListener('resize', resized);
      if (open) o.onOpenChange?.(false);
      root.remove(); style.remove();
    },
  };
  function resized() { if (open) { ensure(); zoomToPlayer(magnified); } }
  window.addEventListener('resize', resized);
  frame.addEventListener('click', e => { e.stopPropagation(); if (!magnified) zoomToPlayer(true); });
  frame.addEventListener('pointerdown', e => {
    if (!magnified || !e.isPrimary) return;
    frame.setPointerCapture(e.pointerId);
    pan = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: shiftX, oy: shiftY };
    view.style.transition = 'none'; view.style.cursor = 'grabbing';
  });
  frame.addEventListener('pointermove', e => {
    if (pan && e.pointerId === pan.id) panTo(pan.ox + e.clientX - pan.x, pan.oy + e.clientY - pan.y);
  });
  frame.addEventListener('lostpointercapture', () => { pan = undefined; view.style.transition = ''; view.style.cursor = magnified ? 'grab' : 'zoom-in'; });
  frame.addEventListener('wheel', e => { e.preventDefault(); if ((e.deltaY < 0) !== magnified) zoomToPlayer(!magnified); }, { passive: false });
  zoom.addEventListener('click', e => { e.stopPropagation(); zoomToPlayer(!magnified); });
  root.addEventListener('click', () => api.close());
  return api;
}
