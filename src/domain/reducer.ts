import { isHiddenCard, type HandCard, type UnitCard } from './cards';
import type { HeroRef, UnitRef } from './entities';
import type { GameEvent } from './events';
import type { GameSnapshot, PlayerState, UnitState } from './snapshot';
import type { InstanceId, Keyword, Side } from './types';

/**
 * Applies one event to a snapshot and returns a NEW snapshot (inputs are never mutated).
 *
 * This is what the director uses to move the *presented* board forward one event at a time.
 * It never re-implements game rules: events carry resulting values. When an event refers to
 * something that is not there (missed earlier state, unknown id) the reducer leaves the state
 * alone; the director then reconciles with the authoritative server snapshot.
 */
export function applyEvent(snapshot: GameSnapshot, event: GameEvent): GameSnapshot {
  const next = applyEventInner(snapshot, event);
  return { ...next, seq: Math.max(next.seq, event.seq) };
}

export function applyEvents(snapshot: GameSnapshot, events: readonly GameEvent[]): GameSnapshot {
  let current = snapshot;
  for (const event of events) current = applyEvent(current, event);
  return current;
}

const KEYWORD_FIELD: Record<Keyword, 'taunt' | 'divineShield' | 'frozen'> = {
  taunt: 'taunt',
  divineShield: 'divineShield',
  frozen: 'frozen',
};

