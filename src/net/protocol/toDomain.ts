/**
 * Wire → domain mapping (server messages to `src/domain` types), per mysteria-server
 * `docs/PROTOCOL.md` (§ numbers below). Unknown or malformed events become `unknown` events
 * and never throw: the authoritative snapshot repairs the board (§5.5).
 */
import type { CardFace, HandCard, UnitCard } from '../../domain/cards';
import type { EntityRef, HeroRef, TargetRef, UnitRef } from '../../domain/entities';
import type { GameEvent, GameEventMap, GameEventType } from '../../domain/events';
import type { GameSnapshot, HeroState, PlayerState, SecretState, Targeting, UnitState, ViewerHints } from '../../domain/snapshot';
import { RARITIES, type CardType, type GameOverReason, type Keyword, type Rarity, type Side } from '../../domain/types';
import type { MatchMessage, MatchRewards } from '../GameConnection';
import type {
  WireCard,
  WireEntity,
  WireEvent,
  WireGameState,
  WireHandCard,
  WireHero,
  WirePlayer,
  WireRewards,
  WireSecret,
  WireTargeting,
  WireUnit,
} from './wire';

class WireError extends Error {}

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function side(v: unknown): Side {
  if (v === 'self' || v === 'opponent') return v;
  throw new WireError(`bad side ${String(v)}`);
}

function rarity(v: unknown): Rarity | null {
  const lower = typeof v === 'string' ? v.toLowerCase() : '';
  return (RARITIES as readonly string[]).includes(lower) ? (lower as Rarity) : null;
}

function cardType(v: unknown): CardType {
  return v === 'unit' || v === 'secret' ? v : 'spell';
}

// ── cards ───────────────────────────────────────────────────────────────────

export function cardFace(raw: unknown): CardFace {
  if (!isObj(raw)) throw new WireError('card is not an object');
  const c = raw as Partial<WireHandCard & WireUnit>;
  const face: CardFace = {
    instanceId: typeof c.instanceId === 'string' ? c.instanceId : null,
    name: str(c.name, '?'),
    type: cardType(c.type),
    rarity: rarity(c.rarity),
    manaCost: num(c.manaCost),
    effect: str(c.effect),
    image: str(c.image),
  };
  if (typeof c.id === 'number') face.cardId = c.id;
  if (face.type === 'unit') {
    face.attack = num(c.attack);
    face.health = num(c.health);
    face.maxHealth = num(c.maxHealth, face.health);
  }
  return face;
}

export function handCard(raw: unknown): HandCard {
  if (!isObj(raw)) throw new WireError('card is not an object');
  const c = raw as Partial<WireCard & WireHandCard>;
  if ((c as { hidden?: boolean }).hidden === true || c.isHidden === true) {
    const hidden: HandCard = { instanceId: typeof c.instanceId === 'string' ? c.instanceId : null, hidden: true };
    if (c.type === 'unit' || c.type === 'spell' || c.type === 'secret') hidden.type = c.type;
    return hidden;
  }
  return cardFace(raw);
}

export function unitCard(raw: unknown): UnitCard {
  const face = cardFace(raw);
  const c = raw as Partial<WireUnit>;
  return {
    ...face,
    type: 'unit',
    attack: num(c.attack),
    health: num(c.health),
    maxHealth: num(c.maxHealth, num(c.health)),
    taunt: Boolean(c.hasTaunt),
    divineShield: Boolean(c.hasDivineShield),
    frozen: Boolean(c.frozen),
  };
}

