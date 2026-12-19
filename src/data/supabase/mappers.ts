/** Database rows / RPC JSON → 2.0 data types. Lenient: odd values fall back to safe defaults. */
import { RARITIES, type CardType, type Rarity } from '../../domain/types';
import { challengeResetsAt } from '../rules';
import type {
  CardBack,
  CardBackRarity,
  CardBackRef,
  CardBackSource,
  CardBackUnlock,
  CardDef,
  CardPack,
  Challenge,
  ChallengeResetPeriod,
  Deck,
  HeroDef,
  LegalAcceptanceStatus,
  MatchEndReason,
  MatchRecord,
  PackOdds,
  PlayerChallenge,
  Profile,
} from '../types';
import { bool, num, numOrNull, obj, parseJson, rows, str, strOrNull, type Row } from './raw';

export const DEFAULT_CARD_BACK_ID = 1;
/** Every hero starts with 30 health (not a column). */
export const HERO_HEALTH = 30;

export function rarityOf(v: unknown): Rarity | null {
  const s = str(v).toLowerCase();
  return (RARITIES as readonly string[]).includes(s) ? (s as Rarity) : null;
}

export function cardFromRow(r: Row): CardDef {
  const type = str(r.type);
  return {
    id: num(r.id),
    name: str(r.name),
    type: (type === 'unit' || type === 'secret' ? type : 'spell') as CardType,
    rarity: rarityOf(r.rarity),
    manaCost: num(r.mana_cost),
    attack: numOrNull(r.attack),
    health: numOrNull(r.health),
    effect: str(r.effect),
    image: str(r.image),
  };
}

export function heroFromRow(r: Row): HeroDef {
  return {
    id: num(r.id),
    name: str(r.name),
    image: str(r.image),
    health: HERO_HEALTH,
    abilityName: str(r.ability_name),
    abilityDescription: str(r.ability_description),
    abilityCost: num(r.ability_cost, 2),
  };
}

/** `profiles` row (snake_case). */
export function profileFromRow(r: Row): Profile {
  return {
    id: str(r.id),
    username: str(r.username),
    rank: num(r.rank),
    wins: num(r.wins),
    losses: num(r.losses),
    draws: num(r.draws),
    totalGames: num(r.total_games),
    heroId: numOrNull(r.hero_id),
    cardBackId: num(r.card_back_id, DEFAULT_CARD_BACK_ID),
    createdAt: strOrNull(r.created_at),
  };
}

/** `ensure_my_profile().profile` (camelCase). */
export function profileFromJson(r: Row): Profile {
  return {
    id: str(r.id),
    username: str(r.username),
    rank: num(r.rank),
    wins: num(r.wins),
    losses: num(r.losses),
    draws: num(r.draws),
    totalGames: num(r.totalGames),
    heroId: numOrNull(r.heroId),
    cardBackId: num(r.cardBackId, DEFAULT_CARD_BACK_ID),
    createdAt: strOrNull(r.createdAt),
  };
}

export function legalFromJson(value: unknown): LegalAcceptanceStatus | null {
  if (!value || typeof value !== 'object') return null;
  const r = obj(value);
  return {
    accepted: bool(r.accepted),
    termsVersion: strOrNull(r.termsVersion),
    privacyVersion: strOrNull(r.privacyVersion),
    acceptedAt: strOrNull(r.acceptedAt),
    currentTermsVersion: str(r.currentTermsVersion),
    currentPrivacyVersion: str(r.currentPrivacyVersion),
    needsAcceptance: bool(r.needsAcceptance),
  };
}

/** Cards per pack while `card_packs.card_count` does not exist (1.x: always 3). */
export const DEFAULT_PACK_CARD_COUNT = 3;

/**
 * `card_packs.rarity_distribution` (`{"common": 60, "rare": 7, …}`, relative weights) as
 * odds. `null` when missing or not that shape — never throws (the store then shows no odds).
 */
export function packOddsFromJson(value: unknown): PackOdds | null {
  const source = typeof value === 'string' ? parseJson(value) : value;
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  const weights: Partial<Record<Rarity, number>> = {};
  let total = 0;
  for (const [key, weight] of Object.entries(source)) {
    const rarity = rarityOf(key);
    if (!rarity || typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0) return null;
    weights[rarity] = (weights[rarity] ?? 0) + weight;
    total += weight;
  }
  return total > 0 ? { weights, total } : null;
}

