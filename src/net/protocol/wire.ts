/**
 * WIRE FORMAT of mysteria-server (Socket.IO messages). The ONLY place in the 2.0 client that
 * knows these shapes is `src/net/protocol/` — everything else speaks `src/domain`.
 *
 * Source of truth: `mysteria-server/docs/PROTOCOL.md` (server branch `remake-2.0`). Section
 * numbers (§) below refer to it. Shapes were checked against the server code
 * (`game/events.js`, `game/playerView.js`, `GameManager.js`, `server.js`) and against real
 * recorded games (`__fixtures__/`). Owner: WP-NET. When PROTOCOL.md changes, update this file,
 * `toDomain.ts`, `toWire.ts` and the tests together; the type-level checks in `toDomain.ts`
 * fail the build when the event list here and the domain event list drift apart.
 *
 * Everything that arrives is still validated at runtime: these types describe what the server
 * promises, not what a socket can deliver.
 */

// ── §1.2 sides, §1.5 entity references ──────────────────────────────────────

/** Viewer-relative side (§1.2). Legacy fields use absolute seats (0/1) instead. */
export type WireSide = 'self' | 'opponent';

/** Absolute seat number of the legacy fields (`playerIndex`, `currentPlayer`, `winner`). */
export type WireSeat = 0 | 1;

export interface WireHeroRef {
  kind: 'hero';
  owner: WireSide;
}

/** A unit on a board; `owner` is the board it is on at that moment. */
export interface WireUnitRef {
  kind: 'unit';
  instanceId: string;
  owner: WireSide;
}

/** A card that is not on a board (spell being cast, secret, Fate Token). */
export interface WireCardRef {
  kind: 'card';
  instanceId: string;
  owner: WireSide;
}

export type WireEntity = WireHeroRef | WireUnitRef | WireCardRef;

/** What a hero or unit target may be (attacks, damage, heal, chosen targets). */
export type WireTargetRef = WireHeroRef | WireUnitRef;

// ── §1.6 card views ─────────────────────────────────────────────────────────

export type WireCardType = 'unit' | 'spell' | 'secret';

/** Full card view (`events.js` `cardData()`). Units carry the stat block as well. */
export interface WireCardView {
  /** null = anonymous view (a public card going into a deck, §1.6). */
  instanceId: string | null;
  name: string;
  type: WireCardType;
  manaCost: number;
  effect: string;
  image: string;
  /** Lower case in events; the engine's hand objects may use other casing. Tokens: null. */
  rarity: string | null;
  attack?: number;
  health?: number;
  maxHealth?: number;
  hasTaunt?: boolean;
  hasDivineShield?: boolean;
  frozen?: boolean;
  /** Set at summon by Cursed Warrior (server review fixes, not in PROTOCOL.md yet). */
  isCursed?: boolean;
  /** Set at summon by Blind Assassin (server review fixes, not in PROTOCOL.md yet). */
  isBlind?: boolean;
}

/** Hidden view: the receiver may not know this card (§1.6, §5.6). */
export interface WireHiddenCardView {
  instanceId: string | null;
  hidden: true;
  /** Only a played secret is known to be a secret. */
  type?: WireCardType;
}

export type WireCard = WireCardView | WireHiddenCardView;

// ── §8 events ───────────────────────────────────────────────────────────────

/** `source` of most effect events: what caused it, or null for game rules (§5.1). */
type Source = WireEntity | null;

export type WireGameOverReason = 'heroDefeated' | 'surrender' | 'disconnect';

export type WireManaReason = 'turnStart' | 'cardPlayed' | 'heroAbility' | 'effect' | 'bonusMana' | 'overload';

export type WireKeyword = 'taunt' | 'divineShield' | 'frozen';

export type WireTrigger =
  | 'onPlay'
  | 'onSpellCast'
  | 'onAttack'
  | 'onCombat'
  | 'onKill'
  | 'onDamageTaken'
  | 'onDeath'
  | 'onUnitDeath'
  | 'onDivineShieldLost'
  | 'startOfTurn'
  | 'endOfTurn'
  /** Cursed Warrior's second hit (server review fixes, not in PROTOCOL.md yet). */
  | 'curse';

