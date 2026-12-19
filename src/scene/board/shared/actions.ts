import { isHiddenCard } from '../../../domain/cards';
import { canUnitAttack, canUseHeroPower, isMyTurn, playBlockReason } from '../../../domain/rules/targets';
import type { GameSnapshot } from '../../../domain/snapshot';
import type { InstanceId } from '../../../domain/types';

/** Hand cards of the local player that can be played right now (client pre-check). */
export function playableCards(s: GameSnapshot): Set<InstanceId> {
  const out = new Set<InstanceId>();
  if (!isMyTurn(s)) return out;
  for (const card of s.players.self.hand) {
    if (card.instanceId && !isHiddenCard(card) && playBlockReason(s, card.instanceId) === null) out.add(card.instanceId);
  }
  return out;
}

/**
 * Whether the local player still has something to do this turn: a playable card, a unit that
 * can attack or a usable hero power. When false the End Turn crystal glows to invite the click.
 */
export function hasPlayableAction(s: GameSnapshot): boolean {
  if (!isMyTurn(s)) return false;
  if (playableCards(s).size > 0) return true;
  if (s.players.self.board.some((u) => canUnitAttack(u, s))) return true;
  return canUseHeroPower(s);
}
