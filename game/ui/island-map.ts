import { idsKey, ringedPlaceIds } from '../sim/world/map-shapes';
import { placeOf } from '../sim/world/places';
import type { RoutePicker } from './routes';
import { createMapJournal, type MapFrame } from './map-journal';
import { loadMapData, renderMap, runSliced, paintPencil, paintHere, paintSeen, paintPin, type MapSheet } from './map-art';
import { createPressTracker, placePin, PIN_REACH, PIN_TOUCH_REACH, type Pin } from './map-pin';
import { MAP_BOUNDS } from '../sim/world/map-shapes';

const coats = ['#b4721c', '#205f76', '#913925', '#475423'];
const ASPECT = 1.12;
/** The keyboard's own crosshair moves with the arrows, north being up the sheet (-z). */
const ARROWS: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** Keep the entire coast visible, with the notes beside it on landscape displays
 * and underneath on a phone. Only the notes and the key can scroll. */
export function sheetBox(cw: number, ch: number) {
  const stacked = cw < 730 && ch > cw * .89;
  const room = Math.floor(cw * (cw < 900 ? .97 : .94));
  const high = Math.floor(ch * (ch < 740 || stacked ? .96 : .9));
  const bar = cw < 960 || ch < 570 ? 40 : 48;
  const notes = stacked ? 0 : Math.min(Math.max(286, Math.round(cw * .25)), 420, Math.floor(room * .49));
  const w = Math.floor(Math.min(room - notes, (stacked ? high * .54 : high - bar) * ASPECT, 1140));
  const h = Math.round(w / ASPECT);
  return { w, h, bar, notes: stacked ? w : notes, height: stacked ? high : h + bar, stacked };
}

export type IslandMapOptions = {
  routes: RoutePicker;
  mapKey: () => string;
  onOpenChange?: (open: boolean) => void;
};

