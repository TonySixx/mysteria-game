/**
 * Backdrop helpers around the shared 3D card (`pieces.card.<rarity>.<type>`, WP-ASSET-PIECES):
 * model ids and the glow colour per rarity used behind floating / revealed cards. The card's
 * own materials come from WP-RENDER (`useModel` slot materials).
 */
import type { CardType, Rarity } from '../../../domain/types';

/** Glow behind a card per rarity. */
export const CARD_GLOW: Record<Rarity, string> = {
  common: '#9FB4FF',
  uncommon: '#6FE3A0',
  rare: '#4DA6FF',
  epic: '#B45CFF',
  legendary: '#FFC24A',
};

export function cardModelId(rarity: Rarity, type: CardType): string {
  return `pieces.card.${rarity}.${type}`;
}