/**
 * Every event type of §8 with its fields (exactly 40). The engine writes them in
 * `game/events.js` / `game/gameLogic.js` / `game/combatLogic.js` / `GameManager.js`.
 */
export interface WireEventMap {
  // Game flow
  gameStarted: { firstPlayer: WireSide };
  turnEnded: { player: WireSide };
  turnStarted: { player: WireSide; turnNumber: number };
  gameOver: { winner: WireSide; reason: WireGameOverReason; surrenderedBy: WireSide | null; draw?: boolean };

  // Mana
  manaChanged: {
    player: WireSide;
    mana: number;
    maxMana: number;
    delta: number;
    overloaded: number;
    reason: WireManaReason;
    source: Source;
  };
  overloadScheduled: { player: WireSide; amount: number; total: number; source: Source };
  bonusManaScheduled: { player: WireSide; amount: number; total: number; source: Source };

  // Cards in hand and deck
  cardDrawn: { player: WireSide; card: WireCard; handIndex: number; deckSize: number; source: Source };
  cardBurned: { player: WireSide; card: WireCard; deckSize: number; source: Source };
  fatigue: { player: WireSide; amount: number };
  cardAddedToHand: { player: WireSide; card: WireCard; handIndex: number; reason: 'generated' | 'copied'; source: Source };
  cardDiscarded: { player: WireSide; card: WireCard; source: Source };
  cardRemovedFromHand: { player: WireSide; card: WireCard; reason: 'expired' };
  cardTransformed: { player: WireSide; from: WireCard; to: WireCard; handIndex: number };
  cardStolen: { from: WireSide; to: WireSide; card: WireCard; handIndex: number | null; burned: boolean; source: Source };
  cardsShuffledIntoDeck: { player: WireSide; cards: WireCard[]; deckSize: number; source: Source };
  handRedrawn: { player: WireSide; returned: WireCard[]; kept: string[]; drawn: WireCard[]; deckSize: number };

  // Playing cards
  cardPlayed: { player: WireSide; card: WireCard; handIndex: number; cost: number; extraCost?: number };
  unitSummoned: { player: WireSide; unit: WireCardView; position: number; reason: 'played' | 'summoned'; source: Source };
  spellCast: { player: WireSide; card: WireCardView; targets: WireEntity[] };
  spellCountered: { player: WireSide; card: WireCardRef; source: Source };
  secretSet: { player: WireSide; secret: WireCard };
  secretTriggered: {
    player: WireSide;
    secret: WireCardView;
    trigger: 'spellPlayed' | 'unitPlayed' | 'heroAttacked';
    triggeredBy: WireEntity | null;
    targets: WireEntity[];
  };
  heroAbilityUsed: { player: WireSide; heroId: number; abilityName: string | null; cost: number; targets: WireEntity[] };
  triggered: { source: WireUnitRef; name: string; trigger: WireTrigger; targets: WireEntity[] };

  // Combat
  attackDeclared: { attacker: WireUnitRef; target: WireTargetRef };
  attackMissed: { attacker: WireUnitRef; target: WireTargetRef; counterAttack: boolean; reason: 'blind' };
  attackCancelled: { attacker: WireUnitRef; reason: 'secret' | 'attackerDied' | 'frozen' | 'gameOver' | 'noTarget' };

  // Damage, healing, stats
  damage: {
    target: WireTargetRef;
    amount: number;
    health: number;
    lethal: boolean;
    source: Source;
    counterAttack?: boolean;
    cursed?: boolean;
    ignoresDivineShield?: boolean;
    bonus?: number;
    cause?: 'fatigue';
  };
  heal: { target: WireTargetRef; amount: number; health: number; source: Source };
  heroHealthSwapped: { heroes: Array<{ hero: WireHeroRef; health: number; previousHealth: number }>; source: Source };
  statsChanged: {
    unit: WireUnitRef;
    attack: number;
    health: number;
    maxHealth: number;
    attackDelta: number;
    healthDelta: number;
    reason: 'buff' | 'debuff' | 'reset' | 'swap';
    source: Source;
  };
  keywordGained: { unit: WireUnitRef; keyword: WireKeyword; refreshed?: boolean; source: Source };
  keywordLost: { unit: WireUnitRef; keyword: WireKeyword; source: Source };
  divineShieldBroken: { unit: WireUnitRef; source: Source };