function applyEventInner(s: GameSnapshot, e: GameEvent): GameSnapshot {
  switch (e.type) {
    case 'turnStarted': {
      const players = { ...s.players };
      for (const side of ['self', 'opponent'] as const) {
        const p = players[side];
        const starting = side === e.side;
        players[side] = {
          ...p,
          // PROTOCOL §5.5: both heroes get their ability back; the player whose turn starts
          // consumes the scheduled overload and bonus mana (the following manaChanged shows it).
          hero: { ...p.hero, ability: { ...p.hero.ability, usedThisTurn: false } },
          ...(starting ? { pendingOverload: 0, pendingBonusMana: 0 } : {}),
          board: starting ? p.board.map((u) => ({ ...u, attacksMade: 0, sleeping: false })) : p.board,
        };
      }
      return { ...s, players, activeSide: e.side, turn: e.turn };
    }
    case 'turnEnded':
    case 'gameStarted':
      return s;

    case 'manaChanged':
      return updatePlayer(s, e.side, (p) => ({ ...p, mana: e.mana, maxMana: e.maxMana, pendingOverload: e.pendingOverload }));
    case 'overloadScheduled':
      return updatePlayer(s, e.side, (p) => ({ ...p, pendingOverload: e.total }));
    case 'bonusManaScheduled':
      return updatePlayer(s, e.side, (p) => ({ ...p, pendingBonusMana: e.total }));

    case 'cardDrawn':
      return updatePlayer(s, e.side, (p) => ({ ...p, deckSize: e.deckSize, hand: insertAt(p.hand, e.handIndex, e.card) }));
    case 'cardBurned':
      return updatePlayer(s, e.side, (p) => ({ ...p, deckSize: e.deckSize }));
    case 'fatigue':
      return updatePlayer(s, e.side, (p) => ({ ...p, fatigue: e.amount }));
    case 'cardAddedToHand':
      return updatePlayer(s, e.side, (p) => ({ ...p, hand: insertAt(p.hand, e.handIndex, e.card) }));
    case 'cardRemovedFromHand':
    case 'cardDiscarded':
      return updatePlayer(s, e.side, (p) => ({ ...p, hand: removeCard(p.hand, e.card) }));
    case 'cardTransformed':
      return updatePlayer(s, e.side, (p) => {
        const index = indexOfCard(p.hand, e.from);
        if (index === -1) return { ...p, hand: insertAt(p.hand, e.handIndex, e.to) };
        const hand = p.hand.slice();
        hand[index] = e.to;
        return { ...p, hand };
      });
    case 'cardStolen': {
      const removed = updatePlayer(s, e.from, (p) => ({ ...p, hand: removeCard(p.hand, e.card) }));
      if (e.burned || e.handIndex === null) return removed;
      const handIndex = e.handIndex;
      return updatePlayer(removed, e.to, (p) => ({ ...p, hand: insertAt(p.hand, handIndex, e.card) }));
    }
    case 'cardsShuffledIntoDeck':
      return updatePlayer(s, e.side, (p) => ({ ...p, deckSize: e.deckSize }));
    case 'handRedrawn':
      // PROTOCOL §8: `returned` (old ids) leave the hand, `kept` stays in place, `drawn` are appended.
      return updatePlayer(s, e.side, (p) => {
        const returned = new Set(e.returned.map((c) => c.instanceId).filter((id): id is InstanceId => id !== null));
        const hand = p.hand.filter((c) => c.instanceId === null || !returned.has(c.instanceId));
        return { ...p, deckSize: e.deckSize, hand: [...hand, ...e.drawn] };
      });

    case 'cardPlayed':
      return updatePlayer(s, e.side, (p) => {
        const index = indexOfCard(p.hand, e.card);
        const hand = p.hand.slice();
        if (index !== -1) hand.splice(index, 1);
        else if (e.handIndex >= 0 && e.handIndex < hand.length && isHiddenCard(hand[e.handIndex])) hand.splice(e.handIndex, 1);
        return { ...p, hand };
      });
    case 'spellCast':
    case 'spellCountered':
      return s;
    case 'secretSet':
      return updatePlayer(s, e.side, (p) => ({
        ...p,
        secrets: [...p.secrets, { instanceId: e.secret.instanceId, card: isHiddenCard(e.secret) ? null : e.secret }],
      }));
    case 'secretTriggered':
      return updatePlayer(s, e.side, (p) => {
        const index = p.secrets.findIndex((sec) => sec.instanceId !== null && sec.instanceId === e.secret.instanceId);
        const secrets = p.secrets.slice();
        // Unknown id (should not happen): drop the oldest, which is the one the engine fires first.
        secrets.splice(index === -1 ? 0 : index, 1);
        return { ...p, secrets };
      });

    case 'unitSummoned':
      return updatePlayer(s, e.side, (p) => ({ ...p, board: insertAt(p.board, e.position, unitFromCard(e.unit)) }));
    case 'unitTransformed':
      return updatePlayer(s, e.unit.side, (p) => {
        const index = p.board.findIndex((u) => u.instanceId === e.unit.id);
        const board = p.board.slice();
        const unit = unitFromCard(e.into);
        if (index === -1) return { ...p, board: insertAt(board, e.position, unit) };
        board[index] = unit;
        return { ...p, board };
      });
    case 'unitReturnedToHand': {
      const removed = removeUnit(s, e.unit);
      return updatePlayer(removed, e.side, (p) => ({ ...p, hand: insertAt(p.hand, e.handIndex, e.card) }));
    }
    case 'unitRemoved':
    case 'unitDied':
      return removeUnit(s, e.unit);
    case 'controlChanged': {
      const located = locateUnit(s, e.unit.id);
      if (!located) return s;
      const removed = removeUnit(s, { kind: 'unit', side: located.side, id: e.unit.id });
      return updatePlayer(removed, e.to, (p) => ({ ...p, board: insertAt(p.board, e.position, { ...located.unit, attacksMade: 0 }) }));
    }

    case 'attackDeclared':
      return updateUnit(s, e.attacker, (u) => ({ ...u, attacksMade: u.attacksMade + 1, sleeping: false }));
    case 'attackCancelled':
    case 'attackMissed':
    case 'triggered':
      return s;

    case 'damage':
    case 'heal':
      return setHealth(s, e.target, e.health);
    case 'divineShieldBroken':
      return updateUnit(s, e.unit, (u) => ({ ...u, divineShield: false }));
    case 'statsChanged':
      return updateUnit(s, e.unit, (u) => ({ ...u, attack: e.attack, health: e.health, maxHealth: e.maxHealth }));
    case 'keywordGained':
      return updateUnit(s, e.unit, (u) => ({ ...u, [KEYWORD_FIELD[e.keyword]]: true }));
    case 'keywordLost':
      return updateUnit(s, e.unit, (u) => ({ ...u, [KEYWORD_FIELD[e.keyword]]: false }));

    case 'heroAbilityUsed':
      return updatePlayer(s, e.side, (p) => ({ ...p, hero: { ...p.hero, ability: { ...p.hero.ability, usedThisTurn: true } } }));
    case 'heroHealthSwapped': {
      let next = s;
      for (const h of e.heroes) next = setHealth(next, { kind: 'hero', side: h.side }, h.health);
      return next;
    }

    case 'gameOver':
      return { ...s, result: { winner: e.winner, reason: e.reason, surrenderedBy: e.surrenderedBy } };
    case 'unknown':
      return s;
  }
}

