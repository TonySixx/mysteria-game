import { fullInteraction, type InteractionState } from '../../../match/interaction/machine';
import type { Group, PerspectiveCamera } from 'three';
import type { HandFrame, HeldAs } from './HandCard';

/** How the machine holds card `id` (see HeldAs). */
export function heldAs(stored: InteractionState, id: string, dragging: boolean): HeldAs {
  const i = fullInteraction(stored);
  if (i.mode === 'card' && i.cardId === id) {
    if (i.phase === 'aim') return i.position !== null ? 'slot' : 'aim';
    return i.armed && !dragging ? 'armed' : 'drag';
  }
  if (i.mode === 'pending' && i.intent.type === 'playCard' && i.intent.cardId === id) return i.intent.position !== undefined ? 'slot' : 'sent';
  return 'rest';
}

/** Own-row slot a held / sent unit card hovers at. */
export function heldSlot(stored: InteractionState, id: string): number | null {
  const i = fullInteraction(stored);
  if (i.mode === 'card' && i.cardId === id) return i.position;
  if (i.mode === 'pending' && i.intent.type === 'playCard' && i.intent.cardId === id) return i.intent.position ?? null;
  return null;
}

/** The rig takes the live camera's pose (the hands stay glued to the screen) and its lens. */
export function followCamera(rig: Group, frame: HandFrame, camera: PerspectiveCamera, aspect: number, touch: boolean): void {
  rig.position.copy(camera.position);
  rig.quaternion.copy(camera.quaternion);
  frame.aspect = aspect;
  frame.tan = Math.tan(((camera.fov ?? 30) * Math.PI) / 360);
  frame.touch = touch;
}
