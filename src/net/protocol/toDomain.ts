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
import type { GameEvent, GameEventMap, GameEventType, TargetMode } from '../../domain/events';
import type {
  GameResult,
  GameSnapshot,
  HeroState,
  PlayerState,
  SecretState,
  TargetClass,
  Targeting,
  UnitFlags,
  UnitState,
  ViewerHints,
} from '../../domain/snapshot';
import { log } from '../../core/log';
import { RARITIES, type CardType, type GameOverReason, type Keyword, type Rarity, type Side } from '../../domain/types';
import type { CombatLogLine, MatchMessage, MatchRewards } from '../GameConnection';
import type { RejectionReason } from '../rejections';
import { classifyServerText } from './serverText';
import type {
  WireEventMap,
  WireEventOf,
  WireEventType,
  WireGameState,
  WireHero,
  WireRewards,
  WireSecret,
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
    ...curseAndBlind(c),
  };
}

/**
 * `isCursed` / `isBlind` of a unit card view → `UnitCard.cursed` / `.blind` (set only when true,
 * like the snapshot's `flags`).
 */
function curseAndBlind(c: Obj): { cursed?: true; blind?: true } {
  const extra: { cursed?: true; blind?: true } = {};
  if (c.isCursed === true) extra.cursed = true;
  if (c.isBlind === true) extra.blind = true;
  return extra;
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
  // Agreed field (B5); b2c036a does not send it yet, and Ancient Guardian is the only such unit.
  if (raw.cannotAttack === true || (raw.cannotAttack === undefined && raw.name === 'Ancient Guardian')) flags.cannotAttack = true;
  const state: UnitState = {
    instanceId: card.instanceId as string,
    card,
    attack: card.attack,
    health: card.health,
    maxHealth: card.maxHealth,
    taunt: card.taunt,
    divineShield: card.divineShield,
    frozen: card.frozen,
    // A unit cannot attack the turn it enters the board (the engine sets `canAttack = false` on
    // play/summon and back to true at its owner's turn start). Agreed field `summonedThisTurn`
    // (B5); until the server sends it: not allowed to attack, has not attacked, not frozen and
    // not a never-attacking unit.
    sleeping:
      typeof raw.sleeping === 'boolean'
        ? raw.sleeping
        : typeof raw.summonedThisTurn === 'boolean'
          ? raw.summonedThisTurn
          : raw.canAttack === false && !hasAttacked && raw.frozen !== true && flags.cannotAttack !== true,
    attacksMade: Math.max(num(raw.attacksThisTurn), hasAttacked ? 1 : 0),
    flags,
  };
  if (typeof raw.baseAttack === 'number') state.baseAttack = raw.baseAttack;
  if (typeof raw.attackReady === 'boolean') state.attackReady = raw.attackReady;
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

/** The domain reason of a draw (A4). */
export const DRAW_REASON: GameOverReason = 'draw';

export function gameOverReason(v: unknown): GameOverReason {
  if (v === 'heroDefeated' || v === 'surrender' || v === 'disconnect' || v === 'draw') return v;
  if (v === 'opponent_disconnected') return 'disconnect';
  return 'unknown';
}

/**
 * The target of a cause event (A8) and how it was picked (`targetMode`: the player chose it, or
 * chance did — TARGETING-PROPOSAL §6.3/§7.2). Both stay absent for untargeted effects.
 */
function withTarget<E extends object>(event: E, raw: unknown, mode?: unknown): E {
  const targeted = event as E & { target?: TargetRef | null; targetMode?: TargetMode };
  if (mode === 'chosen' || mode === 'random') targeted.targetMode = mode;
  if (raw === undefined) return event;
  const ref = raw === null ? null : entityRef(raw);
  if (ref && ref.kind === 'card') return event;
  if (raw !== null && !ref) {
    log.warnOnce('net', 'event-target', 'unreadable event target', raw);
    return event;
  }
  targeted.target = ref as TargetRef | null;
  return event;
}

// ── events (§8) ─────────────────────────────────────────────────────────────

const MAPPERS: EventMappers = {
  // Game flow
  gameStarted: (w) => ({ firstSide: side(w.firstPlayer) }),
  turnEnded: (w) => ({ side: side(w.player) }),
  turnStarted: (w) => ({ side: side(w.player), turn: reqNum(w.turnNumber, 'turnNumber') }),
  gameOver: (w) => {
    const draw = w.isDraw === true || w.draw === true || w.reason === 'draw' || w.winner === null;
    return {
      winner: draw ? 'draw' : side(w.winner),
      reason: draw ? DRAW_REASON : gameOverReason(w.reason),
      surrenderedBy: optSide(w.surrenderedBy),
    };
  },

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
  cardPlayed: (w) =>
    withTarget(
      {
        side: side(w.player),
        card: handCard(w.card),
        handIndex: reqNum(w.handIndex, 'handIndex'),
        cost: num(w.cost),
        extraCost: num(w.extraCost),
      },
      w.target,
      w.targetMode,
    ),
  unitSummoned: (w) => ({
    side: side(w.player),
    unit: unitCard(w.unit),
    position: reqNum(w.position, 'position'),
    reason: str(w.reason, 'summoned'),
    source: source(w.source),
  }),
  spellCast: (w) => withTarget({ side: side(w.player), card: cardFace(w.card), targets: refList(w.targets) }, w.target, w.targetMode),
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
  heroAbilityUsed: (w) =>
    withTarget(
      {
        side: side(w.player),
        heroId: num(w.heroId),
        abilityName: typeof w.abilityName === 'string' ? w.abilityName : null,
        cost: num(w.cost),
        targets: refList(w.targets),
      },
      w.target,
      w.targetMode,
    ),
  triggered: (w) =>
    withTarget({ source: unitRef(w.source), name: str(w.name), trigger: str(w.trigger), targets: refList(w.targets) }, w.target, w.targetMode),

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
    // Agreed view field (B5); without it the caller fills it from `fatigue` events.
    fatigue: num(p.fatigueDamage),
    cardBack: cardBackOf(p.cardBack),
  };
}

