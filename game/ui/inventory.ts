import { PEBBLE_CAPACITY } from '../sim/player/pebble';
import { FLARE } from '../sim/player/flare';
import { isHeavy, type ItemKind, type Slot } from '../sim/objectives/objectives';

/** Three across, four down: an upright column takes less of the view than a wide row. */
export const INVENTORY_COLUMNS = 3, INVENTORY_ROWS = 4;
/** Seconds the panel takes to slide and fade in or out. */
export const INVENTORY_FADE = .32;

export type InventoryItem = { id: string; kind: ItemKind; name: string; icon: string };
export type InventoryView = { hasPack: boolean; hand: InventoryItem | null; slots: (InventoryItem | null)[] };
const purpose:Record<ItemKind,string> = {
  fuse:'Restores a circuit at the relay.', jerry:'Fuel for either generator. Carry it by hand or use the bike rack.',
  backpack:'Holds small supplies.', bulbs:'Replace the broken landing lights.', cable:'Connects the landing lights to power.',
  cord:'Pull cord for the boat motor.', patch:'Seals the split in the hull.',
  wheel:'Opens the mine floodgate.', belt:'Runs the drainage pump.',
};
export function quickMove(view:InventoryView,from:Slot):Slot|undefined {
  if(!view.hasPack||isHeavy(view.hand?.kind))return;
  if(from!=='hand')return view.slots[from]?'hand':undefined;
  const space=view.slots.indexOf(null);
  if(view.hand&&space>=0)return space;
}
export type InventoryOptions = {
  /** What is carried right now. Read whenever the panel opens and after every move or drop. */
  read: () => InventoryView;
  torch?: () => boolean;
  kits?: () => number | undefined;
  pebbles?: () => number;
  flares?: () => number;
  /** Rearrange: the item at `from` goes to `to`, swapping with what is there. */
  move: (from: Slot, to: Slot) => void;
  /** Put the item at `slot` down in the world, in front of the player. */
  drop: (slot: Slot) => void;
  /** Called as it opens and closes, so the engine can free the mouse and take it back. */
  onOpenChange?: (open: boolean) => void;
};

/**
 * The backpack: a panel that slides in from the right over a plain Gaussian blur (no tint) that covers that side, reaches past
 * the panel and fades out beyond it, so the panel always sits inside the blur and the wood stays sharp on the left. The hand is
 * its own slot above a 3 x 4 grid. Drag an item onto another slot to
 * rearrange (they swap), drag it out of the panel onto the wood to put it down. Click or press Enter to stow it quickly.
 */
