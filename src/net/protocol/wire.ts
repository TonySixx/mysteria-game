/**
 * WIRE FORMAT of mysteria-server (Socket.IO messages). The ONLY place in the 2.0 client that
 * knows these shapes is `src/net/protocol/` — everything else uses `src/domain`.
 *
 * Source of truth: `mysteria-server/docs/PROTOCOL.md` (server branch remake-2.0, f8b5e38,
 * under review). Section numbers below (§) refer to it. Owner: WP-NET. When PROTOCOL.md
 * changes, update this file, `toDomain.ts`, `toWire.ts` and `protocol.test.ts` together.
 */

export type WireSide = 'self' | 'opponent';

/** `{ kind, instanceId?, owner }` — events.js `unitEntity` / `heroEntity` / `cardEntity`. */
export interface WireEntity {
  kind: 'unit' | 'hero' | 'card';
  instanceId?: string | null;
  owner: WireSide;
}

/** events.js `cardData()` projected for the viewer. */
export interface WireCardData {
  instanceId: string | null;
  name: string;
  type: 'unit' | 'spell' | 'secret';
  manaCost: number;
  effect: string;
  image: string;
  rarity: string | null;
  attack?: number;
  health?: number;
  maxHealth?: number;
  hasTaunt?: boolean;
  hasDivineShield?: boolean;
  frozen?: boolean;
}

/** A card the viewer may not see: `{ instanceId, hidden: true, ...hints }`. */
export interface WireHiddenCard {
  instanceId: string | null;
  hidden: true;
  type?: 'unit' | 'spell' | 'secret';
}

export type WireCard = WireCardData | WireHiddenCard;

/** Every event: `{ seq, type, ...fields }`; fields reference sides, entities and cards above. */
export interface WireEvent {
  seq: number;
  type: string;
  [field: string]: unknown;
}

/** §9 (reserved, not sent yet): per hand card / hero power targeting hint. */
export interface WireTargeting {
  mode: 'none' | 'random' | 'chosen';
  required: boolean;
  validTargets: WireEntity[];
}

/** §4 hero object. */
export interface WireHero {
  abilityTargeting?: WireTargeting;
  id?: number;
  name: string;
  health: number;
  maxHealth: number;
  hasUsedAbility: boolean;
  abilityName?: string;
  abilityDescription?: string;
  abilityCost?: number;
  image?: string;
}

/** Engine unit on the board (CardClasses.js `UnitCard` + flags set by the engine). */
export interface WireUnit {
  id?: string | number;
  instanceId: string;
  name: string;
  type?: 'unit';
  manaCost: number;
  attack: number;
  health: number;
  maxHealth?: number;
  baseAttack?: number;
  effect: string;
  image: string;
  rarity: string | null;
  hasTaunt?: boolean;
  hasDivineShield?: boolean;
  frozen?: boolean;
  hasAttacked?: boolean;
  canAttack?: boolean;
  attacksThisTurn?: number;
  canAttackTwice?: boolean;
  isBlind?: boolean;
  isCursed?: boolean;
  turnsUntilReturn?: number;
}

/** Own hand card (full engine card) or opponent placeholder (`isHidden`). */
export interface WireHandCard {
  id?: string | number;
  instanceId?: string | null;
  name: string;
  type: string;
  manaCost: number;
  effect?: string;
  image?: string;
  rarity?: string | null;
  attack?: number;
  health?: number;
  maxHealth?: number;
  isHidden?: boolean;
  /** §9 reserved. */
  targeting?: WireTargeting;
}

export interface WireSecret {
  id?: string | number;
  instanceId?: string | null;
  name: string;
  type: 'secret';
  manaCost?: number;
  effect?: string;
  image?: string;
  rarity?: string | null;
  isRevealed?: boolean;
  triggerType?: string | null;
}

export interface WirePlayer {
  hero: WireHero;
  hand: WireHandCard[];
  field: WireUnit[];
  /** Own side: number of cards left (legacy name). */
  deck?: number;
  /** Opponent side: number of cards left. */
  deckSize?: number;
  mana: number;
  maxMana: number;
  overloadedMana?: number;
  nextTurnExtraMana?: number;
  username: string;
  secrets: WireSecret[];
  /** 2.0: equipped card back slug (WP-SRV-META). */
  cardBack?: string | null;
}

/** The `gameState` message (playerView.js). */
export interface WireGameState {
  gameId: unknown;
  currentPlayer: number;
  turn?: number;
  turnNumber?: number;
  gameOver: boolean;
  winner: number | null;
  gameOverReason?: string | null;
  surrenderedBy?: WireSide | null;
  playerIndex: number;
  /** State reflects all events up to and including this seq. */
  eventSeq?: number;
  /** Events this viewer has not received yet, ordered by seq. */
  events?: WireEvent[];
  player: WirePlayer;
  opponent: WirePlayer;
  /** Toast text; the attack-twice rejection sends `{ message, forPlayer }` instead of a string. */
  notification?: string | { message: string; forPlayer: number } | null;
  combatLogMessages?: Array<{ message: string; timestamp: number }>;
  isAIGame?: boolean;
}

/** Target as the client sends it (proposal in PARITY §3.6.5; confirm in PROTOCOL.md). */
export interface WireTarget {
  kind: 'unit' | 'hero';
  owner: WireSide;
  instanceId?: string;
}

/** Client → server messages and their payloads. */
export interface WireClientMessages {
  playCard: { cardIndex: number; destinationIndex: number | null; target?: WireTarget | null };
  attack: { attackerIndex: number; targetIndex: number | null; isHeroTarget: boolean };
  useHeroAbility: { target?: WireTarget | null } | undefined;
  endTurn: undefined;
  surrender: undefined;
  chatMessage: { message: string };
  /** Not implemented by the server yet (WP-SRV-GAME). */
  emote: { emote: string };
  resync: { lastEventSeq: number };
  attemptReconnect: { lastEventSeq: number };
}

export type WireClientMessageName = keyof WireClientMessages;

/** Server → client messages the match layer listens to. */
export interface WireServerMessages {
  gameState: WireGameState;
  error: string | { message: string; details?: unknown };
  chatMessage: { sender: string; message: string; timestamp: number };
  /** Not implemented by the server yet (WP-SRV-GAME). */
  emote: { player: WireSide; emote: string };
  opponentDisconnected: { message: string; remainingTime: number };
  opponentReconnected: undefined;
  reconnectedToGame: { gameId: unknown; gameState: WireGameState };
  reconnectFailed: undefined;
  /** Only sent when the opponent's reconnect window ran out. */
  gameOver: { winner: number; reason: string };
  rewardEarned: WireRewards;
}

export interface WireRewards {
  gold: number;
  message?: string;
  completedChallenges: Array<{ challengeName: string; reward: number }>;
  challengeProgress: Array<{ challengeName: string; currentProgress: number; targetProgress: number }>;
}