export function unitState(raw: WireUnit): UnitState {
  const card = unitCard(raw);
  if (!card.instanceId) throw new WireError('unit without instanceId');
  const attacksMade = num(raw.attacksThisTurn, raw.hasAttacked ? 1 : 0);
  return {
    instanceId: card.instanceId,
    card,
    attack: card.attack,
    health: card.health,
    maxHealth: card.maxHealth,
    ...(typeof raw.baseAttack === 'number' ? { baseAttack: raw.baseAttack } : {}),
    taunt: card.taunt,
    divineShield: card.divineShield,
    frozen: card.frozen,
    // No summoning sickness in Mysteria: `canAttack` false on an unused, unfrozen unit means a
    // card rule stops it ("cannot attack the turn it is played" or Ancient Guardian).
    sleeping: raw.canAttack === false && !raw.hasAttacked && !raw.frozen,
    attacksMade,
    flags: {
      ...(raw.isBlind ? { blind: true } : {}),
      ...(raw.isCursed ? { cursed: true } : {}),
      ...(raw.canAttackTwice ? { attackTwice: true } : {}),
      ...(typeof raw.turnsUntilReturn === 'number' ? { returnsInTurns: raw.turnsUntilReturn } : {}),
    },
  };
}

// ── entity references ───────────────────────────────────────────────────────