export function createInventory(container: HTMLElement, o: InventoryOptions) {
  const style = document.createElement('style');
  style.textContent = `
  .sl-inv{position:absolute;inset:0 0 0 auto;width:min(100%,505px);z-index:6;pointer-events:none;font:400 13px/1.4 system-ui,sans-serif;letter-spacing:.03em;color:#e5e3d8}
  .sl-inv::before{content:"";position:absolute;inset:0;backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);background:linear-gradient(90deg,transparent,#08100edc 40%,#070d0ef7);
    -webkit-mask-image:linear-gradient(to left,#000 calc(100% - 150px),transparent);mask-image:linear-gradient(to left,#000 calc(100% - 150px),transparent);
    opacity:0;transition:opacity ${INVENTORY_FADE}s ease}
  .sl-inv-body{position:absolute;right:max(4vw,36px);top:50%;width:min(274px,calc(100% - 72px),33vh);transform:translate(48px,-50%);opacity:0;
    transition:transform ${INVENTORY_FADE}s cubic-bezier(.2,.8,.2,1),opacity ${INVENTORY_FADE}s ease;text-shadow:0 1px 3px #000}
  .sl-inv.open{pointer-events:auto}.sl-inv.open::before{opacity:1}.sl-inv.open .sl-inv-body{transform:translate(0,-50%);opacity:1}
  .sl-inv h2{margin:0 0 25px;font:500 14px/1.3 Consolas,monospace;letter-spacing:.24em;text-transform:uppercase;color:#e5dabe}
  .sl-inv button{position:absolute;right:0;top:-6px;background:#111713;border:1px solid #cfcab855;color:inherit;cursor:pointer;font:inherit;padding:5px 10px}
  @media(max-height:600px){.sl-inv-body{width:min(31vh,200px)}.sl-inv-hint,.sl-inv-label,.sl-inv-name{display:none}.sl-inv-note:empty{display:none}.sl-inv button{top:0;right:105%}}
  .sl-inv-label{margin:0 0 7px;font:500 11px/1.4 Consolas,monospace;letter-spacing:.13em;text-transform:uppercase;color:#c2c9b9}
  .sl-inv-grid{display:grid;grid-template-columns:repeat(${INVENTORY_COLUMNS},1fr);gap:7px}
  .sl-inv-hands{display:grid;grid-template-columns:calc((100% - 14px)/3) 1fr;gap:14px;align-items:center;margin-bottom:18px}
  .sl-inv-detail{line-height:1.55;font-size:12px}
  .sl-inv-stowed{display:flex;flex-wrap:wrap;gap:2px 14px;font:500 11px/1.5 Consolas,monospace;color:#d4be91;letter-spacing:.08em;text-transform:uppercase;margin-top:12px}
  .sl-inv-stowed span:empty{display:none}
  .sl-inv-slot{position:relative;aspect-ratio:1;border:1px solid rgba(220,216,201,.16);border-radius:5px;background:rgba(20,21,18,.42);box-shadow:inset 0 0 14px rgba(0,0,0,.45);
    transition:border-color .12s,background .12s;touch-action:none}
  .sl-inv-slot[data-item]:not([data-item=""]){background:radial-gradient(ellipse at 42% 42%,#655f52,#373b31);cursor:grab}
  .sl-inv-slot.hover,.sl-inv-slot:focus-visible,.sl-inv-slot:not([data-item=""]):hover{border-color:#e4ca94;outline:none}
  .sl-inv-slot img{position:absolute;inset:3% 12%;width:76%;height:75%;object-fit:contain;filter:drop-shadow(0 2px 3px rgba(0,0,0,.7));cursor:grab;user-select:none;-webkit-user-drag:none}
  .sl-inv-slot.lifted img{opacity:.25}
  .sl-inv-name{position:absolute;left:1px;right:1px;bottom:3px;font-size:10px;text-align:center;letter-spacing:0;color:#fffbeb;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none}
  .sl-inv-grid.locked{opacity:.35}
  .sl-inv-note{margin-top:12px;font-size:12px;color:#d0d5c9}
  .sl-inv-hint{margin-top:7px;font-size:11px;letter-spacing:.03em;color:#a5aea3}
  @media(max-height:600px){.sl-inv-hands{margin-bottom:7px}.sl-inv-detail,.sl-inv-note,.sl-inv-stowed{font-size:10px;margin-top:4px}.sl-inv h2{margin-bottom:10px}}
  .sl-inv-ghost{position:fixed;z-index:7;width:64px;height:64px;pointer-events:none;transform:translate(-50%,-50%);filter:drop-shadow(0 4px 8px rgba(0,0,0,.8));opacity:.95}`;
  document.head.appendChild(style);

  const root = document.createElement('div'); root.className = 'sl-inv'; root.setAttribute('aria-hidden', 'true');
  const body = document.createElement('div'); body.className = 'sl-inv-body';
  const title = document.createElement('h2'); title.textContent = 'Backpack';
  const close = document.createElement('button'); close.textContent = 'Close'; close.type = 'button'; close.tabIndex = -1; close.onclick = () => setOpen(false);
  const handLabel = document.createElement('div'); handLabel.className = 'sl-inv-label'; handLabel.textContent = 'Left hand';
  const hand = slotElement('hand'); hand.classList.add('sl-inv-hand');
  const hands = document.createElement('div'), detail = document.createElement('div'), extra = document.createElement('div');
  hands.className='sl-inv-hands'; detail.className='sl-inv-detail'; extra.className='sl-inv-stowed';
  const torch = document.createElement('span'), pebbles = document.createElement('span'), flares = document.createElement('span'), kits = document.createElement('span');
  extra.append(torch, pebbles, flares, kits);
  hands.append(hand,detail);
  const packLabel = document.createElement('div'); packLabel.className = 'sl-inv-label'; packLabel.textContent = 'Pack';
  const grid = document.createElement('div'); grid.className = 'sl-inv-grid';
  const cells = Array.from({ length: INVENTORY_COLUMNS * INVENTORY_ROWS }, (_, i) => slotElement(i));
  grid.append(...cells);
  const note = document.createElement('div'); note.className = 'sl-inv-note';
  const hint = document.createElement('div'); hint.className = 'sl-inv-hint';
  body.append(title, close, handLabel, hands, packLabel, grid, extra, note, hint);
  root.append(body);
  container.appendChild(root);

  let open = false, view: InventoryView = { hasPack: false, hand: null, slots: [] };
  function slotElement(slot: Slot) { const el = document.createElement('div'); el.className = 'sl-inv-slot'; el.dataset.slot = String(slot); el.setAttribute('role','button'); return el; }
  const elementOf = (slot: Slot) => slot === 'hand' ? hand : cells[slot];
  const itemAt = (slot: Slot) => slot === 'hand' ? view.hand : view.slots[slot] ?? null;
  const slotOf = (el: Element | null): Slot | undefined => {
    const cell = el?.closest?.('.sl-inv-slot') as HTMLElement | null;
    if (!cell || !root.contains(cell)) return undefined;
    return cell.dataset.slot === 'hand' ? 'hand' : Number(cell.dataset.slot);
  };

  function paint(el: HTMLElement, item: InventoryItem | null) {
    const key = item ? `${item.id}|${item.icon}` : '';
    if (el.dataset.item === key) return;
    el.dataset.item = key; el.replaceChildren();
    el.tabIndex=item?0:-1;
    if (!item) { el.title = ''; el.setAttribute('aria-label','Empty'); return; }
    const img = document.createElement('img'); img.src = item.icon; img.alt = item.name; img.draggable = false;
    const name = document.createElement('div'); name.className = 'sl-inv-name'; name.textContent = item.name;
    el.setAttribute('aria-label',item.name+' · '+purpose[item.kind]); el.append(img, name);
  }
  let inspecting:Slot|undefined;
  const write=(el:HTMLElement,text:string)=>{if(el.textContent!==text)el.textContent=text;};
  function refresh() {
    view = o.read();
    paint(hand, view.hand);
    cells.forEach((cell, i) => paint(cell, view.hasPack ? view.slots[i] ?? null : null));
    grid.classList.toggle('locked', !view.hasPack);
    write(title,view.hasPack?'Backpack':'Carrying');
    const item=inspecting===undefined?view.hand:itemAt(inspecting)??view.hand;
    write(detail,item?purpose[item.kind]:'Free to carry a part or a fuel can.');
    write(packLabel,view.hasPack?'Pack  ·  '+view.slots.filter(Boolean).length+' / '+view.slots.length:'Pack  ·  Missing');
    const crewKits=o.kits?.();
    write(torch,o.torch?.()?'Right hand · Torch':'');
    write(pebbles,o.pebbles?'Pebbles · '+o.pebbles()+'/'+PEBBLE_CAPACITY:'');
    write(flares,o.flares?'Flares · '+o.flares()+'/'+FLARE.carry:'');
    write(kits,crewKits!==undefined?'Crew kits · '+crewKits:'');
    write(note,view.hasPack?'Fit parts directly from the pack.':'Find the backpack to carry more.');
    write(hint,view.hasPack?'Click to stow or hold · Drag left to drop':'Drag left to drop');
  }

  // --- drag and drop ------------------------------------------------------------------------------------------------
  let drag: { from: Slot; pointer: number; ghost: HTMLImageElement; over?: Slot; x:number; y:number } | undefined;
  const setHover = (slot: Slot | undefined) => {
    if (drag?.over !== undefined) elementOf(drag.over).classList.remove('hover');
    if (drag) drag.over = slot;
    if (slot !== undefined) elementOf(slot).classList.add('hover');
  };
  const outside = (x: number) => x < body.getBoundingClientRect().left - 8;
  function down(e: PointerEvent) {
    if (!open || drag || e.button > 0) return;
    const from = slotOf(e.target as Element), item = from === undefined ? null : itemAt(from);
    if (from === undefined || !item || (from !== 'hand' && !view.hasPack)) return;
    e.preventDefault();
    const ghost = document.createElement('img'); ghost.className = 'sl-inv-ghost'; ghost.src = item.icon; ghost.alt = '';
    ghost.style.left = `${e.clientX}px`; ghost.style.top = `${e.clientY}px`;
    document.body.appendChild(ghost);
    drag = { from, pointer: e.pointerId, ghost, x:e.clientX, y:e.clientY };
    elementOf(from).classList.add('lifted');
    (e.target as Element).setPointerCapture?.(e.pointerId);
  }
  function moveTo(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointer) return;
    drag.ghost.style.left = `${e.clientX}px`; drag.ghost.style.top = `${e.clientY}px`;
    const over = slotOf(document.elementFromPoint(e.clientX, e.clientY));
    const allowed = over !== undefined && over !== drag.from && (over === 'hand' || view.hasPack) ? over : undefined;
    if (allowed !== drag.over) setHover(allowed);
    // Out over the wood: what is let go there is put down.
    drag.ghost.style.opacity = outside(e.clientX) ? '.6' : '.95';
  }
  function up(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointer) return;
    const { from, over, ghost, x, y } = drag, out = outside(e.clientX);
    setHover(undefined);
    elementOf(from).classList.remove('lifted');
    ghost.remove(); drag = undefined;
    if (e.type === 'pointercancel') return;
    if (Math.hypot(e.clientX-x,e.clientY-y)<5) swap(from);
    else if (over !== undefined) o.move(from, over);
    else if (out) o.drop(from);
    refresh();
  }
  function swap(from:Slot) {
    const to=quickMove(view,from);
    if(to!==undefined)o.move(from,to);
    refresh();
  }
  root.addEventListener('keydown',e=>{
    if(!open || (e.code!=='Enter'&&e.code!=='Space'))return;
    const from=slotOf(e.target as Element);
    if(from!==undefined&&!e.repeat){e.preventDefault();swap(from);}
  });
  root.addEventListener('pointerover',e=>{if(open&&!drag)inspecting=slotOf(e.target as Element);});
  root.addEventListener('pointerleave',()=>{inspecting=undefined;});
  root.addEventListener('focusin',e=>{inspecting=slotOf(e.target as Element);});
  root.addEventListener('pointerdown', down);
  window.addEventListener('pointermove', moveTo);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);

  function setOpen(next: boolean) {
    if (next === open) return;
    open = next; inspecting=undefined;root.inert=!open;
    if (open) refresh();
    else if (drag) { drag.ghost.remove(); elementOf(drag.from).classList.remove('lifted'); setHover(undefined); drag = undefined; }
    root.classList.toggle('open', open);
    close.tabIndex = open ? 0 : -1;
    root.setAttribute('aria-hidden', String(!open));
    o.onOpenChange?.(open);
  }

  root.inert=true;
  return {
    get open() { return open; },
    toggle() { setOpen(!open); },
    show() { setOpen(true); },
    close() { setOpen(false); },
    /** Redraw from `read()`: call when carried things change while the panel is open (a pickup, a drop with Q). */
    refresh() { if (open) refresh(); },
    dispose() {
      setOpen(false);
      root.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', moveTo);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      root.remove(); style.remove();
    },
  };
}
