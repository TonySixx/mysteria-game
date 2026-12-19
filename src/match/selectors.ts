import type { TargetRef } from '../domain/entities';
import { attackTargets, canUseHeroPower, cardAim, hasPlayableAction, heroPowerAim, isMyTurn, playableCardIds, readyAttackers } from '../domain/rules/targets';
import type { GameSnapshot, TargetClass } from '../domain/snapshot';
import type { InstanceId } from '../domain/types';
import { fullInteraction, type InteractionState, type Pointable } from './interaction/machine';
import type { MatchState } from './store/matchStore';

/**
 * Derived match state for the board and HUD. Every selector reads the AUTHORITATIVE snapshot
 * (what the player may do now), never the presented one, so glows and valid targets cannot go
 * stale while beat tails play (review A5). Results are memoised per snapshot / interaction, so
 * they are stable references for `useMatchState` and cheap to call every frame.
 */

export interface Highlights {
  /**
   * Valid targets of what is held / armed (attack, targeted card, hero power) that the board
   * already shows: a target that exists only in the authoritative snapshot (a unit still to be
   * summoned by a playing beat) is left out until it appears (review L6).
   */
  valid: TargetRef[];
  /** The valid target under the pointer / picked by keyboard. */
  hot: TargetRef | null;
  /** Who may be targeted (server `targetClass`, protocol v2); attacks are 'enemyCharacter'. Null = unknown. */
  targetClass?: TargetClass | null;
  /** Colour of the aim: hostile (red) or friendly (green); null = unknown (neutral). Always set by `selectHighlights`. */
  tone?: 'enemy' | 'friendly' | null;
}

export interface AimArrow {
  /** Where the arrow starts: the held card, the attacker, the own hero, or the slot a unit was dropped on. */
  from: Pointable | { kind: 'slot'; side: 'self'; position: number };
  /** The hot target, else null (the arrow follows the pointer). */
  to: TargetRef | null;
}

const NONE: Highlights = { valid: [], hot: null, targetClass: null, tone: null };

function highlights(valid: TargetRef[], hot: TargetRef | null, targetClass: TargetClass | null | undefined): Highlights {
  const cls = targetClass ?? null;
  return { valid, hot, targetClass: cls, tone: cls === null ? null : cls.startsWith('enemy') ? 'enemy' : 'friendly' };
}

function memo<K extends object, V>(fn: (key: K) => V): (key: K) => V {
  const cache = new WeakMap<K, V>();
  return (key) => {
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const value = fn(key);
    cache.set(key, value);
    return value;
  };
}

function memo2<A extends object, B extends object, V>(fn: (a: A, b: B) => V): (a: A, b: B) => V {
  const cache = new WeakMap<A, WeakMap<B, V>>();
  return (a, b) => {
    let inner = cache.get(a);
    if (!inner) {
      inner = new WeakMap();
      cache.set(a, inner);
    }
    const hit = inner.get(b);
    if (hit !== undefined) return hit;
    const value = fn(a, b);
    inner.set(b, value);
    return value;
  };
}

const validTargets = memo2((s: GameSnapshot, stored: InteractionState): Highlights => {
  const i = fullInteraction(stored);
  switch (i.mode) {
    case 'card': {
      if (i.phase !== 'aim') return NONE;
      const aim = cardAim(s, i.cardId);
      return highlights(aim.chosen ? aim.targets : i.targets, i.hoverTarget, s.hints?.targeting?.[i.cardId]?.targetClass);
    }
    case 'attack':
      return highlights(attackTargets(s, i.attackerId), i.hoverTarget, 'enemyCharacter');
    case 'heroPower': {
      const aim = heroPowerAim(s);
      return highlights(aim.chosen ? aim.targets : i.targets, i.hoverTarget, s.hints?.heroPowerTargeting?.targetClass);
    }
    default:
      return NONE;
  }
});

const shown = (s: GameSnapshot, t: TargetRef): boolean => t.kind === 'hero' || s.players[t.side].board.some((u) => u.instanceId === t.id);

const onBoard = memo2((h: Highlights, presented: GameSnapshot): Highlights => {
  if (h.valid.every((t) => shown(presented, t)) && (h.hot === null || shown(presented, h.hot))) return h;
  const valid = h.valid.filter((t) => shown(presented, t));
  return { ...h, valid, hot: h.hot && shown(presented, h.hot) ? h.hot : null };
});

/** Valid targets + the hot one for what is held / armed (rules from authoritative, only what the board shows). */
export function selectHighlights(state: MatchState): Highlights {
  return onBoard(validTargets(state.authoritative, state.interaction), state.presented);
}

/** The aiming arrow, when one is drawn. */
export function selectAimArrow(state: MatchState): AimArrow | null {
  const i = fullInteraction(state.interaction);
  switch (i.mode) {
    case 'card':
      if (i.phase !== 'aim') return null;
      return { from: i.position !== null ? { kind: 'slot', side: 'self', position: i.position } : { kind: 'hand', id: i.cardId }, to: i.hoverTarget };
    case 'attack':
      return { from: { kind: 'unit', side: 'self', id: i.attackerId }, to: i.hoverTarget };
    case 'heroPower':
      return { from: { kind: 'hero', side: 'self' }, to: i.hoverTarget };
    default:
      return null;
  }
}

const playable = memo((s: GameSnapshot): InstanceId[] => playableCardIds(s));
const ready = memo((s: GameSnapshot): InstanceId[] => readyAttackers(s));

/** Hand cards that can be played now (hand glow). */
export function selectPlayableCardIds(state: MatchState): InstanceId[] {
  return playable(state.authoritative);
}

/** Own units that can attack now (attack-ready glow). */
export function selectReadyAttackers(state: MatchState): InstanceId[] {
  return ready(state.authoritative);
}

export function selectHeroPowerUsable(state: MatchState): boolean {
  return canUseHeroPower(state.authoritative);
}

/** Something left to do this turn (End Turn stays violet; with nothing left it glows teal). */
export function selectHasPlayableAction(state: MatchState): boolean {
  return hasPlayableAction(state.authoritative);
}

export function selectIsMyTurn(state: MatchState): boolean {
  return isMyTurn(state.authoritative);
}

/** Player input would be queued right now (a blocking animation is playing). */
export function selectInputLocked(state: MatchState): boolean {
  return state.status.inputLocked;
}
