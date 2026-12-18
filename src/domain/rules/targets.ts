import { isHiddenCard, type CardFace } from '../cards';
import { heroRef, unitRef, type TargetRef } from '../entities';
import type { GameSnapshot, Targeting, UnitState } from '../snapshot';
import { BOARD_LIMIT } from '../constants';
import { otherSide, type InstanceId, type Side } from '../types';

/**
 * Client-side PRE-CHECKS for what the local player may do right now (responsive UI, PARITY
 * §2.5–2.7). The server is authoritative and rejects anything invalid.
 *
 * Spell / hero-power TARGETING is never derived here: PROTOCOL.md §9 forbids it. It comes only
 * from the server's `targeting` / `abilityTargeting` view fields (mapped to `hints.targeting` /
 * `hints.heroPowerTargeting`); without them every card and the hero power is played untargeted,
 * exactly like today.
 */

export function isMyTurn(s: GameSnapshot): boolean {
  return s.activeSide === 'self' && s.result === null;
}

export function canUnitAttack(unit: UnitState, s: GameSnapshot, side: Side = 'self'): boolean {
  if (side !== s.activeSide || s.result) return false;
  if (unit.frozen || unit.sleeping || unit.flags.cannotAttack || unit.attack <= 0) return false;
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

/** Effective cost of a hand card including the Spell Breaker tax (fix B5). */
export function effectiveCost(card: CardFace, s: GameSnapshot, side: Side = 'self'): number {
  if (card.type === 'unit') return card.manaCost;
  const tax = s.players[otherSide(side)].board.filter((u) => u.card.name === 'Spell Breaker').length;
  // When the server already includes the tax in manaCost it also sends baseManaCost.
  return card.baseManaCost !== undefined ? card.manaCost : card.manaCost + tax;
}

export type PlayBlockReason = 'notYourTurn' | 'notEnoughMana' | 'boardFull' | 'unplayable' | 'hidden' | 'gameOver';

/** Why a hand card cannot be played now, or null if it can (client-side pre-check, fix B5). */
export function playBlockReason(s: GameSnapshot, cardId: InstanceId): PlayBlockReason | null {
  if (s.result) return 'gameOver';
  if (!isMyTurn(s)) return 'notYourTurn';
  const me = s.players.self;
  const card = me.hand.find((c) => c.instanceId === cardId);
  if (!card || isHiddenCard(card)) return 'hidden';
  const hint = s.hints?.playable;
  if (hint) return hint[cardId] ? null : 'unplayable';
  if (card.manaCost >= 99) return 'unplayable';
  if (effectiveCost(card, s) > me.mana) return 'notEnoughMana';
  if (card.type === 'unit' && me.board.length >= BOARD_LIMIT) return 'boardFull';
  return null;
}

/** Player-chosen target for a card, from server hints only (PROTOCOL.md §9). */
export function cardTargets(s: GameSnapshot, cardId: InstanceId): { requiresTarget: boolean; targets: TargetRef[] } {
  return fromTargeting(s.hints?.targeting?.[cardId]);
}

export function heroPowerTargets(s: GameSnapshot): { requiresTarget: boolean; targets: TargetRef[] } {
  return fromTargeting(s.hints?.heroPowerTargeting);
}

function fromTargeting(t: Targeting | undefined): { requiresTarget: boolean; targets: TargetRef[] } {
  if (!t || t.mode !== 'chosen') return { requiresTarget: false, targets: [] };
  return { requiresTarget: true, targets: t.validTargets };
}

export function canUseHeroPower(s: GameSnapshot): boolean {
  const hint = s.hints?.heroPower;
  if (hint) return hint.usable;
  const me = s.players.self;
  return isMyTurn(s) && !me.hero.ability.usedThisTurn && me.mana >= me.hero.ability.cost;
}
