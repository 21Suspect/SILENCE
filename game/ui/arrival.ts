import type { Coop } from '../core/coop';
import { keyLabel, type Settings } from '../core/settings';

/** A player can wait here for friends without spending the first afternoon. No socket for solo. */
export function createArrival(container: HTMLElement, party: Coop, settings: Settings, enter: () => void) {
  const panel = document.createElement('section');
  const touch = matchMedia('(pointer:coarse)').matches;
  panel.className = 'sl-arrival'; panel.setAttribute('aria-label', 'Start Silence');
  panel.innerHTML = `
    <header><span>REC</span> Field recording &nbsp; / &nbsp; 01</header>
    <div class="sl-opening">
      <h1><img src="/ui/silence.svg" alt="Silence" width="730" height="154"></h1>
      <p>Our boat hit the rocks. We have five days to get off the island. Something here hunts by sound.</p>
      <p class="sl-whisper">“When the clicking stops, hold your breath.”</p>
      <div class="sl-start"><nav><button type="button" disabled></button><button type="button" disabled></button></nav></div>
      <input aria-label="Room invitation" readonly hidden><output role="status"></output>
    </div>
    <footer><span><svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M2 14v-4a8 8 0 0116 0v4M2 12q0-2 2-2h1v7H4q-2 0-2-2zm16 0q0-2-2-2h-1v7h1q2 0 2-2z"/></svg>Headphones recommended</span><small></small></footer>`;
  const [play, host] = panel.querySelectorAll('button'), link = panel.querySelector('input')!, status = panel.querySelector('output')!;
  play.id = 'start-run';
  host.id = 'room-action';
  let busy = false, disposed = false, rejoining = false;
  const keys = settings.bindings;
  const solo = () => { const url = new URL(location.href); url.hash = ''; history.replaceState(history.state, '', url.href); location.reload(); };
  const help = panel.querySelector('small')!;
  if (touch) help.textContent = 'Drag to move and look. Tap to interact.';
  else {
    for (const [label, action] of [
      [[keys.forward, keys.left, keys.back, keys.right].map(keyLabel).join(''), 'Move'],
      [keyLabel(keys.interact), 'Interact'], [keyLabel(keys.breath), 'Hold breath'], [keyLabel(keys.map), 'Map'],
    ]) {
      const pair = document.createElement('span'), key = document.createElement('kbd');
      key.textContent = label;
      pair.append(key, action);
      help.append(pair);
    }
  }
  container.appendChild(panel);
  const load = container.querySelector('.sl-loading');
  if (load) panel.querySelector('.sl-start')!.appendChild(load);
  const label = () => {
    play.textContent = party.guest ? party.online ? 'Enter game' : rejoining ? 'Rejoin' : 'Join friends' : party.online ? 'Begin together' : 'Play solo';
    host.textContent = party.guest ? 'Play solo' : party.online ? 'Copy invite' : 'Host co-op';
    if (party.guest || party.online) status.textContent = (party.online ? party.ids.length + ' / 4 hikers · ' : '') + 'Share first aid. Carry a fallen friend or revive them before time runs out.';
  };
  label();
  const copy = async () => {
    try { await navigator.clipboard.writeText(party.url); status.textContent = 'Invite copied'; }
    catch { link.focus(); link.select(); status.textContent = 'Copy the selected link'; }
  };
  const connect = async () => {
    if (busy || disposed) return false;
    play.disabled = host.disabled = busy = true; status.textContent = 'Contacting relay…';
    try { await party.connect(); if (disposed || !party.online) return false; label(); return true; }
    catch (error) { status.textContent = error instanceof Error ? error.message : 'Could not join'; return false; }
    finally { play.disabled = host.disabled = busy = false; }
  };
  host.onclick = async () => {
    if (party.guest) { solo(); return; }
    if (party.online) { await copy(); return; }
    if (await connect()) {
      link.hidden = false; link.value = party.url;
      const local = /^(localhost|127\.[\d.]+|\[::1\])$/i.test(new URL(party.url).hostname);
      status.textContent = local ? 'Local invite · this link works on this computer only' : 'Share this link · the crew starts with one first-aid kit';
    }
  };
  play.onclick = async () => {
    if (disposed || busy) return;
    if (party.guest && !party.online) {
      if (!await connect()) return;
      // On a slow handshake the original click can expire before mouse capture and
      // audio can start. Keep one deliberate click available in that case.
      if (navigator.userActivation?.isActive === false) { status.textContent = 'Connected · click to enter'; return; }
    }
    panel.hidden = true; enter();
  };
  return {
    ready() { panel.classList.add('sl-ready'); if (!busy) play.disabled = host.disabled = false; },
    hide() { panel.hidden = true; },
    roster: label,
    disconnected(reason: string) {
      link.hidden = true; link.value = ''; rejoining = true; label(); status.textContent = reason;
      if (party.guest) panel.hidden = false;
    },
    dispose() { disposed = true; panel.remove(); },
  };
}