export function packFromRow(r: Row): CardPack {
  const count = numOrNull(r.card_count);
  return {
    id: num(r.id),
    name: str(r.name),
    description: str(r.description),
    price: num(r.price),
    image: str(r.image),
    odds: packOddsFromJson(r.rarity_distribution),
    cardCount: count !== null && Number.isInteger(count) && count > 0 ? count : DEFAULT_PACK_CARD_COUNT,
    guaranteed: rarityOf(r.guaranteed_rarity),
  };
}

function resetPeriod(v: unknown): ChallengeResetPeriod | null {
  return v === 'daily' || v === 'weekly' ? v : null;
}

export function challengeFromRow(r: Row): Challenge {
  return {
    id: num(r.id),
    name: str(r.name),
    description: str(r.description),
    rewardGold: num(r.reward_gold),
    conditionType: str(r.condition_type),
    conditionValue: num(r.condition_value),
    resetPeriod: resetPeriod(r.reset_period),
  };
}

/** A row of `get_my_challenges()` (2.0) or `get_player_challenges(uuid)` (1.x; no `resets_at`). */
export function playerChallengeFromRow(r: Row): PlayerChallenge {
  const challenge: Challenge = {
    id: num(r.challenge_id),
    name: str(r.challenge_name),
    description: str(r.challenge_description),
    rewardGold: num(r.challenge_reward),
    conditionType: str(r.challenge_condition_type),
    conditionValue: num(r.challenge_condition_value),
    resetPeriod: resetPeriod(r.challenge_reset_period),
  };
  const lastReset = strOrNull(r.last_reset);
  return {
    challenge,
    progress: num(r.progress),
    completed: bool(r.completed),
    rewardClaimed: bool(r.reward_claimed),
    lastReset,
    resetsAt: strOrNull(r.resets_at) ?? challengeResetsAt(challenge.resetPeriod, lastReset),
  };
}

export function deckFromRow(r: Row): Deck {
  return {
    id: str(r.id),
    name: str(r.name),
    isActive: bool(r.is_active),
    cards: rows(r.deck_cards)
      .map((c) => ({ cardId: num(c.card_id), quantity: num(c.quantity) }))
      .filter((c) => c.quantity > 0)
      .sort((a, b) => a.cardId - b.cardId),
    createdAt: strOrNull(r.created_at),
    updatedAt: strOrNull(r.updated_at),
  };
}

/** Active deck first, then most recently changed (PARITY §4.4). */
export function sortDecks(decks: Deck[]): Deck[] {
  const time = (d: Deck) => Date.parse(d.updatedAt ?? d.createdAt ?? '') || 0;
  return [...decks].sort((a, b) => Number(b.isActive) - Number(a.isActive) || time(b) - time(a) || a.name.localeCompare(b.name));
}

const UNITS: Record<string, number> = { year: 365 * 86400, mon: 30 * 86400, week: 7 * 86400, day: 86400, hour: 3600, min: 60, sec: 1 };

/**
 * Seconds of a Postgres `interval` as PostgREST returns it: `"00:05:23.5"`, `"1 day 02:03:04"`,
 * `"-00:00:01"`, verbose `"5 mins 3 secs"` or ISO 8601 `"PT5M23S"`. `null` if unreadable.
 */
export function intervalSeconds(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value) : null;
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = value.trim();
  const iso = /^P(?:(\d+(?:\.\d+)?)Y)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)W)?(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(text);
  if (iso) {
    const [, y, mo, w, d, h, mi, s] = iso.map((p) => (p === undefined ? 0 : Number(p)));
    return Math.round(y * UNITS.year + mo * UNITS.mon + w * UNITS.week + d * UNITS.day + h * 3600 + mi * 60 + s);
  }
  let total = 0;
  let matched = false;
  const rest = text.replace(/(-?\d+(?:\.\d+)?)\s*(years?|mons?|months?|weeks?|days?|hours?|mins?|minutes?|secs?|seconds?)\b/gi, (_m, n: string, unit: string) => {
    const key = Object.keys(UNITS).find((k) => unit.toLowerCase().startsWith(k)) ?? 'sec';
    total += Number(n) * UNITS[key];
    matched = true;
    return '';
  });
  const clock = /(-)?(\d+):(\d{2})(?::(\d{2}(?:\.\d+)?))?/.exec(rest);
  if (clock) {
    const seconds = Number(clock[2]) * 3600 + Number(clock[3]) * 60 + Number(clock[4] ?? 0);
    total += clock[1] ? -seconds : seconds;
    matched = true;
  }
  return matched ? Math.round(total) : null;
}

