import type { CardFace, HandCard, UnitCard } from './cards';
import type { EntityRef, HeroRef, TargetRef, UnitRef } from './entities';
import type { GameOverReason, InstanceId, Keyword, Side } from './types';

/**
 * The ordered things that happen in a game, as the 3D board needs them.
 *
 * Mirrors the server event stream (mysteria-server `game/events.js`, contract in
 * `docs/PROTOCOL.md`) but is owned by the client: `src/net/protocol` maps the wire
 * format onto these types, nothing else in the client sees the wire.
 *
 * Every event carries the RESULTING values (health after the hit, mana after the change…),
 * so applying an event is a plain assignment and never re-implements a game rule.
 * `source` names what caused the change (a unit, hero or card) or null.
 */
export interface GameEventMap {
  /** First event of a game (hero intro lines, who starts). */
  gameStarted: { firstSide: Side };
  turnStarted: { side: Side; turn: number };
  turnEnded: { side: Side };

  manaChanged: { side: Side; mana: number; maxMana: number; delta: number; pendingOverload: number; reason: string; source: EntityRef | null };
  overloadScheduled: { side: Side; amount: number; total: number; source: EntityRef | null };
  bonusManaScheduled: { side: Side; amount: number; total: number; source: EntityRef | null };

  cardDrawn: { side: Side; card: HandCard; handIndex: number; deckSize: number; source: EntityRef | null };
  cardBurned: { side: Side; card: HandCard; deckSize: number; source: EntityRef | null };
  fatigue: { side: Side; amount: number };
  cardAddedToHand: { side: Side; card: HandCard; handIndex: number; reason: string; source: EntityRef | null };
  cardRemovedFromHand: { side: Side; card: HandCard; reason: string };
  cardDiscarded: { side: Side; card: HandCard; source: EntityRef | null };
  /** A card in hand turned into another (Hand of Fate → Fate Token). */
  cardTransformed: { side: Side; from: HandCard; to: HandCard; handIndex: number };
  /** Mind Theft. `handIndex` null + `burned` when the thief's hand was full. */
  cardStolen: { from: Side; to: Side; card: HandCard; handIndex: number | null; burned: boolean; source: EntityRef | null };
  cardsShuffledIntoDeck: { side: Side; cards: HandCard[]; deckSize: number; source: EntityRef | null };
  /** Hand of Fate: `returned` went back into the deck, `kept` stayed (The Coin), `drawn` are the new cards. */
  handRedrawn: { side: Side; returned: HandCard[]; kept: InstanceId[]; drawn: HandCard[]; deckSize: number };

  /**
   * A card leaves the hand to be played (before its effect). `extraCost` = Spell Breaker tax.
   * `target` + `targetMode` (TARGETING-PROPOSAL §6.3/§7.2): where the effect will go and whether
   * the player chose it or chance did; both absent for untargeted / fixed effects.
   */
  cardPlayed: { side: Side; card: HandCard; handIndex: number; cost: number; extraCost: number; target?: TargetRef | null; targetMode?: TargetMode };
  /**
   * The spell's effect starts (after secrets had their chance). `targets`: every unit/hero its
   * effects landed on, in order (filled by the server even when the engine picked them at random).
   */
  spellCast: { side: Side; card: CardFace; targets?: EntityRef[]; target?: TargetRef | null; targetMode?: TargetMode };
  spellCountered: { side: Side; cardId: InstanceId | null; by: EntityRef | null };
  secretSet: { side: Side; secret: HandCard };
  secretTriggered: { side: Side; secret: CardFace; trigger: string; triggeredBy: EntityRef | null; targets?: EntityRef[] };

  unitSummoned: { side: Side; unit: UnitCard; position: number; reason: 'played' | 'summoned' | string; source: EntityRef | null };
  unitTransformed: { unit: UnitRef; into: UnitCard; position: number; source: EntityRef | null };
  unitReturnedToHand: { unit: UnitRef; side: Side; card: HandCard; handIndex: number; source: EntityRef | null };
  /** Gone without dying (e.g. a borrowed unit with no room to return). */
  unitRemoved: { unit: UnitRef; card: CardFace; reason: string };
  unitDied: { unit: UnitRef; card: CardFace; cause: string };
  controlChanged: { unit: UnitRef; from: Side; to: Side; position: number; temporary: boolean; reason: string; source: EntityRef | null };

  attackDeclared: { attacker: UnitRef; target: TargetRef | null };
  attackCancelled: { attacker: UnitRef | null; reason: string };
  attackMissed: { attacker: UnitRef; target: EntityRef; counterAttack: boolean; reason: string };