export function entityRef(raw: unknown): EntityRef | null {
  if (!isObj(raw)) return null;
  const r = raw as Partial<WireEntity>;
  const owner = side(r.owner);
  if (r.kind === 'hero') return { kind: 'hero', side: owner };
  if ((r.kind === 'unit' || r.kind === 'card') && typeof r.instanceId === 'string') {
    return { kind: r.kind, side: owner, id: r.instanceId };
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

function refList(raw: unknown): EntityRef[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.map(entityRef).filter((r): r is EntityRef => r !== null);
}

function keyword(v: unknown): Keyword {
  if (v === 'taunt' || v === 'divineShield' || v === 'frozen') return v;
  throw new WireError(`unknown keyword ${String(v)}`);
}

function gameOverReason(v: unknown): GameOverReason {
  if (v === 'heroDefeated' || v === 'surrender' || v === 'disconnect') return v;
  if (v === 'opponent_disconnected') return 'disconnect';
  return 'unknown';
}

// ── events ──────────────────────────────────────────────────────────────────

type Fields<T extends GameEventType> = GameEventMap[T];
type Mappers = { [T in Exclude<GameEventType, 'unknown'>]: (w: Obj) => Fields<T> };

const src = (w: Obj) => entityRef(w.source);

/** One mapper per wire event type; the wire type name equals the domain type name. */
const MAPPERS: Mappers = {
  gameStarted: (w) => ({ firstSide: side(w.firstPlayer) }),
  turnStarted: (w) => ({ side: side(w.player), turn: num(w.turnNumber, 1) }),
  turnEnded: (w) => ({ side: side(w.player) }),
  manaChanged: (w) => ({
    side: side(w.player),
    mana: num(w.mana),
    maxMana: num(w.maxMana),
    delta: num(w.delta),
    pendingOverload: num(w.overloaded),
    reason: str(w.reason),
    source: src(w),
  }),
  overloadScheduled: (w) => ({ side: side(w.player), amount: num(w.amount), total: num(w.total), source: src(w) }),
  bonusManaScheduled: (w) => ({ side: side(w.player), amount: num(w.amount), total: num(w.total), source: src(w) }),
  cardDrawn: (w) => ({
    side: side(w.player),
    card: handCard(w.card),
    handIndex: num(w.handIndex),
    deckSize: num(w.deckSize),
    source: src(w),
  }),
  cardBurned: (w) => ({ side: side(w.player), card: handCard(w.card), deckSize: num(w.deckSize), source: src(w) }),
  fatigue: (w) => ({ side: side(w.player), amount: num(w.amount) }),
  cardAddedToHand: (w) => ({
    side: side(w.player),
    card: handCard(w.card),
    handIndex: num(w.handIndex),
    reason: str(w.reason),
    source: src(w),
  }),
  cardRemovedFromHand: (w) => ({ side: side(w.player), card: handCard(w.card), reason: str(w.reason) }),
  cardDiscarded: (w) => ({ side: side(w.player), card: handCard(w.card), source: src(w) }),
  cardTransformed: (w) => ({ side: side(w.player), from: handCard(w.from), to: handCard(w.to), handIndex: num(w.handIndex) }),
  cardStolen: (w) => {
    const index = num(w.handIndex, -1);
    return {
      from: side(w.from),
      to: side(w.to),
      card: handCard(w.card),
      handIndex: index >= 0 && !w.burned ? index : null,
      burned: Boolean(w.burned),
      source: src(w),
    };
  },
  cardsShuffledIntoDeck: (w) => ({
    side: side(w.player),
    cards: Array.isArray(w.cards) ? w.cards.map(handCard) : [],
    deckSize: num(w.deckSize),
    source: src(w),
  }),
  handRedrawn: (w) => ({
    side: side(w.player),
    returned: Array.isArray(w.returned) ? w.returned.map(handCard) : [],
    kept: Array.isArray(w.kept) ? w.kept.filter((id): id is string => typeof id === 'string') : [],
    drawn: Array.isArray(w.drawn) ? w.drawn.map(handCard) : [],
    deckSize: num(w.deckSize),
  }),
  cardPlayed: (w) => ({
    side: side(w.player),
    card: handCard(w.card),
    handIndex: num(w.handIndex),
    cost: num(w.cost),
    extraCost: num(w.extraCost),
  }),
  spellCast: (w) => ({ side: side(w.player), card: cardFace(w.card), targets: refList(w.targets) }),
  spellCountered: (w) => {
    const card = entityRef(w.card);
    return { side: side(w.player), cardId: card && card.kind !== 'hero' ? card.id : null, by: src(w) };
  },
  secretSet: (w) => ({ side: side(w.player), secret: handCard(w.secret) }),
  secretTriggered: (w) => ({
    side: side(w.player),
    secret: cardFace(w.secret),
    trigger: str(w.trigger),
    triggeredBy: entityRef(w.triggeredBy),
    targets: refList(w.targets),
  }),
  unitSummoned: (w) => ({
    side: side(w.player),
    unit: unitCard(w.unit),
    position: num(w.position),
    reason: str(w.reason, 'summoned'),
    source: src(w),
  }),
  unitTransformed: (w) => ({ unit: unitRef(w.unit), into: unitCard(w.into), position: num(w.position), source: src(w) }),
  unitReturnedToHand: (w) => ({
    unit: unitRef(w.unit),
    side: side(w.player),
    card: handCard(w.card),
    handIndex: num(w.handIndex),
    source: src(w),
  }),
  unitRemoved: (w) => ({ unit: unitRef(w.unit), card: cardFace(w.card), reason: str(w.reason) }),
  unitDied: (w) => ({ unit: unitRef(w.unit), card: cardFace(w.card), cause: str(w.cause, 'damage') }),
  controlChanged: (w) => ({
    unit: unitRef(w.unit),
    from: side(w.from),
    to: side(w.to),
    position: num(w.position),
    temporary: Boolean(w.temporary),
    reason: str(w.reason),
    source: src(w),
  }),
  attackDeclared: (w) => ({ attacker: unitRef(w.attacker), target: w.target ? targetRef(w.target) : null }),
  attackCancelled: (w) => ({ attacker: w.attacker ? unitRef(w.attacker) : null, reason: str(w.reason) }),
  attackMissed: (w) => {
    const target = entityRef(w.target);
    if (!target) throw new WireError('attackMissed without target');
    return { attacker: unitRef(w.attacker), target, counterAttack: Boolean(w.counterAttack), reason: str(w.reason) };
  },
  damage: (w) => ({
    target: targetRef(w.target),
    amount: num(w.amount),
    health: num(w.health),
    lethal: Boolean(w.lethal),
    source: src(w),
    ...(w.counterAttack ? { counterAttack: true } : {}),
    ...(w.cursed ? { cursed: true } : {}),
    ...(w.ignoresDivineShield ? { ignoresDivineShield: true } : {}),
    ...(typeof w.bonus === 'number' ? { bonus: w.bonus } : {}),
    ...(typeof w.cause === 'string' ? { cause: w.cause } : {}),
  }),
  heal: (w) => ({ target: targetRef(w.target), amount: num(w.amount), health: num(w.health), source: src(w) }),
  divineShieldBroken: (w) => ({ unit: unitRef(w.unit), source: src(w) }),
  statsChanged: (w) => ({
    unit: unitRef(w.unit),
    attack: num(w.attack),
    health: num(w.health),
    maxHealth: num(w.maxHealth),
    attackDelta: num(w.attackDelta),
    healthDelta: num(w.healthDelta),
    reason: str(w.reason, 'buff'),
    source: src(w),
  }),
  keywordGained: (w) => ({ unit: unitRef(w.unit), keyword: keyword(w.keyword), refreshed: Boolean(w.refreshed), source: src(w) }),
  keywordLost: (w) => ({ unit: unitRef(w.unit), keyword: keyword(w.keyword), source: src(w) }),
  triggered: (w) => ({ source: unitRef(w.source), name: str(w.name), trigger: str(w.trigger), targets: refList(w.targets) }),
  heroAbilityUsed: (w) => ({
    side: side(w.player),
    heroId: num(w.heroId),
    abilityName: typeof w.abilityName === 'string' ? w.abilityName : null,
    cost: num(w.cost),
    targets: refList(w.targets),
  }),
  heroHealthSwapped: (w) => ({
    heroes: (Array.isArray(w.heroes) ? w.heroes : []).map((h: unknown) => {
      const item = isObj(h) ? h : {};
      return { side: heroRef(item.hero).side, health: num(item.health), previousHealth: num(item.previousHealth) };
    }),
    source: src(w),
  }),
  gameOver: (w) => ({
    winner: w.draw ? 'draw' : side(w.winner),
    reason: gameOverReason(w.reason),
    surrenderedBy: w.surrenderedBy ? side(w.surrenderedBy) : null,
  }),
};

/** Maps one wire event. Never throws: anything it cannot read becomes an `unknown` event. */
export function eventToDomain(wire: WireEvent): GameEvent {
  const seq = num(wire.seq);
  const mapper = (MAPPERS as Record<string, ((w: Obj) => object) | undefined>)[wire.type];
  if (mapper) {
    try {
      return { type: wire.type, seq, ...mapper(wire) } as GameEvent;
    } catch (err) {
      if (!(err instanceof WireError)) throw err;
    }
  }
  return { type: 'unknown', seq, wireType: String(wire.type), raw: wire };
}

// ── snapshot ────────────────────────────────────────────────────────────────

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
      usedThisTurn: Boolean(h.hasUsedAbility),
    },
  };
}

