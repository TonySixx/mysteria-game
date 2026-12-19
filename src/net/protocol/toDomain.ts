/**
 * Wire → domain mapping (server messages to `src/domain` types), per mysteria-server
 * `docs/PROTOCOL.md` (§ numbers below). Pure functions; the per-game state (last seq, draw
 * flag, fatigue) lives in `GameStateReader`, used by `SocketGameConnection`.
 *
 * Nothing here throws on server data: an event it cannot read becomes an `unknown` event, a
 * malformed snapshot is rejected by `readGameState` (the caller logs and drops it). The
 * authoritative snapshot repairs anything an unreadable event would have changed (§5.5).
 */
import type { CardFace, HandCard, HiddenCard, UnitCard } from '../../domain/cards';
import type { EntityRef, HeroRef, TargetRef, UnitRef } from '../../domain/entities';
import type { GameEvent, GameEventMap, GameEventType } from '../../domain/events';
import type {
  GameResult,
  GameSnapshot,
  HeroState,
  PlayerState,
  SecretState,
  Targeting,
  UnitFlags,
  UnitState,
  ViewerHints,
} from '../../domain/snapshot';
import { RARITIES, type CardType, type GameOverReason, type Keyword, type Rarity, type Side } from '../../domain/types';
import type { MatchMessage, MatchRewards } from '../GameConnection';
import type { RejectionCode } from '../rejections';
import { readServerText } from './serverText';
import type {
  WireEventMap,
  WireEventOf,
  WireEventType,
  WireGameState,
  WireHero,
  WireRewards,
  WireSecret,
  WireTargeting,
  WireUnit,
} from './wire';

// ── type-level contract checks ──────────────────────────────────────────────

type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Assert<T extends true> = T;

/**
 * Compile-time check: the wire event list (PROTOCOL §8, `wire.ts`) and the domain event list
 * (`domain/events.ts`, minus `unknown`) are the same set. Adding an event on one side only
 * fails the build here.
 */
export type WireAndDomainEventsMatch = Assert<Equals<WireEventType, Exclude<GameEventType, 'unknown'>>>;

/** One mapper per event type, reading the typed wire fields and producing every domain field. */
type EventMappers = { [T in WireEventType]: (w: WireEventOf<T>) => GameEventMap[T] };

// ── defensive readers ───────────────────────────────────────────────────────