/** Card back used when the server does not name one: the server's default (PROTOCOL §4). */
export const DEFAULT_CARD_BACK = 'sanctum-seal';

/** The equipped card back: a slug string (agreed); a number or `{ slug | key | id }` is tolerated. */
export function cardBackOf(raw: unknown): string {
  if (typeof raw === 'string' && raw) return raw;
  if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
  if (isObj(raw)) {
    for (const key of ['slug', 'key', 'id'] as const) {
      const v = raw[key];
      if ((typeof v === 'string' && v) || (typeof v === 'number' && Number.isFinite(v))) return String(v);
    }
  }
  return DEFAULT_CARD_BACK;
}

/** `{ mode, required, validTargets }` (agreed shape, A8). Other shapes are logged, not guessed. */
function targeting(raw: unknown): Targeting | undefined {
  if (raw === undefined || raw === null) return undefined;
  const mode = isObj(raw) ? raw.mode : undefined;
  if (!isObj(raw) || (mode !== 'none' && mode !== 'random' && mode !== 'chosen')) {
    log.warnOnce('net', 'targeting-shape', 'unknown targeting shape, card played untargeted', raw);
    return undefined;
  }
  const validTargets = list(raw.validTargets)
    .map(entityRef)
    .filter((r): r is TargetRef => r !== null && r.kind !== 'card');
  const targeting: Targeting = { mode, required: raw.required === true, validTargets };
  if ('targetClass' in raw) targeting.targetClass = (mode === 'chosen' && typeof raw.targetClass === 'string' && TARGET_CLASSES[raw.targetClass]) || null;
  return targeting;
}

/** §9 `targetClass` → domain. */
const TARGET_CLASSES: Partial<Record<string, TargetClass>> = {
  ENEMY_MINION: 'enemyMinion',
  ENEMY_CHARACTER: 'enemyCharacter',
  FRIENDLY_MINION: 'friendlyMinion',
  FRIENDLY_CHARACTER: 'friendlyCharacter',
};

