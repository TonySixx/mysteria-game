/**
 * Data shapes of the meta game (menus, profile, collection, decks, store, challenges,
 * leaderboard, cosmetics) as the 2.0 UI uses them: camelCase, no database column names.
 * Supabase row shapes stay inside `src/data/supabase/`.
 */
import type { CardType, Rarity } from '../domain/types';

export interface CardDef {
  id: number;
  name: string;
  type: CardType;
  rarity: Rarity | null;
  manaCost: number;
  attack: number | null;
  health: number | null;
  effect: string;
  /** Art key (camelCase), resolved by src/lib/cardAssets. */
  image: string;
}

export interface HeroDef {
  id: number;
  name: string;
  image: string;
  health: number;
  abilityName: string;
  abilityDescription: string;
  abilityCost: number;
}

export interface Profile {
  id: string;
  username: string;
  rank: number;
  wins: number;
  losses: number;
  totalGames: number;
  heroId: number | null;
  /** 2.0 cosmetics; null until the card-back tables exist (SECURITY-AUDIT §4.7). */
  cardBackId: number | null;
}

export interface OwnedCard {
  card: CardDef;
  quantity: number;
}

export interface DeckCard {
  cardId: number;
  quantity: number;
}

export interface Deck {
  id: string;
  name: string;
  isActive: boolean;
  cards: DeckCard[];
}

export interface CardPack {
  id: number;
  name: string;
  description: string;
  price: number;
  image: string;
}

export interface Challenge {
  id: number;
  name: string;
  description: string;
  rewardGold: number;
  conditionType: string;
  conditionValue: number;
  resetPeriod: string | null;
}

export interface PlayerChallenge {
  challenge: Challenge;
  progress: number;
  completed: boolean;
  rewardClaimed: boolean;
}

export interface LeaderboardEntry {
  username: string;
  rank: number;
  wins: number;
  losses: number;
  totalGames: number;
  winRate: number;
}

export interface MatchRecord {
  id: string;
  createdAt: string;
  opponentName: string | null;
  won: boolean;
  durationSeconds: number | null;
}

export interface Page<T> {
  items: T[];
  total: number;
  hasMore: boolean;
}

export type CardBackUnlock = 'default' | 'gold' | 'achievement' | 'event';

export interface CardBack {
  id: number;
  slug: string;
  name: string;
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
  unlock: CardBackUnlock;
  priceGold: number | null;
  /** Human-readable condition for achievement backs. */
  requirement: string | null;
}

/** Registration consent record (remake-design/legal/registration-consent.md §5). */
export interface LegalConsent {
  termsVersion: string;
  privacyVersion: string;
  ageConfirmed: true;
}

export interface Session {
  userId: string;
  accessToken: string;
  /** `user_metadata.legal.terms_version` — compared with TERMS_VERSION by the login prompt. */
  acceptedTermsVersion: string | null;
  privacyVersionSeen: string | null;
}