/** Builds the board state of a unit entering play. */
export function unitFromCard(card: UnitCard): UnitState {
  if (card.instanceId === null) throw new Error(`unit ${card.name} has no instanceId`);
  return {
    instanceId: card.instanceId,
    card,
    attack: card.attack,
    health: card.health,
    maxHealth: card.maxHealth,
    taunt: card.taunt,
    divineShield: card.divineShield,
    frozen: card.frozen,
    // Exact "cannot attack this turn" rules come from the server snapshot; the reducer only
    // needs a sensible value until the next reconciliation.
    sleeping: false,
    attacksMade: 0,
    flags: {
      ...(card.cursed ? { cursed: true } : {}),
      ...(card.blind ? { blind: true } : {}),
    },
  };
}

function updatePlayer(s: GameSnapshot, side: Side, fn: (p: PlayerState) => PlayerState): GameSnapshot {
  const player = s.players[side];
  const updated = fn(player);
  if (updated === player) return s;
  return { ...s, players: { ...s.players, [side]: updated } };
}

function locateUnit(s: GameSnapshot, id: InstanceId): { side: Side; unit: UnitState } | null {
  for (const side of ['self', 'opponent'] as const) {
    const unit = s.players[side].board.find((u) => u.instanceId === id);
    if (unit) return { side, unit };
  }
  return null;
}

/** Updates a unit wherever it is (the ref's side may be stale after a control change). */
function updateUnit(s: GameSnapshot, ref: UnitRef, fn: (u: UnitState) => UnitState): GameSnapshot {
  const located = locateUnit(s, ref.id);
  if (!located) return s;
  return updatePlayer(s, located.side, (p) => ({ ...p, board: p.board.map((u) => (u.instanceId === ref.id ? fn(u) : u)) }));
}

function removeUnit(s: GameSnapshot, ref: UnitRef): GameSnapshot {
  const located = locateUnit(s, ref.id);
  if (!located) return s;
  return updatePlayer(s, located.side, (p) => ({ ...p, board: p.board.filter((u) => u.instanceId !== ref.id) }));
}

function setHealth(s: GameSnapshot, target: UnitRef | HeroRef, health: number): GameSnapshot {
  if (target.kind === 'hero') return updatePlayer(s, target.side, (p) => ({ ...p, hero: { ...p.hero, health } }));
  return updateUnit(s, target, (u) => ({ ...u, health }));
}

function insertAt<T>(list: readonly T[], index: number, item: T): T[] {
  const copy = list.slice();
  const at = Number.isInteger(index) && index >= 0 && index <= copy.length ? index : copy.length;
  copy.splice(at, 0, item);
  return copy;
}

function indexOfCard(hand: readonly HandCard[], card: HandCard): number {
  if (card.instanceId === null) return -1;
  return hand.findIndex((c) => c.instanceId === card.instanceId);
}

function removeCard(hand: readonly HandCard[], card: HandCard): HandCard[] {
  const index = indexOfCard(hand, card);
  if (index === -1) return hand.slice();
  const copy = hand.slice();
  copy.splice(index, 1);
  return copy;
}