  // Units leaving or changing
  unitDied: { unit: WireUnitRef; card: WireCardView; cause: 'damage' | 'destroyed' };
  unitRemoved: { unit: WireUnitRef; card: WireCardView; reason: 'noSpaceToReturn' };
  controlChanged: {
    unit: WireUnitRef;
    from: WireSide;
    to: WireSide;
    position: number;
    temporary: boolean;
    reason: 'mindControl' | 'phantomMirage' | 'mirageExpired';
    source: Source;
  };
  unitTransformed: { unit: WireUnitRef; into: WireCardView; position: number; source: Source };
  unitReturnedToHand: { unit: WireUnitRef; player: WireSide; card: WireCard; handIndex: number; source: Source };
}

export type WireEventType = keyof WireEventMap;

/** One event as sent: `{ seq, type, ...fields }` (§5.1). */
export type WireEventOf<T extends WireEventType> = { seq: number; type: T } & WireEventMap[T];

export type WireEvent = { [K in WireEventType]: WireEventOf<K> }[WireEventType];

/** Every event type, for runtime checks and tests. `satisfies` keeps it equal to the map. */
export const WIRE_EVENT_TYPES = Object.keys({
  gameStarted: 1,
  turnEnded: 1,
  turnStarted: 1,
  gameOver: 1,
  manaChanged: 1,
  overloadScheduled: 1,
  bonusManaScheduled: 1,
  cardDrawn: 1,
  cardBurned: 1,
  fatigue: 1,
  cardAddedToHand: 1,
  cardDiscarded: 1,
  cardRemovedFromHand: 1,
  cardTransformed: 1,
  cardStolen: 1,
  cardsShuffledIntoDeck: 1,
  handRedrawn: 1,
  cardPlayed: 1,
  unitSummoned: 1,
  spellCast: 1,
  spellCountered: 1,
  secretSet: 1,
  secretTriggered: 1,
  heroAbilityUsed: 1,
  triggered: 1,
  attackDeclared: 1,
  attackMissed: 1,
  attackCancelled: 1,
  damage: 1,
  heal: 1,
  heroHealthSwapped: 1,
  statsChanged: 1,
  keywordGained: 1,
  keywordLost: 1,
  divineShieldBroken: 1,
  unitDied: 1,
  unitRemoved: 1,
  controlChanged: 1,
  unitTransformed: 1,
  unitReturnedToHand: 1,
} satisfies Record<WireEventType, 1>) as WireEventType[];

// ── §9 targeting hints (reserved; absent until the server sends them) ──────────

export interface WireTargeting {
  mode: 'none' | 'random' | 'chosen';
  required: boolean;
  validTargets: WireTargetRef[];
}

// ── §4 game state view ──────────────────────────────────────────────────────

/** `player.hero` / `opponent.hero` (engine `Hero`). `name` is the player's username. */
export interface WireHero {
  name: string;
  health: number;
  maxHealth: number;
  hasUsedAbility: boolean;
  id?: number;
  abilityName?: string;
  abilityDescription?: string;
  abilityCost?: number;
  image?: string;
  /** §9 reserved. */
  abilityTargeting?: WireTargeting;
}

/** Engine unit on a board (`UnitCard` + flags the engine sets). Extra engine flags are ignored. */
export interface WireUnit {
  instanceId: string;
  id?: string | number;
  name: string;
  type?: 'unit';
  manaCost: number;
  attack: number;
  health: number;
  maxHealth?: number;
  effect: string;
  image: string;
  rarity?: string | null;
  hasTaunt?: boolean;
  hasDivineShield?: boolean;
  frozen?: boolean;
  canAttack?: boolean;
  hasAttacked?: boolean;
  attacksThisTurn?: number;
  canAttackTwice?: boolean;
  baseAttack?: number;
  isBlind?: boolean;
  isCursed?: boolean;
  frozenLastTurn?: boolean;
  /** Phantom Mirage: borrowed unit. */
  temporaryOwnerChange?: boolean;
  turnsUntilReturn?: number;
}