function secretState(s: WireSecret, own: boolean): SecretState {
  const instanceId = typeof s.instanceId === 'string' ? s.instanceId : null;
  return { instanceId, card: own || s.isRevealed ? { ...cardFace(s), type: 'secret' } : null };
}

function playerState(p: WirePlayer, which: Side, cardBack: string | undefined): PlayerState {
  const own = which === 'self';
  return {
    side: which,
    username: str(p.username, own ? 'You' : 'Opponent'),
    hero: heroState(p.hero),
    mana: num(p.mana),
    maxMana: num(p.maxMana),
    pendingOverload: num(p.overloadedMana),
    pendingBonusMana: num(p.nextTurnExtraMana),
    deckSize: num(p.deck ?? p.deckSize),
    hand: (p.hand ?? []).map(handCard),
    board: (p.field ?? []).filter(Boolean).map(unitState),
    secrets: (p.secrets ?? []).map((s) => secretState(s, own)),
    fatigue: 0,
    cardBack: p.cardBack ?? cardBack ?? 'classic',
  };
}

function targeting(raw: WireTargeting | undefined): Targeting | undefined {
  if (!raw || (raw.mode !== 'none' && raw.mode !== 'random' && raw.mode !== 'chosen')) return undefined;
  const validTargets = (raw.validTargets ?? [])
    .map(entityRef)
    .filter((r): r is EntityRef => r !== null && r.kind !== 'card') as TargetRef[];
  return { mode: raw.mode, required: Boolean(raw.required), validTargets };
}

/** §9 reserved fields → `hints`; absent until the server's targeting task lands. */
function hintsFromWire(player: WirePlayer): ViewerHints | undefined {
  const byCard: Record<string, Targeting> = {};
  for (const card of player.hand ?? []) {
    const t = targeting(card.targeting);
    if (t && typeof card.instanceId === 'string') byCard[card.instanceId] = t;
  }
  const hero = targeting(player.hero?.abilityTargeting);
  if (Object.keys(byCard).length === 0 && !hero) return undefined;
  return { ...(Object.keys(byCard).length ? { targeting: byCard } : {}), ...(hero ? { heroPowerTargeting: hero } : {}) };
}

