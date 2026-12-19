import type { ReactNode, HTMLAttributes } from 'react';
import { RARITY_LABELS, type Rarity } from '../tokens';

/** The card a tile shows (structurally the catalog card; the screen passes its own object). */
export interface CardTileCard {
  id?: number;
  name: string;
  type: 'unit' | 'spell' | 'secret';
  rarity: Rarity | null;
  manaCost: number;
  attack: number | null;
  health: number | null;
  /** Rules text, plain text. */
  effect: string;
  /** Asset key; the screen resolves `artUrl` / `videoUrl` from it. */
  image: string;
}

export type CardTileSize = 'grid' | 'row' | 'inspect';

export interface CardTileProps extends Omit<HTMLAttributes<HTMLElement>, 'children'> {
  card: CardTileCard;
  /**
   * grid: fluid width (the parent sets it), aspect 5:7, text clamped to 3 lines.
   * row: compact deck-list strip, aspect 340:44 (mana gem, name, art band, trailing slot).
   * inspect: large (default width 420 design px), full text.
   */
  size: CardTileSize;
  /** Copies owned: gold "×N" badge. */
  owned?: number;
  /** Copies in the deck: teal badge; in a row "×2", or ★ for a legendary. */
  inDeck?: number;
  /** Not in the collection: desaturated, darkened art and a "Not owned" ribbon. */
  notOwned?: boolean;
  /** Deck copy limit reached: dimmed with a small lock. */
  atLimit?: boolean;
  /** "NEW" sash. */
  isNew?: boolean;
  disabled?: boolean;
  /** Teal glow rim. */
  selected?: boolean;
  /** Ruby rim. */
  invalid?: boolean;
  /** Art URL resolved by the screen; a painted placeholder is shown without one. */
  artUrl?: string;
  /**
   * Muted looping video over the art window while `playVideo` is true (the element exists only
   * then). The screen owns the policy: hover delay, one at a time, off-screen pause, never under
   * reduced motion (the kit also hides it under reduced motion).
   */
  videoUrl?: string;
  playVideo?: boolean;
  /** Lift and pointer tilt on hover (off under reduced motion and on touch). */
  hoverFx?: boolean;
  /** Screen-specific overlay above the card (stays accessible). */
  overlay?: ReactNode;
  /** Row only: e.g. +/− buttons. Use with `as="div"` (buttons cannot nest). */
  trailing?: ReactNode;
  /** Root element, default `div`. The ref goes to the root; other props are spread onto it. */
  as?: 'button' | 'div';
}

export const CARD_TYPE_LABELS = { unit: 'Minion', spell: 'Spell', secret: 'Secret' } as const;

/** Accessible summary: "Fireball, Rare spell, cost 4. Deal 6 damage. 2 copies owned." */
export function cardTileLabel(card: CardTileCard, s: Pick<CardTileProps, 'owned' | 'inDeck' | 'notOwned' | 'atLimit' | 'isNew'> = {}): string {
  const kind = `${card.rarity ? `${RARITY_LABELS[card.rarity]} ` : ''}${CARD_TYPE_LABELS[card.type].toLowerCase()}`;
  const stats = card.type === 'unit' && card.attack !== null && card.health !== null ? `, ${card.attack} attack, ${card.health} health` : '';
  const parts = [`${card.name}, ${kind}, cost ${card.manaCost}${stats}.`];
  if (card.effect) parts.push(card.effect.trim().replace(/([^.!?])$/, '$1.'));
  if (s.owned !== undefined) parts.push(`${s.owned} ${s.owned === 1 ? 'copy' : 'copies'} owned.`);
  if (s.inDeck) parts.push(`${s.inDeck} in deck.`);
  if (s.notOwned) parts.push('Not owned.');
  if (s.atLimit) parts.push('Copy limit reached.');
  if (s.isNew) parts.push('New.');
  return parts.join(' ');
}