function chosenTargets(t: Targeting | undefined): { targets?: TargetRef[]; requiresTarget?: boolean } {
  return t && t.mode === 'chosen' ? { targets: t.validTargets, requiresTarget: t.required } : {};
}

/**
 * §9 view fields → `hints`: `hand[i].targeting` / `hero.abilityTargeting` and `hand[i].playable`
 * / `hero.abilityUsable` (agreed contract, A8). Each hint exists only when the server sends its
 * field; until then the client pre-checks the simple rules itself (`domain/rules`).
 */
function hintsFromWire(player: WireGameState['player']): ViewerHints | undefined {
  const byCard: Record<string, Targeting> = {};
  let playable: NonNullable<ViewerHints['playable']> | null = null;
  for (const card of list(player.hand)) {
    if (!isObj(card) || typeof card.instanceId !== 'string') continue;
    const t = targeting(card.targeting);
    if (t) byCard[card.instanceId] = t;
    if (typeof card.playable === 'boolean') {
      playable ??= {};
      if (card.playable) playable[card.instanceId] = chosenTargets(t);
    }
  }
  const heroView = isObj(player.hero) ? player.hero : null;
  const hero = heroView ? targeting(heroView.abilityTargeting) : undefined;
  const usable = heroView && typeof heroView.abilityUsable === 'boolean' ? heroView.abilityUsable : null;
  const hasCards = Object.keys(byCard).length > 0;
  if (!hasCards && !hero && !playable && usable === null) return undefined;
  const hints: ViewerHints = {};
  if (hasCards) hints.targeting = byCard;
  if (hero) hints.heroPowerTargeting = hero;
  if (playable) hints.playable = playable;
  if (usable !== null) hints.heroPower = { usable, ...chosenTargets(hero) };
  return hints;
}

export interface SnapshotContext {
  /** The game ended in a draw (the `gameOver` event said so; b2c036a's view names seat 0, B20). */
  draw?: boolean;
  /** Known from how the game was started (b2c036a's view does not say). */
  isAIGame?: boolean;
  /** Last fatigue damage per side, carried over from events (b2c036a's view does not include it). */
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
  if (typeof state.player.fatigueDamage !== 'number' && context.fatigue?.self) self.fatigue = context.fatigue.self;
  if (typeof state.opponent.fatigueDamage !== 'number' && context.fatigue?.opponent) opponent.fatigue = context.fatigue.opponent;
  let result: GameResult | null = null;
  if (state.gameOver === true) {
    const winnerSeat = seat(state.winner);
    const draw = state.isDraw === true || state.draw === true || context.draw === true || state.gameOverReason === 'draw' || winnerSeat === null;
    result = {
      winner: draw ? 'draw' : winnerSeat === viewer ? 'self' : 'opponent',
      reason: draw ? DRAW_REASON : gameOverReason(state.gameOverReason),
      surrenderedBy: optSide(state.surrenderedBy),
    };
  }
  const activeSide: Side = seat(state.currentPlayer) === viewer ? 'self' : 'opponent';
  applyAttackReady(activeSide === 'self' ? self : opponent, activeSide === 'self' ? state.player.field : state.opponent.field);
  const snapshot: GameSnapshot = {
    gameId: String(state.gameId),
    seq: num(state.eventSeq),
    turn: num(state.turnNumber, 1),
    activeSide,
    players: { self, opponent },
    result,
  };
  if (hints) snapshot.hints = hints;
  const isAIGame = typeof state.isAIGame === 'boolean' ? state.isAIGame : state.aiDifficulty ? true : context.isAIGame;
  if (isAIGame !== undefined) snapshot.isAIGame = isAIGame;
  if (typeof state.aiDifficulty === 'string' && state.aiDifficulty) snapshot.aiDifficulty = state.aiDifficulty;
  return snapshot;
}

/**
 * `attackReady` (agreed: its owner's turn and the engine would accept an attack now) settles
 * `sleeping` for the active side's units without an explicit `sleeping` field: ready → awake;
 * not ready although nothing else stops it → asleep. The domain rules then agree with the engine.
 */
