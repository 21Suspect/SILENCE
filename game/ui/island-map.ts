import { idsKey, ringedPlaceIds } from '../sim/world/map-shapes';
import { placeOf } from '../sim/world/places';
import type { RoutePicker } from './routes';
import { createMapJournal, type MapFrame } from './map-journal';
import { loadMapData, renderMap, runSliced, paintPencil, paintHere, type MapSheet } from './map-art';

const coats = ['#b4721c', '#205f76', '#913925', '#475423'];
const ASPECT = 1.12;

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
    view.style.cursor = on ? 'grab' : 'zoom-in';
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
    const { x, z, yaw, items, searched: checked = [], crew: friends, mark: ping, dropped } = data;
    const ringIds = ringedPlaceIds(items);
    journal.update(data, !!ringIds.size);
    if (!sheet) return;
    const [px, py] = sheet.proj.toCanvas(x, z);
    const positions = (points: readonly {x:number; z:number}[]) => points.map(p => Math.round(p.x) + '/' + Math.round(p.z));
    const key = [Math.round(px), Math.round(py), Math.round(yaw * 32), idsKey(ringIds), checked.join('|'),
      positions(friends), friends.map(f => (f.slot ?? 1) + (f.down ? '+' : '-')), ping?.x, ping?.z, positions(dropped)].join(';');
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

  const api = {
    get isOpen() { return open; },
    shortcut(code: string) {
      if (!open) return false;
      if (code === 'Equal' || code === 'NumpadAdd') { zoomAt(true); return true; }
      if (code === 'Minus' || code === 'NumpadSubtract') { zoomAt(false); return true; }
      return tabs.key(code);
    },
    open() {
      if (open || disposed) return;
      tabs.refresh(); ensure(); zoomAt(false); paint();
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
  frame.addEventListener('click', e => { if (!magnified) zoomAt(true, e); });
  frame.addEventListener('pointerdown', e => {
    if (!magnified || !e.isPrimary) return;
    frame.setPointerCapture(e.pointerId);
    pan = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: shiftX, oy: shiftY };
    view.style.cursor = 'grabbing';
  });
  frame.addEventListener('pointermove', e => {
    if (pan && e.pointerId === pan.id) panTo(pan.ox + e.clientX - pan.x, pan.oy + e.clientY - pan.y);
  });
  frame.addEventListener('lostpointercapture', () => { pan = undefined; view.style.cursor = magnified ? 'grab' : 'zoom-in'; });
  frame.addEventListener('wheel', e => {
    e.preventDefault();
    if (e.deltaY && (e.deltaY < 0) !== magnified) zoomAt(!magnified, e);
  }, { passive: false });
  zoom.addEventListener('click', () => zoomAt(!magnified));
  close.addEventListener('click', api.close);
  root.addEventListener('click', e => { if (e.target === root) api.close(); });
  return api;
}
