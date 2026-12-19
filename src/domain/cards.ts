import type { CardType, InstanceId, Rarity } from './types';

/**
 * Everything needed to draw a card face: hand, inspect view, pack opening, deck builder.
 * `image` is the legacy art key (`card.image`, e.g. "earthGolem"), resolved by `src/lib/cardAssets.ts`.
 */
export interface CardFace {
  /** Per-game instance id; null for catalogue cards and anonymous copies. */
  instanceId: InstanceId | null;
  /** `cards.id` from the database when known (catalogue, collection, own cards). */
  cardId?: number;
  name: string;
  type: CardType;
  /** Tokens like The Coin have no rarity. */
  rarity: Rarity | null;
  /** Current cost (after Spell Breaker tax / Ancient Colossus discount when the server sends it). */
  manaCost: number;
  /** Printed cost, when it differs from `manaCost` (to colour taxed/discounted costs). */
  baseManaCost?: number;
  effect: string;
  image: string;
  attack?: number;
  health?: number;
  maxHealth?: number;
}

/** A card the viewer may not see (opponent hand, opponent secret, card going into a deck). */
export interface HiddenCard {
  instanceId: InstanceId | null;
  hidden: true;
  /** Sometimes revealed (e.g. a played secret is known to be a secret). */
  type?: CardType;
}

export type HandCard = CardFace | HiddenCard;

export function isHiddenCard(card: HandCard): card is HiddenCard {
  return (card as HiddenCard).hidden === true;
}

/** Unit data as it enters the board (summon / transform): the face plus live stats and keywords. */
export interface UnitCard extends CardFace {
  attack: number;
  health: number;
  maxHealth: number;
  taunt: boolean;
  divineShield: boolean;
  frozen: boolean;
  /** Takes double damage (Cursed Warrior); final at summon, never changes on the board. */
  cursed?: boolean;
  /** Misses 50 % of its hits (Blind Assassin); final at summon. */
  blind?: boolean;
}