function applyAttackReady(player: PlayerState, field: unknown): void {
  const raws = list(field).filter(isObj);
  player.board.forEach((unit, i) => {
    const raw = raws[i];
    if (!isObj(raw) || typeof raw.attackReady !== 'boolean' || typeof raw.sleeping === 'boolean') return;
    if (raw.attackReady) {
      unit.sleeping = false;
      return;
    }
    const allowed = unit.flags.attackTwice ? 2 : 1;
    if (!unit.frozen && !unit.flags.cannotAttack && unit.attack > 0 && unit.attacksMade < allowed) unit.sleeping = true;
  });
}

/**
 * The notification of a `gameState` for this receiver. Agreed shape `{ id, code?, text }` (A3,
 * sent once); b2c036a sends a plain string that is never cleared (`id` null: dedupe by text).
 */
export interface ServerNotice {
  id: string | null;
  code: string | null;
  text: string;
}

export function notificationOf(state: WireGameState): ServerNotice | null {
  const n: unknown = state.notification;
  if (typeof n === 'string') {
    const text = n.trim();
    return text ? { id: null, code: null, text } : null;
  }
  if (!isObj(n)) return null;
  if (typeof n.text === 'string') {
    const text = n.text.trim();
    const id = typeof n.id === 'string' || typeof n.id === 'number' ? String(n.id) : null;
    return text ? { id, code: typeof n.code === 'string' && n.code ? n.code : null, text } : null;
  }
  if (n.forPlayer === state.playerIndex && typeof n.message === 'string') {
    const text = n.message.trim();
    return text ? { id: null, code: null, text } : null;
  }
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

/**
 * What one `gameState` is relative to what the client holds:
 *  - `adopt`: the first state of this game (no base) → `snapshot` (join, or reconnect);
 *  - `batch`: events that continue `lastSeq` exactly → one `batch`;
 *  - `unchanged`: nothing new (a refused move, a resync answer) → empty `batch`;
 *  - `late`: older than what we hold → nothing;
 *  - `gap`: newer, but the events do not continue `lastSeq` → `messages` holds the fallback
 *    `snapshot`; the caller first asks for the missing events (`resync { lastEventSeq }`, §6.2).
 */
export type ReadKind = 'adopt' | 'batch' | 'unchanged' | 'late' | 'gap';

export interface ReadResult {
  kind: ReadKind;
  /** What the match layer gets (for `gap`: the fallback; may be empty: late message). */
  messages: MatchMessage[];
  /** `lastSeq` after delivering `messages`. */
  lastSeq: number | null;
  /** Domain events that were new in this message (also inside `messages`). */
  newEvents: GameEvent[];
  /** Same seq and no events: nothing happened (the answer to a refused move or a resync). */
  unchanged: boolean;
  notification: ServerNotice | null;
  /** The snapshot of this message (null for `late`). */
  snapshot: GameSnapshot | null;
  /** Context after this message (draw flag, fatigue): pass it to the next read. */
  context: SnapshotContext;
  /** New events the adapter could not read (mapped to `unknown`); the snapshot repairs them. */
  unreadable: GameEvent[];
}

/**
 * Turns one `gameState` (or `reconnectedToGame.gameState`) into match messages (§10). The
 * intro (events that came with the first snapshot) is kept only for a fresh game (it contains
 * `gameStarted`); a reconnect or a page reload just snaps to the snapshot (review A1).
 * Notifications are NOT turned into messages here: the caller decides whether a notification
 * explains a refused move (`rejected`) or is information (`notice`), and dedupes it.
 */
export function readGameState(state: WireGameState, opts: ReadOptions): ReadResult {
  const notification = notificationOf(state);
  const all = list(state.events).map(eventToDomain);
  const lastSeq = opts.lastSeq;
  const fresh = lastSeq === null ? all : all.filter((e) => e.seq > lastSeq);
  const drawEvent = fresh.some((e) => e.type === 'gameOver' && e.winner === 'draw');
  const context: SnapshotContext = { ...opts.context, ...(drawEvent ? { draw: true } : {}) };
  const fatigue = { ...context.fatigue };
  for (const e of fresh) if (e.type === 'fatigue') fatigue[e.side] = e.amount;
  context.fatigue = fatigue;
  const snapshot = snapshotFromWire(state, context);
  const unreadable = fresh.filter((e) => e.type === 'unknown');
  const base = { notification, context, unreadable };

  if (lastSeq === null) {
    // A join is a game seen from its start (review item 7): the opening events, no turn ended
    // yet. Anything else without a base (reload, resume, another tab) is a mid-game snapshot.
    const fresh = !opts.reconnect && all.some((e) => e.type === 'gameStarted') && !all.some((e) => e.type === 'turnEnded') && all.length <= MAX_INTRO_EVENTS;
    const message: MatchMessage = fresh ? { type: 'snapshot', snapshot, reason: 'join', intro: all } : { type: 'snapshot', snapshot, reason: 'reconnect' };
    return { ...base, kind: 'adopt', messages: [message], lastSeq: snapshot.seq, newEvents: [], unchanged: false, snapshot };
  }
  if (snapshot.seq < lastSeq) {
    return { ...base, kind: 'late', messages: [], lastSeq, newEvents: [], unchanged: true, notification: null, snapshot: null, context: opts.context ?? {}, unreadable: [] };
  }
  if (fresh.length > 0 && fresh[0].seq === lastSeq + 1 && isContiguous(fresh) && fresh[fresh.length - 1].seq === snapshot.seq) {
    const combatLog = combatLogOf(state);
    const batch: MatchMessage = { type: 'batch', events: fresh, snapshot, ...(combatLog ? { combatLog } : {}) };
    return { ...base, kind: 'batch', messages: [batch], lastSeq: snapshot.seq, newEvents: fresh, unchanged: false, snapshot };
  }
  if (fresh.length === 0 && snapshot.seq === lastSeq) {
    return { ...base, kind: 'unchanged', messages: [{ type: 'batch', events: [], snapshot }], lastSeq, newEvents: [], unchanged: true, snapshot };
  }
  return {
    ...base,
    kind: 'gap',
    messages: [{ type: 'snapshot', snapshot, reason: opts.reconnect ? 'reconnect' : 'resync' }],
    lastSeq: snapshot.seq,
    newEvents: [],
    unchanged: false,
    snapshot,
  };
}

/** A first state with more events than this is not a game start (no intro). */
const MAX_INTRO_EVENTS = 60;

/** v2 combat-log lines as data (`{ message, segments }`); null for legacy HTML strings or none. */
function combatLogOf(state: WireGameState): CombatLogLine[] | null {
  const lines: CombatLogLine[] = [];
  for (const raw of list(state.combatLogMessages)) {
    if (!isObj(raw) || !Array.isArray(raw.segments)) continue;
    const segments = raw.segments
      .filter(isObj)
      .filter((g) => typeof g.text === 'string')
      .map((g) => ({ text: g.text as string, style: typeof g.style === 'string' && /^[a-z]+(-[a-z]+)*$/.test(g.style) ? g.style.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase()) : null }));
    const text = typeof raw.message === 'string' ? raw.message : segments.map((g) => g.text).join('');
    lines.push({ text, segments });
  }
  return lines.length > 0 ? lines : null;
}