/** Own hand card (full engine card; `manaCost` is the current price). */
export interface WireOwnHandCard {
  instanceId: string;
  id?: string | number;
  name: string;
  type: WireCardType;
  manaCost: number;
  effect?: string;
  image?: string;
  rarity?: string | null;
  attack?: number;
  health?: number;
  maxHealth?: number;
  hasTaunt?: boolean;
  hasDivineShield?: boolean;
  /** §9 reserved. */
  targeting?: WireTargeting;
}

/** Opponent hand placeholder (`playerView.js`): only `instanceId` means anything. */
export interface WireHiddenHandCard {
  /** Random per message (legacy); never use. */
  id?: string;
  instanceId: string | null;
  type: 'unknown';
  isHidden: true;
  name: string;
  manaCost: number;
}

export type WireHandCard = WireOwnHandCard | WireHiddenHandCard;

/** Own secret (full engine card) or the opponent's (hidden until revealed). */
export interface WireSecret {
  instanceId: string | null;
  id?: string | number;
  name: string;
  type: 'secret';
  manaCost?: number;
  effect?: string;
  image?: string;
  rarity?: string | null;
  isSecret?: boolean;
  isRevealed?: boolean;
  triggerType?: string | null;
}

interface WirePlayerBase {
  hero: WireHero;
  field: WireUnit[];
  mana: number;
  maxMana: number;
  overloadedMana?: number;
  nextTurnExtraMana?: number;
  username: string;
  secrets: WireSecret[];
  /** 2.0 cosmetics: equipped card back slug (planned, WP-SRV-META; not in PROTOCOL.md yet). */
  cardBack?: string | null;
}

/** `gameState.player`: the receiver. */
export interface WireSelfPlayer extends WirePlayerBase {
  hand: WireOwnHandCard[];
  /** Number of cards left (legacy name). */
  deck: number;
}

/** `gameState.opponent`. */
export interface WireOpponentPlayer extends WirePlayerBase {
  hand: WireHiddenHandCard[];
  deckSize: number;
}

export type WirePlayer = WireSelfPlayer | WireOpponentPlayer;

/** Legacy per-player notification object (still produced by some server paths). */
export interface WireNotificationObject {
  message: string;
  forPlayer: number;
}

/** The `gameState` message (`playerView.js` + `GameManager.viewWithEvents`). */
export interface WireGameState {
  /** String. (PvP `joinGameResponse.gameId` is broken, B2; this one is fine.) */
  gameId: string;
  /** Receiver's seat. */
  playerIndex: WireSeat;
  /** Seat whose turn it is. */
  currentPlayer: WireSeat;
  /** Legacy, never changes. */
  turn?: number;
  turnNumber: number;
  gameOver: boolean;
  /** Seat once the game is over (seat 0 on a draw, §7 / PARITY B20). */
  winner: WireSeat | null;
  gameOverReason: WireGameOverReason | null;
  surrenderedBy: WireSide | null;
  /** The state reflects every event up to and including this seq. */
  eventSeq: number;
  /** Events this receiver has not been sent yet, in order (§5.2). */
  events: WireEvent[];
  player: WireSelfPlayer;
  opponent: WireOpponentPlayer;
  /** Plain text for this receiver (or the legacy object form). */
  notification: string | WireNotificationObject | null;
  /** Legacy HTML strings: never rendered by 2.0 (§10.8, SECURITY-AUDIT H1). */
  combatLogMessages?: unknown[];
  /** Legacy animation payload: ignored. */
  animation?: unknown;
  /** Legacy: ignored. */
  secretAnimation?: unknown;
}

// ── §2 client → server ──────────────────────────────────────────────────────

/** Target as the client sends it (§9): exactly these keys, the server refuses extra ones. */
export type WireTargetRequest = { kind: 'hero'; owner: WireSide } | { kind: 'unit'; owner: WireSide; instanceId: string };

export type WireDifficulty = 'easy' | 'medium' | 'hard';

