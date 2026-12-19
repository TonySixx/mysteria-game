import { isHiddenCard, type CardFace, type HandCard } from '../cards';
import { heroRef, sameEntity, unitRef, type TargetRef } from '../entities';
import type { Intent } from '../intents';
import type { GameSnapshot, Targeting, UnitState } from '../snapshot';
import { BOARD_LIMIT } from '../constants';
import { otherSide, type InstanceId, type Side } from '../types';

/**
 * Client-side PRE-CHECKS for what the local player may do right now (responsive UI, PARITY
 * §2.5–2.7). The server is authoritative and rejects anything invalid.
 *
 * Spell / hero-power / battlecry TARGETING is never derived here: PROTOCOL.md §9 forbids it. It
 * comes only from the server's `targeting` / `abilityTargeting` view fields (mapped to
 * `hints.targeting` / `hints.heroPowerTargeting`); without them every card and the hero power is
 * played untargeted, exactly like today. Attack targets (Taunt) are the one rule the client knows
 * (ARCHITECTURE §5), unless the server sends `hints.attackers`.
 *
 * Rules from TARGETING-PROPOSAL §1.3 that need no derivation, only the hint:
 *  - a spell / hero power whose targeting is `chosen` with no valid target cannot be used;
 *  - a unit whose battlecry is `chosen` can always be played; with no valid target the battlecry
 *    is skipped (the client plays it without a target and without aiming).
 */

export function isMyTurn(s: GameSnapshot): boolean {
  return s.activeSide === 'self' && s.result === null;
}

export function canUnitAttack(unit: UnitState, s: GameSnapshot, side: Side = 'self'): boolean {
  if (side !== s.activeSide || s.result) return false;
  // Server-computed readiness wins (snapshot only). Applied to the authoritative snapshot; a
  // unit that attacked since (presented events) is caught by attacksMade below.
  if (unit.attackReady === false) return false;
  if (unit.attackReady !== true && (unit.frozen || unit.sleeping || unit.flags.cannotAttack || unit.attack <= 0)) return false;
  const allowed = unit.flags.attackTwice ? 2 : 1;
  return unit.attacksMade < allowed;
}

/** Legal attack targets for a unit of `side`, honouring Taunt (PARITY §2.6). */
export function attackTargets(s: GameSnapshot, attackerId: InstanceId, side: Side = 'self'): TargetRef[] {
  const hinted = s.hints?.attackers?.[attackerId];
  if (hinted) return hinted;
  const attacker = s.players[side].board.find((u) => u.instanceId === attackerId);
  if (!attacker || !canUnitAttack(attacker, s, side)) return [];
  const enemy = otherSide(side);
  const enemyBoard = s.players[enemy].board;
  const taunts = enemyBoard.filter((u) => u.taunt);
  if (taunts.length > 0) return taunts.map((u) => unitRef(enemy, u.instanceId));
  return [...enemyBoard.map((u) => unitRef(enemy, u.instanceId)), heroRef(enemy)];
}

/** Own units that can attack something right now (ready glow, End Turn hint). */
export function readyAttackers(s: GameSnapshot): InstanceId[] {
  if (!isMyTurn(s)) return [];
  return s.players.self.board.filter((u) => attackTargets(s, u.instanceId).length > 0).map((u) => u.instanceId);
}

/** Effective cost of a hand card including the Spell Breaker tax (fix B5). */
export function effectiveCost(card: CardFace, s: GameSnapshot, side: Side = 'self'): number {
  if (card.type === 'unit') return card.manaCost;
  const tax = s.players[otherSide(side)].board.filter((u) => u.card.name === 'Spell Breaker').length;
  // When the server already includes the tax in manaCost it also sends baseManaCost.
  return card.baseManaCost !== undefined ? card.manaCost : card.manaCost + tax;
}

export type PlayBlockReason = 'notYourTurn' | 'notEnoughMana' | 'boardFull' | 'unplayable' | 'noValidTarget' | 'hidden' | 'gameOver';

export type HeroPowerBlockReason = 'notYourTurn' | 'gameOver' | 'alreadyUsed' | 'notEnoughMana' | 'noValidTarget' | 'unavailable';

/** How a hand card is aimed, from the server hint only (PROTOCOL.md §9). */
export interface CardAim {
  /** The player picks a target (spell: required; unit: battlecry, skipped when `targets` is empty). */
  chosen: boolean;
  targets: TargetRef[];
  /**
   * A chosen target must be given (PROTOCOL §9 `required`; absent = true). False: the card may
   * also be played without one (a battlecry with no valid target is skipped).
   */
  required: boolean;
}

function aimOf(t: Targeting | undefined): CardAim {
  if (!t || t.mode !== 'chosen') return { chosen: false, targets: [], required: false };
  return { chosen: true, targets: t.validTargets, required: t.required !== false };
}

/** Player-chosen target for a card, from server hints only (PROTOCOL.md §9). */
export function cardAim(s: GameSnapshot, cardId: InstanceId): CardAim {
  return aimOf(s.hints?.targeting?.[cardId]);
}

export function heroPowerAim(s: GameSnapshot): CardAim {
  return aimOf(s.hints?.heroPowerTargeting);
}