function isContiguous(events: readonly GameEvent[]): boolean {
  for (let i = 1; i < events.length; i++) if (events[i].seq !== events[i - 1].seq + 1) return false;
  return true;
}

/**
 * Convenience form of `readGameState` (tests, replays): the match messages, with a new
 * notification as a `notice`. `lastSeq` null — or 0, a client that holds no game — means
 * "no base": always a `snapshot` (review A1).
 */
export function messagesFromGameState(state: WireGameState, lastSeq: number | null, reconnect = false, context?: SnapshotContext): MatchMessage[] {
  const read = readGameState(state, { lastSeq: lastSeq === 0 ? null : lastSeq, reconnect, context });
  return read.notification ? [...read.messages, { type: 'notice', message: classifyServerText(read.notification.code, read.notification.text).message }] : read.messages;
}

// ── other server messages ───────────────────────────────────────────────────

const BLOCKED_REASONS: Partial<Record<string, NonNullable<MatchRewards['blockedReason']>>> = {
  left_early: 'leftEarly',
  opponent_left_early: 'opponentLeftEarly',
  same_opponent_cap: 'sameOpponentCap',
  ai_daily_cap: 'aiDailyCap',
};

export function rewardsFromWire(raw: WireRewards): MatchRewards {
  const r: Obj = isObj(raw) ? raw : {};
  const rewards: MatchRewards = {
    gold: num(r.gold),
    completedChallenges: list(r.completedChallenges)
      .filter(isObj)
      .map((c) => ({ name: str(c.challengeName), rewardGold: num(c.reward) })),
    challengeProgress: list(r.challengeProgress)
      .filter(isObj)
      .map((c) => ({ name: str(c.challengeName), progress: num(c.currentProgress), target: num(c.targetProgress) })),
  };
  if (r.result === 'win' || r.result === 'loss' || r.result === 'draw') rewards.result = r.result;
  if (typeof r.goldBalance === 'number' && Number.isFinite(r.goldBalance)) rewards.goldBalance = r.goldBalance;
  if (typeof r.message === 'string' && r.message.trim()) rewards.message = r.message.trim();
  if (typeof r.countsForRewards === 'boolean') rewards.countsForRewards = r.countsForRewards;
  if (typeof r.countsForStats === 'boolean') rewards.countsForStats = r.countsForStats;
  if ('rewardBlockedReason' in r) rewards.blockedReason = (typeof r.rewardBlockedReason === 'string' && BLOCKED_REASONS[r.rewardBlockedReason]) || null;
  if (typeof r.rankBefore === 'number' && typeof r.rankAfter === 'number') {
    rewards.rank = { before: r.rankBefore, after: r.rankAfter, delta: typeof r.rankDelta === 'number' ? r.rankDelta : r.rankAfter - r.rankBefore };
  }
  if (r.delayed === true) rewards.delayed = true;
  if (typeof r.recorded === 'boolean') rewards.recorded = r.recorded;
  const backs = list(r.unlockedCardBacks)
    .filter(isObj)
    .filter((b) => typeof b.slug === 'string' && b.slug)
    .map((b) => ({ id: num(b.id), slug: str(b.slug), name: str(b.name, str(b.slug)), rarity: str(b.rarity, 'common') }));
  if (backs.length) rewards.unlockedCardBacks = backs;
  return rewards;
}