/** The authoritative snapshot in a `gameState` message (§4; it already includes its events). */
export function snapshotFromWire(state: WireGameState): GameSnapshot {
  const viewer = num(state.playerIndex);
  const hints = hintsFromWire(state.player);
  const winner: Side | 'draw' = state.winner === null || state.winner === undefined ? 'draw' : state.winner === viewer ? 'self' : 'opponent';
  return {
    gameId: String(state.gameId ?? ''),
    seq: num(state.eventSeq),
    turn: num(state.turnNumber, 1),
    activeSide: state.currentPlayer === viewer ? 'self' : 'opponent',
    players: {
      self: playerState(state.player, 'self', undefined),
      opponent: playerState(state.opponent, 'opponent', undefined),
    },
    result: state.gameOver
      ? {
          winner,
          reason: gameOverReason(state.gameOverReason),
          surrenderedBy: state.surrenderedBy === 'self' || state.surrenderedBy === 'opponent' ? state.surrenderedBy : null,
        }
      : null,
    ...(hints ? { hints } : {}),
    ...(typeof state.isAIGame === 'boolean' ? { isAIGame: state.isAIGame } : {}),
  };
}

function noticeOf(state: WireGameState): string | null {
  const n = state.notification;
  if (typeof n === 'string') return n || null;
  if (isObj(n) && n.forPlayer === state.playerIndex) return str(n.message) || null;
  return null;
}

/**
 * Turns one `gameState` (or `reconnectedToGame.gameState`) into match messages (§10).
 * `lastSeq` = last event seq the client holds; 0 = no snapshot yet.
 *  - no snapshot yet → adopt the snapshot as is; its events only feed the intro (§10.2);
 *  - events continue `lastSeq` → one `batch` (animate, then settle on the snapshot);
 *  - nothing new (rejected move) → empty `batch` (snapshot + notice only);
 *  - a gap, or a reconnect without usable events → `snapshot` (the board snaps). §10.3 asks
 *    for a `resync` round trip on a gap; the snapshot in hand is already complete and
 *    authoritative, so adopting it directly gives the same result one round trip sooner.
 */
export function messagesFromGameState(state: WireGameState, lastSeq: number, reconnect = false): MatchMessage[] {
  const snapshot = snapshotFromWire(state);
  const out: MatchMessage[] = [];
  const all = (state.events ?? []).map(eventToDomain);
  const events = all.filter((e) => e.seq > lastSeq);
  const continues = events.length > 0 && events[0].seq === lastSeq + 1;
  if (lastSeq === 0 && !reconnect) {
    out.push({ type: 'snapshot', snapshot, reason: 'join', ...(all.length ? { intro: all } : {}) });
  } else if (continues) {
    out.push({ type: 'batch', events, snapshot });
  } else if (events.length === 0 && snapshot.seq <= lastSeq) {
    out.push({ type: 'batch', events: [], snapshot });
  } else {
    out.push({ type: 'snapshot', snapshot, reason: reconnect ? 'reconnect' : 'resync' });
  }
  const notice = noticeOf(state);
  if (notice) out.push({ type: 'notice', message: notice });
  return out;
}

export function rewardsFromWire(raw: WireRewards): MatchRewards {
  return {
    gold: num(raw.gold),
    completedChallenges: (raw.completedChallenges ?? []).map((c) => ({ name: str(c.challengeName), rewardGold: num(c.reward) })),
    challengeProgress: (raw.challengeProgress ?? []).map((c) => ({
      name: str(c.challengeName),
      progress: num(c.currentProgress),
      target: num(c.targetProgress),
    })),
  };
}

/** Server `error` payloads are strings or `{ message }`. */
export function errorMessage(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (isObj(raw) && typeof raw.message === 'string') return raw.message;
  return 'Action rejected';
}
