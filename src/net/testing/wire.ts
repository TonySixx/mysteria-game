/**
 * Builders of wire messages for the net tests (server-shaped `gameState`s, units, cards,
 * events). Test-only: nothing in the app imports this file.
 */
import type { WireGameState, WireHero, WireOpponentPlayer, WireOwnHandCard, WireSelfPlayer, WireUnit } from '../protocol/wire';

type Loose<T> = { [K in keyof T]?: unknown } & Record<string, unknown>;

let idCounter = 0;
/** A 12-character instanceId (§1.4 format). */
export function wid(prefix = 'w'): string {
  idCounter += 1;
  return prefix + String(idCounter).padStart(12 - prefix.length, '0');
}

export function wireHero(partial: Loose<WireHero> = {}): WireHero {
  return {
    id: 1,
    name: 'Hero',
    image: 'mage',
    health: 30,
    maxHealth: 30,
    hasUsedAbility: false,
    abilityName: 'Fireblast',
    abilityDescription: 'Deal 2 damage to the enemy hero',
    abilityCost: 2,
    ...partial,
  } as WireHero;
}

export function wireUnit(partial: Loose<WireUnit> = {}): WireUnit {
  return {
    instanceId: wid('u'),
    id: 7,
    name: 'Earth Golem',
    type: 'unit',
    manaCost: 5,
    attack: 4,
    health: 8,
    maxHealth: 8,
    effect: 'Taunt',
    image: 'earthGolem',
    rarity: 'uncommon',
    hasTaunt: false,
    hasDivineShield: false,
    frozen: false,
    canAttack: true,
    hasAttacked: false,
    attacksThisTurn: 0,
    ...partial,
  } as WireUnit;
}

export function wireHandCard(partial: Loose<WireOwnHandCard> = {}): WireOwnHandCard {
  return {
    instanceId: wid('c'),
    id: 3,
    name: 'Fireball',
    type: 'spell',
    manaCost: 4,
    effect: 'Deal 6 damage to the enemy hero',
    image: 'fireball',
    rarity: 'rare',
    ...partial,
  } as WireOwnHandCard;
}

export function hiddenHandCard(instanceId = wid('h')) {
  return { id: 'x', instanceId, type: 'unknown' as const, isHidden: true as const, name: 'Hidden Card', manaCost: 0 };
}

export interface StateOptions {
  gameId?: string;
  /** Receiver's seat. Default 0. */
  seat?: 0 | 1;
  /** Seat whose turn it is. Default: the receiver's. */
  current?: 0 | 1;
  seq?: number;
  events?: unknown[];
  turnNumber?: number;
  self?: Loose<WireSelfPlayer>;
  opponent?: Loose<WireOpponentPlayer>;
  extra?: Record<string, unknown>;
}

export function wireState(o: StateOptions = {}): WireGameState {
  const seat = o.seat ?? 0;
  return {
    gameId: o.gameId ?? 'game-1',
    playerIndex: seat,
    currentPlayer: o.current ?? seat,
    turn: 0,
    turnNumber: o.turnNumber ?? 1,
    gameOver: false,
    winner: null,
    gameOverReason: null,
    surrenderedBy: null,
    eventSeq: o.seq ?? 0,
    events: (o.events ?? []) as WireGameState['events'],
    player: {
      hero: wireHero(),
      hand: [],
      field: [],
      deck: 20,
      mana: 3,
      maxMana: 3,
      overloadedMana: 0,
      nextTurnExtraMana: 0,
      username: 'test_remake_1',
      secrets: [],
      ...o.self,
    } as WireSelfPlayer,
    opponent: {
      hero: wireHero({ id: 2, image: 'priest', abilityName: 'Lesser Heal' }),
      hand: [],
      field: [],
      deckSize: 20,
      mana: 3,
      maxMana: 3,
      overloadedMana: 0,
      nextTurnExtraMana: 0,
      username: 'test_remake_2',
      secrets: [],
      ...o.opponent,
    } as WireOpponentPlayer,
    notification: null,
    ...o.extra,
  } as WireGameState;
}

/** A wire event (`seq` first, like the server writes it). */
export function wev(seq: number, type: string, fields: Record<string, unknown> = {}): Record<string, unknown> {
  return { seq, type, ...fields };
}

/** `count` filler events (`turnStarted` / `manaChanged` pairs are not needed: any readable event). */
export function fillerEvents(fromSeq: number, count: number): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, i) => wev(fromSeq + i, 'turnEnded', { player: 'opponent' }));
}