/** @deprecated use `cardAim` (kept for the scaffold's callers). */
export function cardTargets(s: GameSnapshot, cardId: InstanceId): { requiresTarget: boolean; targets: TargetRef[] } {
  const aim = cardAim(s, cardId);
  return { requiresTarget: aim.chosen, targets: aim.targets };
}

/** @deprecated use `heroPowerAim`. */
export function heroPowerTargets(s: GameSnapshot): { requiresTarget: boolean; targets: TargetRef[] } {
  const aim = heroPowerAim(s);
  return { requiresTarget: aim.chosen, targets: aim.targets };
}

function handCardById(s: GameSnapshot, cardId: InstanceId): HandCard | undefined {
  return s.players.self.hand.find((c) => c.instanceId === cardId);
}

/** Why a hand card cannot be played now, or null if it can (client-side pre-check, fix B5). */
export function playBlockReason(s: GameSnapshot, cardId: InstanceId): PlayBlockReason | null {
  if (s.result) return 'gameOver';
  if (!isMyTurn(s)) return 'notYourTurn';
  const me = s.players.self;
  const card = handCardById(s, cardId);
  if (!card || isHiddenCard(card)) return 'hidden';
  const hint = s.hints?.playable;
  if (hint && !hint[cardId]) return 'unplayable';
  if (card.manaCost >= 99) return 'unplayable';
  if (!hint && effectiveCost(card, s) > me.mana) return 'notEnoughMana';
  if (card.type === 'unit' && me.board.length >= BOARD_LIMIT) return 'boardFull';
  // A targeted spell with nothing to aim at cannot be cast (TARGETING-PROPOSAL §1.3).
  const aim = cardAim(s, cardId);
  if (aim.chosen && aim.targets.length === 0 && card.type !== 'unit') return 'noValidTarget';
  return null;
}

export function heroPowerBlockReason(s: GameSnapshot): HeroPowerBlockReason | null {
  if (s.result) return 'gameOver';
  if (!isMyTurn(s)) return 'notYourTurn';
  const hint = s.hints?.heroPower;
  if (hint && !hint.usable) return 'unavailable';
  const me = s.players.self;
  if (me.hero.ability.usedThisTurn) return 'alreadyUsed';
  if (!hint && me.mana < me.hero.ability.cost) return 'notEnoughMana';
  const aim = heroPowerAim(s);
  if (aim.chosen && aim.targets.length === 0) return 'noValidTarget';
  return null;
}

export function canUseHeroPower(s: GameSnapshot): boolean {
  return heroPowerBlockReason(s) === null;
}

/** Hand cards the player can play right now (hand glow). */
export function playableCardIds(s: GameSnapshot): InstanceId[] {
  if (!isMyTurn(s)) return [];
  const out: InstanceId[] = [];
  for (const card of s.players.self.hand) {
    if (card.instanceId !== null && playBlockReason(s, card.instanceId) === null) out.push(card.instanceId);
  }
  return out;
}

/** True when the player still has something to do this turn (End Turn stays violet; else it glows teal). */
export function hasPlayableAction(s: GameSnapshot): boolean {
  if (!isMyTurn(s)) return false;
  return playableCardIds(s).length > 0 || canUseHeroPower(s) || readyAttackers(s).length > 0;
}

export type IntentBlockReason = PlayBlockReason | HeroPowerBlockReason | 'cannotAttack' | 'invalidTarget';

/**
 * Re-checks an intent against a (newer) snapshot before it is sent — used for input that was
 * buffered while an animation held the input lock. Null = still valid.
 */
export function validateIntent(s: GameSnapshot, intent: Intent): IntentBlockReason | null {
  switch (intent.type) {
    case 'playCard': {
      const reason = playBlockReason(s, intent.cardId);
      if (reason) return reason;
      // Insertion index: a whole number from 0; past the end is the right end (PROTOCOL §3).
      if (intent.position !== undefined && (!Number.isInteger(intent.position) || intent.position < 0)) return 'invalidTarget';
      const aim = cardAim(s, intent.cardId);
      if (intent.target) {
        if (!aim.chosen || !aim.targets.some((t) => sameEntity(t, intent.target))) return 'invalidTarget';
      } else if (aim.chosen && aim.required && aim.targets.length > 0) {
        return 'invalidTarget';
      }
      return null;
    }
    case 'attack': {
      if (s.result) return 'gameOver';
      if (!isMyTurn(s)) return 'notYourTurn';
      const targets = attackTargets(s, intent.attackerId);
      if (targets.length === 0) return 'cannotAttack';
      return targets.some((t) => sameEntity(t, intent.target)) ? null : 'invalidTarget';
    }
    case 'heroPower': {
      const reason = heroPowerBlockReason(s);
      if (reason) return reason;
      const aim = heroPowerAim(s);
      if (intent.target) return aim.chosen && aim.targets.some((t) => sameEntity(t, intent.target)) ? null : 'invalidTarget';
      return aim.chosen && aim.required ? 'invalidTarget' : null;
    }
    case 'endTurn':
      if (s.result) return 'gameOver';
      return isMyTurn(s) ? null : 'notYourTurn';
    case 'surrender':
      return s.result ? 'gameOver' : null;
    case 'chat':
    case 'emote':
      return null;
  }
}
