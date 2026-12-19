import { fullInteraction, type InteractionState } from '../../match/interaction/machine';
import { entityKey, sameEntity, type EntityRef } from '../../domain/entities';
import type { Side } from '../../domain/types';
import type { MatchState } from '../../match/store/matchStore';
import type { Highlights } from '../../match/selectors';
import type { TargetMark } from './aim/TargetRing';

/**
 * Own-row gap: the insertion slot while a unit card is placed over the board, the slot it was
 * dropped on while its battlecry aims (phase `aim`), the slot of a pending play, else the
 * reserved gap between an accepted play and its summon.
 */
export function ownRowGap(stored: InteractionState, reserved: number | null): number | null {
  const i = fullInteraction(stored);
  if (i.mode === 'card' && i.cardType === 'unit') {
    if (i.phase === 'aim' && i.position !== null) return i.position;
    if (i.phase === 'place' && i.slot !== null && i.overBoard) return i.slot;
  }
  if (i.mode === 'pending' && i.intent.type === 'playCard' && i.intent.position !== undefined) return i.intent.position;
  return reserved;
}

/** Something is choosing a target (attack, hero power, a card in its `aim` phase). */
export function isAiming(stored: InteractionState): boolean {
  const i = fullInteraction(stored);
  return i.mode === 'attack' || i.mode === 'heroPower' || (i.mode === 'card' && i.phase === 'aim');
}

export interface TargetView {
  valid: Set<string>;
  hot: string | null;
  aiming: boolean;
  /** Colour of the aim from `selectHighlights` (a heal on an enemy is friendly); null = by side. */
  tone: 'enemy' | 'friendly' | null;
}

/** Board marks from WP-MATCH's `selectHighlights` (authoritative valid targets + the hot one). */
export function targetView(highlights: Highlights, stored: InteractionState): TargetView {
  return {
    valid: new Set(highlights.valid.map(entityKey)),
    hot: highlights.hot ? entityKey(highlights.hot) : null,
    aiming: isAiming(stored),
    tone: highlights.tone ?? null,
  };
}

/** Is the target ring under a piece on `side` the friendly (teal, plus) or hostile (red, crosshair) one? */
export function friendlyRing(view: TargetView, side: Side): boolean {
  return view.tone !== null ? view.tone === 'friendly' : side === 'self';
}

export function markOf(view: TargetView, key: string): TargetMark {
  if (!view.valid.has(key)) return 'none';
  return view.hot === key ? 'hot' : 'valid';
}

/**
 * Did this feedback (new in the store) refuse an action ON this piece? Blocked (`pending`,
 * `cannotAttack`, `notYourTurn`…) and invalid-target releases shake the piece with a red flash.
 */
/** Same for a hand card: a press on an unplayable card (`notEnoughMana`, `boardFull`, `notYourTurn`…). */
export function handRefused(feedback: MatchState['feedback'], prev: MatchState['feedback'], id: string): boolean {
  if (!feedback || feedback === prev) return false;
  if (feedback.kind !== 'blocked' && feedback.kind !== 'invalidTarget') return false;
  const on = feedback.on;
  return !!on && on.kind === 'hand' && on.id === id;
}

export function refusedOn(feedback: MatchState['feedback'], prev: MatchState['feedback'], ref: EntityRef): boolean {
  if (!feedback || feedback === prev) return false;
  if (feedback.kind !== 'blocked' && feedback.kind !== 'invalidTarget') return false;
  const on = feedback.on;
  return !!on && on.kind !== 'hand' && sameEntity(on, ref);
}
