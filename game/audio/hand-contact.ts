export type Contact = 'touch' | 'latch' | 'cloth' | 'drag' | 'strain' | 'valve' | 'rim';
type TimedContact = readonly [number, Contact];

/** Contacts in fractions of the actual interaction. Completion belongs to the reducer,
 * so looking away never plays a successful latch or repair. */
const contacts: Record<string, readonly TimedContact[]> = {
  case: [[0,'touch'], [.26,'latch'], [.63,'drag']],
  'pickup:cord': [[0,'cloth'], [.45,'strain'], [.8,'cloth']],
  'exit:stern': [[0,'touch'], [.37,'rim'], [.76,'strain']],
  'exit:pump': [[0,'touch'], [.35,'drag'], [.68,'strain']],
  'exit:gallery': [[0,'rim'], [.27,'valve'], [.56,'drag'], [.79,'valve']],
  'pad:switch': [[0,'touch']],
};

export function createHandContact() {
  let previous = '', progress = -1;
  return (id?: string, value = 0): Contact | undefined => {
    if (!id || !(value > 0) || value >= 1) { previous = ''; progress = -1; return; }
    if (previous !== id || value < progress) progress = -1;
    const points = contacts[id.startsWith('case:') ? 'case' : id];
    // After a stall use the most recent contact alone. Rapidly replaying the missed ones
    // sounds like a successful release even if the player is still working.
    let hit: Contact | undefined;
    if (points) for (const [at, kind] of points) if (at > progress && at <= value) hit = kind;
    previous = id; progress = value;
    return hit;
  };
}