/** Thrown inside a mapper for data it cannot use; turned into an `unknown` event. */
class WireError extends Error {}

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/** A number the event cannot do without (positions, results). */
function reqNum(v: unknown, what: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new WireError(`${what} is not a number`);
  return v;
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function side(v: unknown): Side {
  if (v === 'self' || v === 'opponent') return v;
  throw new WireError(`bad side ${String(v)}`);
}

function optSide(v: unknown): Side | null {
  return v === 'self' || v === 'opponent' ? v : null;
}

function rarity(v: unknown): Rarity | null {
  const lower = typeof v === 'string' ? v.toLowerCase() : '';
  return (RARITIES as readonly string[]).includes(lower) ? (lower as Rarity) : null;
}

function cardType(v: unknown): CardType | null {
  return v === 'unit' || v === 'spell' || v === 'secret' ? v : null;
}

function list(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

// ── cards (§1.6) ────────────────────────────────────────────────────────────

/** Full card view → domain face. The legacy engine `id` is never read (§1.4). */
export function cardFace(raw: unknown): CardFace {
  if (!isObj(raw)) throw new WireError('card is not an object');
  const type = cardType(raw.type);
  if (!type) throw new WireError(`card has no known type (${String(raw.type)})`);
  const face: CardFace = {
    instanceId: typeof raw.instanceId === 'string' ? raw.instanceId : null,
    name: str(raw.name, '?'),
    type,
    rarity: rarity(raw.rarity),
    manaCost: num(raw.manaCost),
    effect: str(raw.effect),
    image: str(raw.image),
  };
  if (type === 'unit') {
    face.attack = num(raw.attack);
    face.health = num(raw.health);
    face.maxHealth = num(raw.maxHealth, face.health);
  }
  return face;
}

function hiddenCard(raw: Obj): HiddenCard {
  const hidden: HiddenCard = { instanceId: typeof raw.instanceId === 'string' ? raw.instanceId : null, hidden: true };
  const type = cardType(raw.type);
  if (type) hidden.type = type;
  return hidden;
}

/** A card view that may be hidden (`{ instanceId, hidden: true }`) or a hand placeholder (`isHidden`). */
export function handCard(raw: unknown): HandCard {
  if (!isObj(raw)) throw new WireError('card is not an object');
  if (raw.hidden === true || raw.isHidden === true) return hiddenCard(raw);
  return cardFace(raw);
}

/** A unit card view (summon, transform): face + live stats and keywords. */
export function unitCard(raw: unknown): UnitCard {
  const face = cardFace(raw);
  const c = raw as Obj;
  if (typeof c.instanceId !== 'string') throw new WireError('unit card without instanceId');
  return {
    ...face,
    type: 'unit',
    attack: num(c.attack),
    health: num(c.health),
    maxHealth: num(c.maxHealth, num(c.health)),
    taunt: c.hasTaunt === true,
    divineShield: c.hasDivineShield === true,
    frozen: c.frozen === true,
  };
}

/** A board unit of the snapshot (§4): live stats, keywords, attack readiness, rule flags. */
export function unitState(raw: WireUnit): UnitState {
  const card = unitCard(raw);
  const hasAttacked = raw.hasAttacked === true;
  const flags: UnitFlags = {};
  if (raw.isBlind) flags.blind = true;
  if (raw.isCursed) flags.cursed = true;
  if (raw.canAttackTwice) flags.attackTwice = true;
  if (raw.temporaryOwnerChange && typeof raw.turnsUntilReturn === 'number') flags.returnsInTurns = raw.turnsUntilReturn;
  const state: UnitState = {
    instanceId: card.instanceId as string,
    card,
    attack: card.attack,
    health: card.health,
    maxHealth: card.maxHealth,
    taunt: card.taunt,
    divineShield: card.divineShield,
    frozen: card.frozen,
    // Mysteria has no summoning sickness: `canAttack === false` on an unused, unfrozen unit
    // means a card rule stops it this turn ("cannot attack the turn it is played").
    sleeping: raw.canAttack === false && !hasAttacked && raw.frozen !== true,
    attacksMade: Math.max(num(raw.attacksThisTurn), hasAttacked ? 1 : 0),
    flags,
  };
  if (typeof raw.baseAttack === 'number') state.baseAttack = raw.baseAttack;
  return state;
}

// ── entity references (§1.5) ────────────────────────────────────────────────

/** Any reference; null for null/absent or unreadable ones. */
export function entityRef(raw: unknown): EntityRef | null {
  if (!isObj(raw)) return null;
  const owner = optSide(raw.owner);
  if (!owner) return null;
  if (raw.kind === 'hero') return { kind: 'hero', side: owner };
  if ((raw.kind === 'unit' || raw.kind === 'card') && typeof raw.instanceId === 'string' && raw.instanceId) {
    return { kind: raw.kind, side: owner, id: raw.instanceId };
  }
  return null;
}

function unitRef(raw: unknown): UnitRef {
  const ref = entityRef(raw);
  if (!ref || ref.kind !== 'unit') throw new WireError('expected a unit reference');
  return ref;
}

function targetRef(raw: unknown): TargetRef {
  const ref = entityRef(raw);
  if (!ref || ref.kind === 'card') throw new WireError('expected a unit or hero reference');
  return ref;
}

function heroRef(raw: unknown): HeroRef {
  const ref = entityRef(raw);
  if (!ref || ref.kind !== 'hero') throw new WireError('expected a hero reference');
  return ref;
}

/** `source` fields: an entity or null (game rules). */
function source(raw: unknown): EntityRef | null {
  return entityRef(raw);
}

/** `targets` lists (§5.7): unreadable entries are skipped, order kept. */
function refList(raw: unknown): EntityRef[] {
  return list(raw)
    .map(entityRef)
    .filter((r): r is EntityRef => r !== null);
}

function keyword(v: unknown): Keyword {
  if (v === 'taunt' || v === 'divineShield' || v === 'frozen') return v;
  throw new WireError(`unknown keyword ${String(v)}`);
}

export function gameOverReason(v: unknown): GameOverReason {
  if (v === 'heroDefeated' || v === 'surrender' || v === 'disconnect') return v;
  if (v === 'opponent_disconnected') return 'disconnect';
  return 'unknown';
}

// ── events (§8) ─────────────────────────────────────────────────────────────

const MAPPERS: EventMappers = {
  // Game flow
  gameStarted: (w) => ({ firstSide: side(w.firstPlayer) }),
  turnEnded: (w) => ({ side: side(w.player) }),
  turnStarted: (w) => ({ side: side(w.player), turn: reqNum(w.turnNumber, 'turnNumber') }),
  gameOver: (w) => ({
    winner: w.draw === true ? 'draw' : side(w.winner),
    reason: gameOverReason(w.reason),
    surrenderedBy: optSide(w.surrenderedBy),
  }),

  // Mana
  manaChanged: (w) => ({
    side: side(w.player),
    mana: reqNum(w.mana, 'mana'),
    maxMana: reqNum(w.maxMana, 'maxMana'),
    delta: num(w.delta),
    pendingOverload: num(w.overloaded),
    reason: str(w.reason),
    source: source(w.source),
  }),
  overloadScheduled: (w) => ({ side: side(w.player), amount: num(w.amount), total: reqNum(w.total, 'total'), source: source(w.source) }),
  bonusManaScheduled: (w) => ({ side: side(w.player), amount: num(w.amount), total: reqNum(w.total, 'total'), source: source(w.source) }),

  // Cards in hand and deck
  cardDrawn: (w) => ({
    side: side(w.player),
    card: handCard(w.card),
    handIndex: reqNum(w.handIndex, 'handIndex'),
    deckSize: reqNum(w.deckSize, 'deckSize'),
    source: source(w.source),
  }),
  cardBurned: (w) => ({ side: side(w.player), card: handCard(w.card), deckSize: reqNum(w.deckSize, 'deckSize'), source: source(w.source) }),
  fatigue: (w) => ({ side: side(w.player), amount: num(w.amount) }),
  cardAddedToHand: (w) => ({
    side: side(w.player),
    card: handCard(w.card),
    handIndex: reqNum(w.handIndex, 'handIndex'),
    reason: str(w.reason),
    source: source(w.source),
  }),
  cardDiscarded: (w) => ({ side: side(w.player), card: handCard(w.card), source: source(w.source) }),
  cardRemovedFromHand: (w) => ({ side: side(w.player), card: handCard(w.card), reason: str(w.reason) }),
  cardTransformed: (w) => ({ side: side(w.player), from: handCard(w.from), to: handCard(w.to), handIndex: reqNum(w.handIndex, 'handIndex') }),
  cardStolen: (w) => {
    const burned = w.burned === true;
    const index = typeof w.handIndex === 'number' && Number.isInteger(w.handIndex) && w.handIndex >= 0 ? w.handIndex : null;
    if (!burned && index === null) throw new WireError('cardStolen without handIndex');
    return { from: side(w.from), to: side(w.to), card: handCard(w.card), handIndex: burned ? null : index, burned, source: source(w.source) };
  },
  cardsShuffledIntoDeck: (w) => ({
    side: side(w.player),
    cards: list(w.cards).map(handCard),
    deckSize: reqNum(w.deckSize, 'deckSize'),
    source: source(w.source),
  }),
  handRedrawn: (w) => ({
    side: side(w.player),
    returned: list(w.returned).map(handCard),
    kept: list(w.kept).filter((id): id is string => typeof id === 'string'),
    drawn: list(w.drawn).map(handCard),
    deckSize: reqNum(w.deckSize, 'deckSize'),
  }),

  // Playing cards
  cardPlayed: (w) => ({
    side: side(w.player),
    card: handCard(w.card),
    handIndex: reqNum(w.handIndex, 'handIndex'),
    cost: num(w.cost),
    extraCost: num(w.extraCost),
  }),
  unitSummoned: (w) => ({
    side: side(w.player),
    unit: unitCard(w.unit),
    position: reqNum(w.position, 'position'),
    reason: str(w.reason, 'summoned'),
    source: source(w.source),
  }),
  spellCast: (w) => ({ side: side(w.player), card: cardFace(w.card), targets: refList(w.targets) }),
  spellCountered: (w) => {
    const card = entityRef(w.card);
    return { side: side(w.player), cardId: card && card.kind !== 'hero' ? card.id : null, by: source(w.source) };
  },
  secretSet: (w) => ({ side: side(w.player), secret: handCard(w.secret) }),
  secretTriggered: (w) => ({
    side: side(w.player),
    secret: cardFace(w.secret),
    trigger: str(w.trigger),
    triggeredBy: entityRef(w.triggeredBy),
    targets: refList(w.targets),
  }),
  heroAbilityUsed: (w) => ({
    side: side(w.player),
    heroId: num(w.heroId),
    abilityName: typeof w.abilityName === 'string' ? w.abilityName : null,
    cost: num(w.cost),
    targets: refList(w.targets),
  }),
  triggered: (w) => ({ source: unitRef(w.source), name: str(w.name), trigger: str(w.trigger), targets: refList(w.targets) }),

  // Combat
  attackDeclared: (w) => ({ attacker: unitRef(w.attacker), target: targetRef(w.target) }),
  attackMissed: (w) => ({ attacker: unitRef(w.attacker), target: targetRef(w.target), counterAttack: w.counterAttack === true, reason: str(w.reason) }),
  attackCancelled: (w) => ({ attacker: entityRef(w.attacker)?.kind === 'unit' ? unitRef(w.attacker) : null, reason: str(w.reason) }),

  // Damage, healing, stats
  damage: (w) => {
    const event: GameEventMap['damage'] = {
      target: targetRef(w.target),
      amount: num(w.amount),
      health: reqNum(w.health, 'health'),
      lethal: w.lethal === true,
      source: source(w.source),
    };
    if (w.counterAttack === true) event.counterAttack = true;
    if (w.cursed === true) event.cursed = true;
    if (w.ignoresDivineShield === true) event.ignoresDivineShield = true;
    if (typeof w.bonus === 'number') event.bonus = w.bonus;
    if (typeof w.cause === 'string') event.cause = w.cause;
    return event;
  },
  heal: (w) => ({ target: targetRef(w.target), amount: num(w.amount), health: reqNum(w.health, 'health'), source: source(w.source) }),
  heroHealthSwapped: (w) => ({
    heroes: list(w.heroes).map((h) => {
      const item = isObj(h) ? h : {};
      return { side: heroRef(item.hero).side, health: reqNum(item.health, 'health'), previousHealth: num(item.previousHealth) };
    }),
    source: source(w.source),
  }),
  statsChanged: (w) => ({
    unit: unitRef(w.unit),
    attack: reqNum(w.attack, 'attack'),
    health: reqNum(w.health, 'health'),
    maxHealth: reqNum(w.maxHealth, 'maxHealth'),
    attackDelta: num(w.attackDelta),
    healthDelta: num(w.healthDelta),
    reason: str(w.reason, 'buff'),
    source: source(w.source),
  }),
  keywordGained: (w) => ({ unit: unitRef(w.unit), keyword: keyword(w.keyword), refreshed: w.refreshed === true, source: source(w.source) }),
  keywordLost: (w) => ({ unit: unitRef(w.unit), keyword: keyword(w.keyword), source: source(w.source) }),
  divineShieldBroken: (w) => ({ unit: unitRef(w.unit), source: source(w.source) }),

  // Units leaving or changing
  unitDied: (w) => ({ unit: unitRef(w.unit), card: cardFace(w.card), cause: str(w.cause, 'damage') }),
  unitRemoved: (w) => ({ unit: unitRef(w.unit), card: cardFace(w.card), reason: str(w.reason) }),
  controlChanged: (w) => ({
    unit: unitRef(w.unit),
    from: side(w.from),
    to: side(w.to),
    position: reqNum(w.position, 'position'),
    temporary: w.temporary === true,
    reason: str(w.reason),
    source: source(w.source),
  }),
  unitTransformed: (w) => ({ unit: unitRef(w.unit), into: unitCard(w.into), position: reqNum(w.position, 'position'), source: source(w.source) }),
  unitReturnedToHand: (w) => ({
    unit: unitRef(w.unit),
    side: side(w.player),
    card: handCard(w.card),
    handIndex: reqNum(w.handIndex, 'handIndex'),
    source: source(w.source),
  }),
};

/** True for the 40 event types of §8. */
export function isWireEventType(type: unknown): type is WireEventType {
  return typeof type === 'string' && Object.prototype.hasOwnProperty.call(MAPPERS, type);
}

/**
 * Maps one wire event. Never throws: anything it cannot read (unknown type, missing field,
 * bad side…) becomes an `unknown` event with the raw payload, which the reducer ignores.
 */
export function eventToDomain(wire: unknown): GameEvent {
  const raw = isObj(wire) ? wire : {};
  const seq = num(raw.seq);
  const type = raw.type;
  if (isWireEventType(type)) {
    try {
      const mapper = MAPPERS[type] as (w: unknown) => object;
      return { type, seq, ...mapper(raw) } as GameEvent;
    } catch (err) {
      if (!(err instanceof WireError)) throw err;
    }
  }
  return { type: 'unknown', seq, wireType: String(type), raw: wire };
}

// ── snapshot (§4) ───────────────────────────────────────────────────────────

function heroState(h: WireHero): HeroState {
  return {
    heroId: num(h.id),
    image: str(h.image),
    health: num(h.health),
    maxHealth: num(h.maxHealth, 30),
    ability: {
      name: str(h.abilityName),
      description: str(h.abilityDescription),
      cost: num(h.abilityCost),
      usedThisTurn: h.hasUsedAbility === true,
    },
  };
}

function secretState(s: WireSecret, own: boolean): SecretState {
  const instanceId = typeof s.instanceId === 'string' ? s.instanceId : null;
  const visible = own || s.isRevealed === true;
  return { instanceId, card: visible ? { ...cardFace({ ...s, type: 'secret' }), type: 'secret' } : null };
}

function playerState(p: WireGameState['player'] | WireGameState['opponent'], which: Side): PlayerState {
  const own = which === 'self';
  const deck = own ? (p as WireGameState['player']).deck : (p as WireGameState['opponent']).deckSize;
  return {
    side: which,
    username: str(p.username, own ? 'You' : 'Opponent'),
    hero: heroState(isObj(p.hero) ? p.hero : ({} as WireHero)),
    mana: num(p.mana),
    maxMana: num(p.maxMana),
    pendingOverload: num(p.overloadedMana),
    pendingBonusMana: num(p.nextTurnExtraMana),
    deckSize: num(deck),
    hand: list(p.hand).map(handCard),
    board: list(p.field)
      .filter(isObj)
      .map((u) => unitState(u as unknown as WireUnit)),
    secrets: list(p.secrets)
      .filter(isObj)
      .map((s) => secretState(s as unknown as WireSecret, own)),
    fatigue: 0,
    cardBack: typeof p.cardBack === 'string' && p.cardBack ? p.cardBack : 'classic',
  };
}

function targeting(raw: WireTargeting | undefined): Targeting | undefined {
  if (!isObj(raw)) return undefined;
  const mode = raw.mode;
  if (mode !== 'none' && mode !== 'random' && mode !== 'chosen') return undefined;
  const validTargets = list(raw.validTargets)
    .map(entityRef)
    .filter((r): r is TargetRef => r !== null && r.kind !== 'card');
  return { mode, required: raw.required === true, validTargets };
}

/** §9 reserved fields → `hints`; absent (undefined) until the server's targeting task lands. */
function hintsFromWire(player: WireGameState['player']): ViewerHints | undefined {
  const byCard: Record<string, Targeting> = {};
  for (const card of list(player.hand)) {
    if (!isObj(card) || typeof card.instanceId !== 'string') continue;
    const t = targeting(card.targeting as WireTargeting | undefined);
    if (t) byCard[card.instanceId] = t;
  }
  const hero = isObj(player.hero) ? targeting(player.hero.abilityTargeting) : undefined;
  const hasCards = Object.keys(byCard).length > 0;
  if (!hasCards && !hero) return undefined;
  const hints: ViewerHints = {};
  if (hasCards) hints.targeting = byCard;
  if (hero) hints.heroPowerTargeting = hero;
  return hints;
}

export interface SnapshotContext {
  /** The game ended in a draw (the `gameOver` event said so; the view still names seat 0, B20). */
  draw?: boolean;
  /** Known from how the game was started (the view does not say). */
  isAIGame?: boolean;
  /** Last fatigue damage per side, carried over from events (the view does not include it). */
  fatigue?: Partial<Record<Side, number>>;
}

function seat(v: unknown): 0 | 1 | null {
  return v === 0 || v === 1 ? v : null;
}

/** Shape check of a `gameState` before mapping; false = not a game state, drop it. */
export function isGameState(raw: unknown): raw is WireGameState {
  return (
    isObj(raw) &&
    seat(raw.playerIndex) !== null &&
    isObj(raw.player) &&
    isObj(raw.opponent) &&
    isObj(raw.player.hero) &&
    isObj(raw.opponent.hero) &&
    (typeof raw.gameId === 'string' || typeof raw.gameId === 'number')
  );
}

/** The authoritative snapshot in a `gameState` message (§4; it already includes its events). */
export function snapshotFromWire(state: WireGameState, context: SnapshotContext = {}): GameSnapshot {
  const viewer = seat(state.playerIndex) ?? 0;
  const hints = hintsFromWire(state.player);
  const self = playerState(state.player, 'self');
  const opponent = playerState(state.opponent, 'opponent');
  if (context.fatigue?.self) self.fatigue = context.fatigue.self;
  if (context.fatigue?.opponent) opponent.fatigue = context.fatigue.opponent;
  let result: GameResult | null = null;
  if (state.gameOver === true) {
    const winnerSeat = seat(state.winner);
    result = {
      winner: context.draw ? 'draw' : winnerSeat === null ? 'draw' : winnerSeat === viewer ? 'self' : 'opponent',
      reason: gameOverReason(state.gameOverReason),
      surrenderedBy: optSide(state.surrenderedBy),
    };
  }
  const snapshot: GameSnapshot = {
    gameId: String(state.gameId),
    seq: num(state.eventSeq),
    turn: num(state.turnNumber, 1),
    activeSide: seat(state.currentPlayer) === viewer ? 'self' : 'opponent',
    players: { self, opponent },
    result,
  };
  if (hints) snapshot.hints = hints;
  if (context.isAIGame !== undefined) snapshot.isAIGame = context.isAIGame;
  return snapshot;
}

/** The plain-text notification of a `gameState` meant for this receiver, or null. */
export function notificationOf(state: WireGameState): string | null {
  const n: unknown = state.notification;
  if (typeof n === 'string') return n.trim() || null;
  if (isObj(n) && n.forPlayer === state.playerIndex && typeof n.message === 'string') return n.message.trim() || null;
  return null;
}

// ── gameState → match messages (§10) ────────────────────────────────────────

export interface ReadOptions {
  /** Last event seq the client holds; null = it has no snapshot of this game yet. */
  lastSeq: number | null;
  /** The state came from `reconnectedToGame` (or answers an `attemptReconnect`). */
  reconnect?: boolean;
  context?: SnapshotContext;
}

export interface ReadResult {
  /** What the match layer gets (may be empty: a late or duplicate message). */
  messages: MatchMessage[];
  /** New `lastSeq` after this message. */
  lastSeq: number | null;
  /** Domain events that were new in this message (also inside `messages`). */
  newEvents: GameEvent[];
  /** The message carried nothing new: same seq, no events (a refused move or a resync answer). */
  unchanged: boolean;
  /** Plain-text notification for this receiver, if any (not yet turned into a message). */
  notification: string | null;
  snapshot: GameSnapshot | null;
  /** Context after this message (draw flag, fatigue): pass it to the next read. */
  context: SnapshotContext;
}

/**
 * Turns one `gameState` (or `reconnectedToGame.gameState`) into match messages (§10).
 *  - no snapshot yet → adopt the snapshot; its events only feed the intro (§10.2);
 *  - an older state than the one we hold (late message) → nothing;
 *  - events continue `lastSeq` → one `batch` (animate, then settle on the snapshot);
 *  - nothing new → empty `batch` (refreshes things without events: hand costs, readiness);
 *  - a gap, or a reconnect without usable events → `snapshot` (the board snaps). §10.3 asks for
 *    a `resync` round trip on a gap; the snapshot in hand is already complete and
 *    authoritative, so adopting it directly gives the same result one round trip sooner
 *    (ARCHITECTURE §4.2).
 * Notifications are NOT turned into messages here: the caller decides whether a notification
 * explains a refused move (`rejected`) or is information (`notice`).
 */
export function readGameState(state: WireGameState, opts: ReadOptions): ReadResult {
  const notification = notificationOf(state);
  const all = list(state.events).map(eventToDomain);
  const drawEvent = all.some((e) => e.type === 'gameOver' && e.winner === 'draw');
  const context: SnapshotContext = { ...opts.context, ...(drawEvent ? { draw: true } : {}) };
  const fatigue = { ...context.fatigue };
  for (const e of all) if (e.type === 'fatigue' && (opts.lastSeq === null || e.seq > opts.lastSeq)) fatigue[e.side] = e.amount;
  context.fatigue = fatigue;
  const snapshot = snapshotFromWire(state, context);
  const lastSeq = opts.lastSeq;

  if (lastSeq === null) {
    const reason = opts.reconnect ? 'reconnect' : 'join';
    const message: MatchMessage = { type: 'snapshot', snapshot, reason, ...(all.length && reason === 'join' ? { intro: all } : {}) };
    return { messages: [message], lastSeq: snapshot.seq, newEvents: [], unchanged: false, notification, snapshot, context };
  }
  if (snapshot.seq < lastSeq) {
    return { messages: [], lastSeq, newEvents: [], unchanged: true, notification: null, snapshot: null, context: opts.context ?? {} };
  }
  const events = all.filter((e) => e.seq > lastSeq);
  if (events.length > 0 && events[0].seq === lastSeq + 1 && isContiguous(events) && events[events.length - 1].seq === snapshot.seq) {
    return { messages: [{ type: 'batch', events, snapshot }], lastSeq: snapshot.seq, newEvents: events, unchanged: false, notification, snapshot, context };
  }
  if (events.length === 0 && snapshot.seq === lastSeq) {
    return { messages: [{ type: 'batch', events: [], snapshot }], lastSeq, newEvents: [], unchanged: true, notification, snapshot, context };
  }
  return {
    messages: [{ type: 'snapshot', snapshot, reason: opts.reconnect ? 'reconnect' : 'resync' }],
    lastSeq: snapshot.seq,
    newEvents: [],
    unchanged: false,
    notification,
    snapshot,
    context,
  };
}

function isContiguous(events: readonly GameEvent[]): boolean {
  for (let i = 1; i < events.length; i++) if (events[i].seq !== events[i - 1].seq + 1) return false;
  return true;
}

/**
 * Convenience form of `readGameState` (tests, replays): the match messages, with the
 * notification as a `notice`. `lastSeq` null (or 0 for a client that holds nothing) = no
 * snapshot yet.
 */
export function messagesFromGameState(state: WireGameState, lastSeq: number | null, reconnect = false, context?: SnapshotContext): MatchMessage[] {
  const read = readGameState(state, { lastSeq: lastSeq === 0 ? null : lastSeq, reconnect, context });
  return read.notification ? [...read.messages, { type: 'notice', message: read.notification }] : read.messages;
}

// ── other server messages ───────────────────────────────────────────────────

export function rewardsFromWire(raw: WireRewards): MatchRewards {
  const r: Obj = isObj(raw) ? raw : {};
  return {
    gold: num(r.gold),
    completedChallenges: list(r.completedChallenges)
      .filter(isObj)
      .map((c) => ({ name: str(c.challengeName), rewardGold: num(c.reward) })),
    challengeProgress: list(r.challengeProgress)
      .filter(isObj)
      .map((c) => ({ name: str(c.challengeName), progress: num(c.currentProgress), target: num(c.targetProgress) })),
  };
}

export interface ServerError {
  message: string;
  code: RejectionCode | null;
  /** `details` of `{ message, details }` errors (e.g. "Player already in game"). */
  details: string | null;
}

/** Server `error` payloads: a string, or `{ message, details }`. Plain text, English. */
export function serverError(raw: unknown): ServerError {
  if (typeof raw === 'string') {
    const text = readServerText(raw);
    return { message: text.message || 'Action rejected', code: text.code, details: null };
  }
  if (isObj(raw)) {
    const details = typeof raw.details === 'string' ? raw.details : null;
    const text = readServerText(str(raw.message, 'Action rejected'));
    return { message: text.message || 'Action rejected', code: text.code, details };
  }
  return { message: 'Action rejected', code: null, details: null };
}

/** Exposed for exhaustive tests: the wire event types the adapter maps. */
export const MAPPED_EVENT_TYPES = Object.keys(MAPPERS) as Array<keyof WireEventMap>;
