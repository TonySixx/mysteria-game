/**
 * WP-ASSET-PIECES models: unit tokens, taunt add-on and physical cards (more pieces follow:
 * shatter, hero medallion, hero power, deck, mana, End Turn, secret, frozen, taunt wall).
 * Built by `npm run assets:build -- pieces` from tools/blender/pieces/make_*.py.
 *
 * Node names are shared across variants (prefix `token` / `card`): token__frame, token__art,
 * token__gemAttack, token__gemHealth, token__gemRarity; card__body, card__panel, card__back
 * (M_CardBack), card__art, card__banner, card__gemMana/Attack/Health/Rarity. Anchors:
 * token attackGem, healthGem, art, fx, rarity; card manaGem, attackGem + healthGem (units),
 * rarityGem, name, art, text, fx.
 */
import type { ModelDef } from '../modelRegistry';
import tokenCommon from '../../../assets/models/pieces/token-common.glb';
import tokenUncommon from '../../../assets/models/pieces/token-uncommon.glb';
import tokenRare from '../../../assets/models/pieces/token-rare.glb';
import tokenEpic from '../../../assets/models/pieces/token-epic.glb';
import tokenLegendary from '../../../assets/models/pieces/token-legendary.glb';
import tokenTaunt from '../../../assets/models/pieces/token-taunt.glb';
import cardCommonUnit from '../../../assets/models/pieces/card-common-unit.glb';
import cardCommonSpell from '../../../assets/models/pieces/card-common-spell.glb';
import cardCommonSecret from '../../../assets/models/pieces/card-common-secret.glb';
import cardUncommonUnit from '../../../assets/models/pieces/card-uncommon-unit.glb';
import cardUncommonSpell from '../../../assets/models/pieces/card-uncommon-spell.glb';
import cardUncommonSecret from '../../../assets/models/pieces/card-uncommon-secret.glb';
import cardRareUnit from '../../../assets/models/pieces/card-rare-unit.glb';
import cardRareSpell from '../../../assets/models/pieces/card-rare-spell.glb';
import cardRareSecret from '../../../assets/models/pieces/card-rare-secret.glb';
import cardEpicUnit from '../../../assets/models/pieces/card-epic-unit.glb';
import cardEpicSpell from '../../../assets/models/pieces/card-epic-spell.glb';
import cardEpicSecret from '../../../assets/models/pieces/card-epic-secret.glb';
import cardLegendaryUnit from '../../../assets/models/pieces/card-legendary-unit.glb';
import cardLegendarySpell from '../../../assets/models/pieces/card-legendary-spell.glb';
import cardLegendarySecret from '../../../assets/models/pieces/card-legendary-secret.glb';

export const models: ModelDef[] = [
  // Unit tokens: one seal per rarity; `pieces.token` is the common seal.
  { id: 'pieces.token', url: tokenCommon, triangles: 2000, preload: true },
  { id: 'pieces.token.common', url: tokenCommon, triangles: 2000, preload: true },
  { id: 'pieces.token.uncommon', url: tokenUncommon, triangles: 2100, preload: true },
  { id: 'pieces.token.rare', url: tokenRare, triangles: 2100, preload: true },
  { id: 'pieces.token.epic', url: tokenEpic, triangles: 2300, preload: true },
  { id: 'pieces.token.legendary', url: tokenLegendary, triangles: 2500, preload: true },
  /** Heavy shield frame placed under a token that has taunt. */
  { id: 'pieces.token.taunt', url: tokenTaunt, triangles: 400, preload: true },

  // Physical cards per rarity × type; `pieces.card` is the common unit (backs, draws, opponent hand).
  { id: 'pieces.card', url: cardCommonUnit, triangles: 1100, preload: true },
  { id: 'pieces.card.common.unit', url: cardCommonUnit, triangles: 1100, preload: true },
  { id: 'pieces.card.common.spell', url: cardCommonSpell, triangles: 900, preload: true },
  { id: 'pieces.card.common.secret', url: cardCommonSecret, triangles: 1000, preload: true },
  { id: 'pieces.card.uncommon.unit', url: cardUncommonUnit, triangles: 1200, preload: true },
  { id: 'pieces.card.uncommon.spell', url: cardUncommonSpell, triangles: 1000, preload: true },
  { id: 'pieces.card.uncommon.secret', url: cardUncommonSecret, triangles: 1100, preload: true },
  { id: 'pieces.card.rare.unit', url: cardRareUnit, triangles: 1300, preload: true },
  { id: 'pieces.card.rare.spell', url: cardRareSpell, triangles: 1100, preload: true },
  { id: 'pieces.card.rare.secret', url: cardRareSecret, triangles: 1200, preload: true },
  { id: 'pieces.card.epic.unit', url: cardEpicUnit, triangles: 1300, preload: true },
  { id: 'pieces.card.epic.spell', url: cardEpicSpell, triangles: 1100, preload: true },
  { id: 'pieces.card.epic.secret', url: cardEpicSecret, triangles: 1200, preload: true },
  { id: 'pieces.card.legendary.unit', url: cardLegendaryUnit, triangles: 1500, preload: true },
  { id: 'pieces.card.legendary.spell', url: cardLegendarySpell, triangles: 1300, preload: true },
  { id: 'pieces.card.legendary.secret', url: cardLegendarySecret, triangles: 1400, preload: true },
];