  /**
   * `counterAttack`: the defender's hit back; `cursed`: Cursed Warrior's second hit;
   * `ignoresDivineShield`: Death Touch; `bonus`: hero-damage modifier; `cause: 'fatigue'`.
   */
  damage: {
    target: UnitRef | HeroRef;
    amount: number;
    health: number;
    lethal: boolean;
    source: EntityRef | null;
    counterAttack?: boolean;
    cursed?: boolean;
    ignoresDivineShield?: boolean;
    bonus?: number;
    cause?: string;
  };
  heal: { target: UnitRef | HeroRef; amount: number; health: number; source: EntityRef | null };
  divineShieldBroken: { unit: UnitRef; source: EntityRef | null };
  statsChanged: {
    unit: UnitRef;
    attack: number;
    health: number;
    maxHealth: number;
    attackDelta: number;
    healthDelta: number;
    reason: string;
    source: EntityRef | null;
  };
  keywordGained: { unit: UnitRef; keyword: Keyword; refreshed: boolean; source: EntityRef | null };
  keywordLost: { unit: UnitRef; keyword: Keyword; source: EntityRef | null };
  /** A unit's ability fires; its effects follow as separate events. */
  triggered: { source: UnitRef; name: string; trigger: string; targets?: EntityRef[]; target?: TargetRef | null; targetMode?: TargetMode };

  heroAbilityUsed: { side: Side; heroId: number; abilityName: string | null; cost: number; targets?: EntityRef[]; target?: TargetRef | null; targetMode?: TargetMode };
  heroHealthSwapped: { heroes: Array<{ side: Side; health: number; previousHealth: number }>; source: EntityRef | null };

  gameOver: { winner: Side | 'draw'; reason: GameOverReason; surrenderedBy: Side | null };

  /** A wire event this client version does not know. Shown as nothing; the snapshot fixes the state. */
  unknown: { wireType: string; raw: unknown };
}

export type GameEventType = keyof GameEventMap;

/** How an effect's target was picked: by the player (`chosen`) or by chance (`random`). */
export type TargetMode = 'chosen' | 'random';

export type GameEventOf<T extends GameEventType> = { type: T; seq: number } & GameEventMap[T];

export type GameEvent = { [K in GameEventType]: GameEventOf<K> }[GameEventType];

/** Helper for tests and dev scripts. */
export function makeEvent<T extends GameEventType>(type: T, seq: number, fields: GameEventMap[T]): GameEventOf<T> {
  return { type, seq, ...fields } as GameEventOf<T>;
}

/** The entity an event is "about" (where its main visual lands), if any. */
export function primaryTarget(event: GameEvent): EntityRef | null {
  switch (event.type) {
    case 'damage':
    case 'heal':
      return event.target;
    case 'divineShieldBroken':
    case 'statsChanged':
    case 'keywordGained':
    case 'keywordLost':
    case 'unitDied':
    case 'unitRemoved':
    case 'unitTransformed':
    case 'unitReturnedToHand':
    case 'controlChanged':
      return event.unit;
    case 'attackDeclared':
      return event.target;
    case 'attackMissed':
      return event.target;
    case 'triggered':
      return event.source;
    default:
      return null;
  }
}

/** `source` of an event when it has one. */
export function eventSource(event: GameEvent): EntityRef | null {
  return 'source' in event ? event.source : null;
}

/** Every event type, in PROTOCOL.md §8 order (plus `unknown`). Tests use it to prove coverage. */
export const GAME_EVENT_TYPES: readonly GameEventType[] = [
  'gameStarted',
  'turnStarted',
  'turnEnded',
  'gameOver',
  'manaChanged',
  'overloadScheduled',
  'bonusManaScheduled',
  'cardDrawn',
  'cardBurned',
  'fatigue',
  'cardAddedToHand',
  'cardDiscarded',
  'cardRemovedFromHand',
  'cardTransformed',
  'cardStolen',
  'cardsShuffledIntoDeck',
  'handRedrawn',
  'cardPlayed',
  'unitSummoned',
  'spellCast',
  'spellCountered',
  'secretSet',
  'secretTriggered',
  'heroAbilityUsed',
  'triggered',
  'attackDeclared',
  'attackMissed',
  'attackCancelled',
  'damage',
  'heal',
  'heroHealthSwapped',
  'statsChanged',
  'keywordGained',
  'keywordLost',
  'divineShieldBroken',
  'unitDied',
  'unitRemoved',
  'controlChanged',
  'unitTransformed',
  'unitReturnedToHand',
  'unknown',
];

/**
 * Events that start a player action (PROTOCOL.md §5.3 / §10.5): everything up to the next root
 * belongs to the same action.
 */
export function isRootEvent(event: GameEvent): boolean {
  switch (event.type) {
    case 'cardPlayed':
    case 'attackDeclared':
    case 'heroAbilityUsed':
    case 'turnEnded':
    case 'turnStarted':
    case 'gameStarted':
    case 'gameOver':
      return true;
    default:
      return false;
  }
}

/**
 * The entity whose effects follow a "cause" event (PROTOCOL.md §5.7): the spell card, the secret,
 * the hero (power) or the unit (ability). Later effect events carry it as `source`.
 */
export function causeEntity(event: GameEvent): EntityRef | null {
  switch (event.type) {
    case 'spellCast':
      return event.card.instanceId === null ? null : { kind: 'card', side: event.side, id: event.card.instanceId };
    case 'secretTriggered':
      return event.secret.instanceId === null ? null : { kind: 'card', side: event.side, id: event.secret.instanceId };
    case 'heroAbilityUsed':
      return { kind: 'hero', side: event.side };
    case 'triggered':
      return event.source;
    default:
      return null;
  }
}
