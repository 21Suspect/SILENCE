import type { Settings } from '../core/settings';
import { keyLabel } from '../core/settings';
import { RESCUE, type Fallen } from '../sim/run/rescue';

const clock = (s: number) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const coats = ['Ochre', 'Teal', 'Rust', 'Olive'];

/** Show a single urgent entry, with the local action taking priority over a distant fall. */
export function createRescueHud(container: HTMLElement, settings: Settings) {
  const panel = document.createElement('aside'), label = document.createElement('b');
  const prompt = document.createElement('span'), fill = document.createElement('i');
  panel.className = 'sl-rescue'; panel.hidden = true;
  prompt.setAttribute('role','status');
  panel.append(label,prompt,fill); container.appendChild(panel);
  const key = (k: keyof Settings['bindings']) => '[' + keyLabel(settings.bindings[k]) + ']';
  let previous: Fallen | undefined, retryUntil=0;
  return {
    show(d: Fallen | undefined, now: number, me: string, kits: number, near: boolean, count: number) {
      if (!d) { previous=undefined;retryUntil=0;if (!panel.hidden) panel.hidden = true; return; }
      const mine = me === d.id, carrying = d.carrier === me, helping = d.help?.by === me;
      if (previous?.serial!==d.serial) retryUntil=0;
      else if(previous.help?.by===me && previous.help.start!==d.help?.start) retryUntil=now+1.6;
      previous=d;
      const progress=d.help?Math.max(0,(now-d.help.start)/RESCUE.seconds):0;
      const seconds = Math.max(0, Math.ceil(d.until - now));
      const subject = mine ? d.carrier ? 'You’re being carried' : 'You’re down' : carrying ? 'Carrying ' + coats[d.slot]
        : count > 1 && !near ? count + ' hikers down' : coats[d.slot] + (d.carrier ? ' is being carried' : ' is down');
      const status = subject + '   ' + clock(seconds) + '   ·   ' + (kits === 1 ? '1 kit' : kits + ' kits');
      const action=progress>=1?'Confirming first aid':now<retryUntil?'Restarting first aid':'Giving first aid';
      const help = d.help ? helping ? 'Hold ' + key('interact') + '   '+action : mine ? 'Receiving first aid' : 'First aid in progress'
        : mine ? (d.carrier ? 'Move the mouse to look around' : key('ping') + '  Mark your position')
        : carrying ? key('drop') + '  Set down' : near ? (kits ? 'Hold ' + key('interact') + (now<retryUntil?'  Restart first aid':'  Revive') : 'Find first aid in tool cases') + '     ' + key('drop') + '  Carry'
        : kits ? key('map') + '  Find your crew' : 'Search tool cases for first aid';
      if (label.textContent !== status) label.textContent = status;
      if (prompt.textContent !== help) prompt.textContent = help;
      panel.classList.toggle('sl-critical',seconds <= 15);
      panel.classList.toggle('sl-near',mine || near || carrying);
      fill.hidden = !d.help;
      if (d.help) fill.style.transform = 'scaleX(' + Math.min(.96,progress) + ')';
      panel.hidden = false;
    },
    dispose() { panel.remove(); },
  };
}