export interface ServerError {
  message: string;
  code: RejectionReason | null;
  /** `details` of `{ message, details }` errors (e.g. "Player already in game"). */
  details: string | null;
  /** The `requestId` this error answers (agreed contract, A2), when echoed. */
  replyTo: number | null;
}

/**
 * Server `error` payloads: a string (b2c036a, some Czech), `{ message, details }`, or the agreed
 * `{ message, code?, replyTo? }`. Plain text, English.
 */
export function serverError(raw: unknown): ServerError {
  if (typeof raw === 'string') {
    const text = classifyServerText(null, raw);
    return { message: text.message || 'Action rejected', code: text.code, details: null, replyTo: null };
  }
  if (isObj(raw)) {
    const details = typeof raw.details === 'string' ? raw.details : null;
    const text = classifyServerText(typeof raw.code === 'string' ? raw.code : null, str(raw.message, 'Action rejected'));
    return { message: text.message || 'Action rejected', code: text.code, details, replyTo: requestIdOf(raw.replyTo) };
  }
  return { message: 'Action rejected', code: null, details: null, replyTo: null };
}

/** A request id as sent (positive safe integer), else null. */
export function requestIdOf(v: unknown): number | null {
  return typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null;
}

/** Exposed for exhaustive tests: the wire event types the adapter maps. */
export const MAPPED_EVENT_TYPES = Object.keys(MAPPERS) as Array<keyof WireEventMap>;
