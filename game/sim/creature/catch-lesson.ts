/** A single line for the hiker who was taken. Only their own contact cue
 * belongs here. A distant machine or somebody else's lure can bring the
 * Listener close, but neither proves how it found this hiker. */
export function catchLesson(cause?: string): string {
  switch (cause) {
    case 'footstep': return 'It followed your footsteps.';
    case 'landing': return 'It heard you land.';
    case 'water': return 'It heard you splash.';
    case 'bicycle': return 'It followed the wheels.';
    case 'bell': case 'rescue-bell': return 'It followed the bell.';
    case 'door': return 'It heard the door.';
    case 'ladder': return 'It heard the ladder.';
    case 'hide': return 'It heard you climb in.';
    case 'creak': return 'It heard you move inside. Look slowly.';
    case 'flashlight': return 'It heard the switch.';
    case 'latch': return 'It heard the latch.';
    case 'pickup': case 'drop': case 'bank': return 'It heard your gear.';
    case 'radio': return 'It heard the radio.';
    case 'refuel': return 'It heard the fuel can.';
    case 'generator-pull': case 'outboard': return 'It heard the starter.';
    case 'generator-start': case 'pad-generator-start': return 'It heard the generator.';
    case 'pump-start': return 'It heard the pump.';
    case 'fit-patch': return 'It heard the hammering.';
    case 'fit-cord': case 'fit-belt': case 'fit-wheel': case 'pad-fit': case 'fuse-insert': return 'It heard the repair.';
    default: return 'Move away from the last sound.';
  }
}