/** Every message the client sends, with its payload (`undefined` = no payload). */
export interface WireClientMessages {
  /** `userId` must equal the authenticated user; `username` is ignored by the 2.0 server. */
  joinGame: { userId: string; username: string };
  cancelSearch: undefined;
  startAIGame: { difficulty: WireDifficulty };
  /** Without `lastEventSeq` (nothing held yet) the reply carries no events: adopt it. */
  attemptReconnect: { lastEventSeq?: number };
  /** Ack of the PvP `gameStarted` push (legacy presence handshake). */
  gameStarted: string;
  /** "The player left the result screen": sets both players `online` (PARITY B11). */
  gameEnded: string;
  request_online_players: undefined;
  playCard: { cardIndex: number; destinationIndex: number | null; target?: WireTargetRequest };
  attack: { attackerIndex: number; targetIndex: number | null; isHeroTarget: boolean };
  useHeroAbility: { target: WireTargetRequest } | undefined;
  endTurn: undefined;
  surrender: undefined;
  /** Without `lastEventSeq` the reply carries no events: adopt it. */
  resync: { lastEventSeq?: number };
  chatMessage: { message: string };
  /** Planned (WP-SRV-GAME emote relay); ignored by the server until then. */
  emote: { emote: string };
  /** Planned (SECURITY-AUDIT §4.8): fresh access token for a long-lived socket. */
  'auth:refresh': { token: string };
}

export type WireClientMessageName = keyof WireClientMessages;

/** Socket.IO handshake `auth` object (§1.1, SECURITY-AUDIT §4.8). */
export interface WireHandshakeAuth {
  token: string;
  /** Required by the 1.x server; ignored by the 2.0 server. */
  userId: string;
  /** Required by the 1.x server (it even uses it as the in-game name, M3); ignored by 2.0. */
  username: string;
  /** Version gate (SECURITY-AUDIT §4.8, Phase 4). */
  clientVersion: string;
}

// ── §3 server → client ──────────────────────────────────────────────────────

export interface WireJoinGameResponse {
  status: 'joined';
  /** PvP: serialises as `{}` today (B2) — use `gameState.gameId`. */
  gameId: unknown;
  isAIGame?: boolean;
}

export interface WireOnlinePlayer {
  id: string;
  username: string;
  rank: number;
  status: 'online' | 'searching' | 'in_game';
}

export interface WireRewards {
  gold: number;
  message?: string;
  completedChallenges: Array<{ challengeName: string; reward: number }>;
  challengeProgress: Array<{ challengeName: string; currentProgress: number; targetProgress: number }>;
}

export interface WireChatMessage {
  sender: string;
  message: string;
  timestamp: number;
}

/** Every message the server sends, with its payload. */
export interface WireServerMessages {
  gameState: WireGameState;
  joinGameResponse: WireJoinGameResponse;
  /** PvP only. */
  gameStarted: string;
  searchCancelled: undefined;
  reconnectedToGame: { gameId: string; gameState: WireGameState };
  reconnectFailed: undefined;
  opponentDisconnected: { message: string; remainingTime: number };
  opponentReconnected: undefined;
  /** Legacy: sent only when the opponent's reconnect window ran out. */
  gameOver: { winner: WireSeat; reason: 'opponent_disconnected' };
  rewardEarned: WireRewards;
  chatMessage: WireChatMessage;
  /** Broadcast; old builds wrapped it as `{ players }`. */
  online_players_update: WireOnlinePlayer[] | { players: WireOnlinePlayer[] };
  /** Legacy error channel: a string, or `{ message, details }` (AI start). */
  error: string | { message: string; details?: unknown };
  /** Planned (WP-SRV-GAME). */
  emote: { player: WireSide; emote: string };
}

export type WireServerMessageName = keyof WireServerMessages;

/** Messages that belong to a running game (routed to its `SocketGameConnection`). */
export const GAME_SCOPED_MESSAGES = [
  'gameState',
  'reconnectedToGame',
  'reconnectFailed',
  'opponentDisconnected',
  'opponentReconnected',
  'gameOver',
  'rewardEarned',
  'chatMessage',
  'emote',
  'error',
] as const satisfies readonly WireServerMessageName[];

export type GameScopedMessageName = (typeof GAME_SCOPED_MESSAGES)[number];