export function createIslandMap(container: HTMLElement, o: IslandMapOptions) {
  const journal = createMapJournal(container, o.routes, () => { zoomAt(false); });
  const { root, book, frame, view, tabs, zoom, close } = journal;
  let sheet: MapSheet | undefined, sheetKey = '', building: string | undefined, open = false, disposed = false;
  let data: MapFrame | undefined, drawnKey = '', started = false;
  let magnified = false, shiftX = 0, shiftY = 0;
  let pan: { id: number; x: number; y: number; ox: number; oy: number } | undefined;
  // The player's own pin, this browser's only (the compass strip points to it), and the keyboard's crosshair once an arrow is used.
  let pin: Pin | undefined, cursor: Pin | undefined;
  const press = createPressTracker();
  const zoomBy = () => frame.clientWidth < 540 ? 2.8 : 2;
  function panTo(x: number, y: number) {
    const z = magnified ? zoomBy() : 1;
    shiftX = Math.max(frame.clientWidth * (1 - z), Math.min(0, x));
    shiftY = Math.max(frame.clientHeight * (1 - z), Math.min(0, y));
    view.style.transform = magnified ? `translate(${shiftX}px,${shiftY}px) scale(${z})` : '';
  }
  function zoomAt(on: boolean, point?: MouseEvent) {
    if (on && (!sheet || !data)) return;
    magnified = on; pan = undefined;
    zoom.textContent = on ? '−  Full island' : '+  Zoom to me';
    zoom.title = on ? 'View the full island' : 'Zoom to my position'; zoom.setAttribute('aria-label', zoom.title);
    view.style.cursor = on ? 'grab' : 'crosshair';
    if (!on || !sheet || !data) return panTo(0, 0);
    const [px, py] = sheet.proj.toCanvas(data.x, data.z), rect = frame.getBoundingClientRect();
    const x = point ? (point.clientX - rect.left) / rect.width : px / view.width;
    const y = point ? (point.clientY - rect.top) / rect.height : py / view.height;
    panTo(frame.clientWidth * (.5 - zoomBy() * x), frame.clientHeight * (.5 - zoomBy() * y));
  }
  function ensure() {
    const box = sheetBox(container.clientWidth || innerWidth, container.clientHeight || innerHeight);
    book.classList.toggle('stacked', box.stacked);
    for (const [param, value] of Object.entries(box)) {
      if (typeof value === 'number') book.style.setProperty('--' + param, value + 'px');
    }
    // A small screen still needs a legible print to zoom into. Cap the backing
    // canvas at three megapixels and let the browser fit it to the frame.
    const w = Math.max(530, box.w), h = Math.round(w / ASPECT);
    const s = { w, h, dpr: Math.min(2, Math.sqrt(3e6 / (w * h))), style: 'field' as const };
    const key = w + 'x' + h;
    if (sheet && key === sheetKey) { building = undefined; return; }
    if (building === key) return;
    building = key;
    void loadMapData().then(map => runSliced(g => renderMap(map, s, g))).then(made => {
      if (disposed || building !== key) return;
      sheet = made; sheetKey = key; building = undefined; drawnKey = '';
      view.width = made.canvas.width; view.height = made.canvas.height;
      journal.loading.hidden = true;
      if (open) { zoomAt(magnified); paint(); }
    });
  }

  /** Stamp only public leads and discoveries. The changing heading doesn't
   * invalidate the print, and a new hint doesn't require a new chart. */
  function paint() {
    if (!data) return;
    const { x, z, yaw, items, searched: checked = [], crew: friends, mark: ping, dropped, seen = [] } = data;
    const ringIds = ringedPlaceIds(items);
    journal.update(data, !!ringIds.size, !!pin);
    if (!sheet) return;
    const [px, py] = sheet.proj.toCanvas(x, z);
    const positions = (points: readonly {x:number; z:number}[]) => points.map(p => Math.round(p.x) + '/' + Math.round(p.z));
    const key = [Math.round(px), Math.round(py), Math.round(yaw * 32), idsKey(ringIds), checked.join('|'),
      positions(friends), friends.map(f => (f.slot ?? 1) + (f.down ? '+' : '-')), ping?.x, ping?.z, positions(dropped), positions(seen), pin?.x, pin?.z, cursor?.x, cursor?.z].join(';');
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
    paintSeen(g, sheet, seen);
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
    if (pin) paintPin(g, sheet, pin);
    if (cursor) {
      const [x, y] = proj.toCanvas(cursor.x, cursor.z);
      g.strokeStyle = '#215244'; g.lineWidth = 1.6 * k; g.beginPath();
      for (const [ax, ay] of Object.values(ARROWS)) { g.moveTo(x + ax * 5 * k, y + ay * 5 * k); g.lineTo(x + ax * 14 * k, y + ay * 14 * k); }
      g.stroke();
    }
    paintHere(g, sheet, data, yaw);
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

  /** Where a point of the island is on the screen now, after the sheet's pan and zoom. */
  function onScreen(at: Pin) {
    const rect = view.getBoundingClientRect(), [x, y] = sheet!.proj.toCanvas(at.x, at.z);
    return { x: rect.left + x * rect.width / view.width, y: rect.top + y * rect.height / view.height };
  }
  /** A click or a tap on the sheet (never a drag): drop the pin there, or lift it if that is where it is. */
  function pinAt(clientX: number, clientY: number, reach: number) {
    const rect = view.getBoundingClientRect();
    if (!sheet || !data || !rect.width) return;
    const [x, z] = sheet.proj.toWorld((clientX - rect.left) * view.width / rect.width, (clientY - rect.top) * view.height / rect.height);
    const drawn = pin && onScreen(pin);
    pin = placePin(pin, { x, z }, drawn && Math.hypot(drawn.x - clientX, drawn.y - clientY), reach);
    cursor = undefined; paint();
  }
  /** The same without a pointer: arrows move a crosshair (from the pin, or from where you stand), Enter drops or lifts. */
  function nudge(dx: number, dz: number) {
    if (!sheet || !data) return;
    const from = cursor ?? pin ?? data, stride = magnified ? 20 : 40, b = MAP_BOUNDS;
    cursor = { x: Math.max(b.x0, Math.min(b.x1, from.x + dx * stride)), z: Math.max(b.z0, Math.min(b.z1, from.z + dz * stride)) };
    if (magnified) {
      const [x, y] = sheet.proj.toCanvas(cursor.x, cursor.z);
      panTo(frame.clientWidth * (.5 - zoomBy() * x / view.width), frame.clientHeight * (.5 - zoomBy() * y / view.height));
    }
    paint();
  }
  function pinAtCursor() {
    if (!sheet || !data) return;
    const at = cursor ??= { x: data.x, z: data.z }, to = onScreen(at), drawn = pin && onScreen(pin);
    pin = placePin(pin, at, drawn && Math.hypot(drawn.x - to.x, drawn.y - to.y));
    paint();
  }

  const api = {
    get isOpen() { return open; },
    /** Where the player pinned, in world metres: kept until it is clicked again. */
    get pin() { return pin; },
    shortcut(code: string) {
      if (!open) return false;
      const arrow = ARROWS[code];
      if (arrow) { nudge(...arrow); return true; }
      // A focused button keeps Enter for itself.
      if (code === 'Enter' || code === 'NumpadEnter') { if (container.ownerDocument?.activeElement?.tagName === 'BUTTON') return false; pinAtCursor(); return true; }
      if (code === 'Equal' || code === 'NumpadAdd') { zoomAt(true); return true; }
      if (code === 'Minus' || code === 'NumpadSubtract') { zoomAt(false); return true; }
      return tabs.key(code);
    },
    open() {
      if (open || disposed) return;
      cursor = undefined; tabs.refresh(); ensure(); zoomAt(false); paint();
      journal.pages.scrollTop = 0;
      close.title = 'Close map (' + o.mapKey() + ' or Esc)';
      open = true; root.inert = false; root.classList.add('open'); root.setAttribute('aria-hidden', 'false'); o.onOpenChange?.(true);
    },
    close() {
      if (!open) return;
      open = false; root.inert = true; root.classList.remove('open'); root.setAttribute('aria-hidden', 'true'); o.onOpenChange?.(false);
    },
    toggle() { if (open) api.close(); else api.open(); },
    update(next: MapFrame) {
      data = next;
      if (!started && !disposed) { started = true; ensure(); }
      if (open) paint();
    },
    dispose() {
      disposed = true;
      window.removeEventListener('resize', resized);
      if (open) o.onOpenChange?.(false);
      root.remove();
    },
  };
  function resized() { if (open) { ensure(); zoomAt(magnified); } }
  window.addEventListener('resize', resized);
  frame.addEventListener('pointerdown', e => {
    if (e.button === 0) press.down(e.pointerId, e.clientX, e.clientY, e.isPrimary);
    if (!magnified || !e.isPrimary) return;
    frame.setPointerCapture(e.pointerId);
    pan = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: shiftX, oy: shiftY };
    view.style.cursor = 'grabbing';
  });
  frame.addEventListener('pointerup', e => { if (press.up(e.pointerId, e.clientX, e.clientY)) pinAt(e.clientX, e.clientY, e.pointerType === 'touch' ? PIN_TOUCH_REACH : PIN_REACH); });
  frame.addEventListener('pointercancel', () => press.cancel());
  frame.addEventListener('pointermove', e => {
    press.move(e.pointerId, e.clientX, e.clientY);
    if (pan && e.pointerId === pan.id) panTo(pan.ox + e.clientX - pan.x, pan.oy + e.clientY - pan.y);
  });
  frame.addEventListener('lostpointercapture', () => { pan = undefined; view.style.cursor = magnified ? 'grab' : 'crosshair'; });
  frame.addEventListener('wheel', e => {
    e.preventDefault();
    if (e.deltaY && (e.deltaY < 0) !== magnified) zoomAt(!magnified, e);
  }, { passive: false });
  zoom.addEventListener('click', () => zoomAt(!magnified));
  close.addEventListener('click', api.close);
  root.addEventListener('click', e => { if (e.target === root) api.close(); });
  return api;
}