function endReason(v: unknown): MatchEndReason | null {
  return v === 'heroDefeated' || v === 'surrender' || v === 'disconnect' ? v : null;
}

/** A `game_history` row seen by player `me`. `winner_id` NULL = draw (2.0). */
export function matchFromRow(r: Row, me: string): MatchRecord {
  const iAmPlayer = r.player_id === me;
  const other = obj(iAmPlayer ? r.opponent : r.player);
  const result = r.winner_id === null || r.winner_id === undefined ? 'draw' : r.winner_id === me ? 'win' : 'loss';
  return {
    id: str(r.id),
    createdAt: str(r.created_at),
    opponentName: strOrNull(other.username),
    result,
    won: result === 'win',
    durationSeconds: intervalSeconds(r.game_duration),
    endReason: endReason(r.end_reason),
    turns: numOrNull(r.turns),
  };
}

const MODES = ['pvp', 'ai'] as const;
const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
const RESULTS = ['win', 'loss', 'draw'] as const;
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null => (list.includes(v as T) ? (v as T) : null);
const boolOr = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);

/** One game of `get_my_match_history` (BACKEND-DESIGN §7.2), from the caller's side. */
export function matchFromHistoryJson(value: unknown): MatchRecord {
  const r = obj(value);
  const result = oneOf(RESULTS, r.result) ?? 'loss';
  return {
    id: str(r.gameId),
    createdAt: str(r.playedAt),
    opponentName: strOrNull(r.opponentUsername),
    result,
    won: result === 'win',
    durationSeconds: numOrNull(r.durationSeconds),
    endReason: endReason(r.endReason),
    turns: numOrNull(r.turns),
    mode: oneOf(MODES, r.mode) ?? 'pvp',
    aiDifficulty: oneOf(DIFFICULTIES, r.aiDifficulty),
    opponentId: strOrNull(r.opponentId),
    opponentHeroId: numOrNull(r.opponentHeroId),
    heroId: numOrNull(r.heroId),
    rankBefore: numOrNull(r.rankBefore),
    rankAfter: numOrNull(r.rankAfter),
    rankDelta: numOrNull(r.rankDelta),
    gold: numOrNull(r.gold),
    countsForStats: boolOr(r.countsForStats, true),
    countsForRewards: boolOr(r.countsForRewards, true),
    rewardBlockedReason: strOrNull(r.rewardBlockedReason),
    excludedReason: strOrNull(r.excludedReason),
    unlockedCardBacks: Array.isArray(r.unlockedCardBacks) ? r.unlockedCardBacks.map(cardBackRefFromJson) : [],
  };
}

function backRarity(v: unknown): CardBackRarity {
  return v === 'rare' || v === 'epic' || v === 'legendary' ? v : 'common';
}

export function cardBackRefFromJson(value: unknown): CardBackRef {
  const r = obj(value);
  return { id: num(r.id), slug: str(r.slug, 'sanctum-seal'), name: str(r.name), rarity: backRarity(r.rarity) };
}

const UNLOCKS: readonly CardBackUnlock[] = ['default', 'gold', 'challenge', 'pack_drop', 'milestone'];
const SOURCES: readonly CardBackSource[] = ['default', 'purchase', 'challenge', 'pack_drop', 'milestone', 'grant'];

export function cardBackFromJson(value: unknown): CardBack {
  const r = obj(value);
  const progress = r.progress && typeof r.progress === 'object' ? obj(r.progress) : null;
  const unlockType = UNLOCKS.find((u) => u === r.unlockType) ?? 'default';
  return {
    ...cardBackRefFromJson(r),
    unlockType,
    priceGold: numOrNull(r.priceGold),
    description: str(r.description),
    owned: bool(r.owned),
    unlockedAt: strOrNull(r.unlockedAt),
    source: SOURCES.find((s) => s === r.source) ?? null,
    progress: progress ? { current: num(progress.current), target: num(progress.target) } : null,
  };
}

/** Until migration a30: the one back everybody has (BACKEND-DESIGN §5.1, id 1). */
export const DEFAULT_CARD_BACK: CardBack = Object.freeze({
  id: DEFAULT_CARD_BACK_ID,
  slug: 'sanctum-seal',
  name: 'Sanctum Seal',
  rarity: 'common',
  unlockType: 'default',
  priceGold: null,
  description: 'Every player has it.',
  owned: true,
  unlockedAt: null,
  source: 'default',
  progress: null,
}) as CardBack;
