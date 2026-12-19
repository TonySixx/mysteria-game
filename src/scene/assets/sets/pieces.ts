/**
 * WP-ASSET-PIECES models: unit tokens, taunt add-on, death-shatter token, physical cards, hero
 * medallion, hero power buttons and the props (deck, End Turn, mana crystal + tray for the
 * camera-space mana bar, secret sigil, frozen shell, taunt wall).
 * Built by `npm run assets:build -- pieces` from tools/blender/pieces/make_*.py.
 *
 * Node names are shared across variants (prefix `token` / `card`): token__frame, token__art,
 * token__gemAttack, token__gemHealth, token__gemRarity; card__body (slab, hull), card__trim
 * (painted face: the UI kit's CardTile frame as M_Unlit texture, front-only, no hull), card__back
 * (M_CardBack), card__art, card__settings (M_Gold settings round the stat gems),
 * card__gemMana/Attack/Health/Rarity (+ card__gemSecret). Cards follow
 * the CardTile frame art. Default faces (pieces.card.<rarity>.<type>, pieces.card.hand.<type> = plain
 * gold hand frame) are the SHOWCASE layout: no rules plate, no `text` anchor; pieces.card.inspect.*
 * is the CardTile layout with the plate and the `text` anchor. Anchors:
 * token attackGem, healthGem, art, fx, rarity; card manaGem, attackGem + healthGem (units),
 * rarityGem, name, art, text, fx. Hero (prefix `hero`): hero__frame, hero__wings,
 * hero__art, hero__gemHealth; anchors healthGem, art, fx, armor, power, powerOpponent. Hero power (prefix `hero-power`):
 * bezel, well, crystal; anchors fx, cost. Shatter: token-shatter__chunk00…14, __gemAttack,
 * __gemHealth (node origin = chunk centre), anchor fx. Deck: deck__stack, deck__back (M_CardBack,
 * top card, back up, card top away from the player); anchors top, count, fx. End Turn: frame,
 * crystal, studs; anchors label, fx. Mana (stand upright facing +Z, base on y = 0): crystal
 * anchor fx; tray anchors socket0…socket9 (where a crystal's base goes), label, fx.
 */
import type { ModelDef } from '../modelRegistry';
import tokenCommon from '../../../assets/models/pieces/token-common.glb';
import tokenUncommon from '../../../assets/models/pieces/token-uncommon.glb';
import tokenRare from '../../../assets/models/pieces/token-rare.glb';
import tokenEpic from '../../../assets/models/pieces/token-epic.glb';
import tokenLegendary from '../../../assets/models/pieces/token-legendary.glb';
import tokenTaunt from '../../../assets/models/pieces/token-taunt.glb';
import tokenShatter from '../../../assets/models/pieces/token-shatter.glb';
import hero from '../../../assets/models/pieces/hero.glb';
import heroPowerSelf from '../../../assets/models/pieces/hero-power-self.glb';
import heroPowerOpponent from '../../../assets/models/pieces/hero-power-opponent.glb';
import deck from '../../../assets/models/pieces/deck.glb';
import endTurn from '../../../assets/models/pieces/end-turn.glb';
import manaCrystal from '../../../assets/models/pieces/mana-crystal.glb';
import manaCrystalSpent from '../../../assets/models/pieces/mana-crystal-spent.glb';
import manaTray from '../../../assets/models/pieces/mana-tray.glb';
import secret from '../../../assets/models/pieces/secret.glb';
import frozenShell from '../../../assets/models/pieces/frozen-shell.glb';
import tauntWall from '../../../assets/models/pieces/taunt-wall.glb';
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
import cardHandUnit from '../../../assets/models/pieces/card-hand-unit.glb';
import cardHandSpell from '../../../assets/models/pieces/card-hand-spell.glb';
import cardHandSecret from '../../../assets/models/pieces/card-hand-secret.glb';
import cardInspectCommonUnit from '../../../assets/models/pieces/card-inspect-common-unit.glb';
import cardInspectCommonSpell from '../../../assets/models/pieces/card-inspect-common-spell.glb';
import cardInspectCommonSecret from '../../../assets/models/pieces/card-inspect-common-secret.glb';
import cardInspectRareUnit from '../../../assets/models/pieces/card-inspect-rare-unit.glb';
import cardInspectRareSpell from '../../../assets/models/pieces/card-inspect-rare-spell.glb';
import cardInspectRareSecret from '../../../assets/models/pieces/card-inspect-rare-secret.glb';
import cardInspectEpicUnit from '../../../assets/models/pieces/card-inspect-epic-unit.glb';
import cardInspectEpicSpell from '../../../assets/models/pieces/card-inspect-epic-spell.glb';
import cardInspectEpicSecret from '../../../assets/models/pieces/card-inspect-epic-secret.glb';
import cardInspectLegendaryUnit from '../../../assets/models/pieces/card-inspect-legendary-unit.glb';
import cardInspectLegendarySpell from '../../../assets/models/pieces/card-inspect-legendary-spell.glb';
import cardInspectLegendarySecret from '../../../assets/models/pieces/card-inspect-legendary-secret.glb';

export const models: ModelDef[] = [
  // Unit tokens: one seal per rarity; `pieces.token` is the common seal.
  { id: 'pieces.token', url: tokenCommon, triangles: 2000, preload: true },
  { id: 'pieces.token.common', url: tokenCommon, triangles: 2000, preload: true },
  { id: 'pieces.token.uncommon', url: tokenUncommon, triangles: 2100, preload: true },
  { id: 'pieces.token.rare', url: tokenRare, triangles: 2100, preload: true },
  { id: 'pieces.token.epic', url: tokenEpic, triangles: 2300, preload: true },
  { id: 'pieces.token.legendary', url: tokenLegendary, triangles: 2500, preload: true },
  /** Heavy shield frame placed under a token that has taunt. */
  { id: 'pieces.token.taunt', url: tokenTaunt, triangles: 900, preload: true },
  /** Pre-fractured seal for the death shatter (WP-VFX-CORE): 17 chunks, art UVs as on the token. */
  { id: 'pieces.token.shatter', url: tokenShatter, triangles: 3000, preload: true },

  // Hero medallion (both sides; owner rim at runtime) and hero power buttons.
  { id: 'pieces.hero', url: hero, triangles: 3000, preload: true },
  { id: 'pieces.heroPower.self', url: heroPowerSelf, triangles: 1300, preload: true },
  { id: 'pieces.heroPower.opponent', url: heroPowerOpponent, triangles: 1300, preload: true },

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
  // the hand (battlefield.png): plain gold frame for every rarity, rarity on the gems
  { id: 'pieces.card.hand.unit', url: cardHandUnit, triangles: 800, preload: true },
  { id: 'pieces.card.hand.spell', url: cardHandSpell, triangles: 600, preload: true },
  { id: 'pieces.card.hand.secret', url: cardHandSecret, triangles: 600, preload: true },
  // inspect face (CardTile layout with the rules plate and the `text` anchor): collection, deck builder, zoom
  { id: 'pieces.card.inspect.common.unit', url: cardInspectCommonUnit, triangles: 800, preload: false },
  { id: 'pieces.card.inspect.common.spell', url: cardInspectCommonSpell, triangles: 600, preload: false },
  { id: 'pieces.card.inspect.common.secret', url: cardInspectCommonSecret, triangles: 600, preload: false },
  { id: 'pieces.card.inspect.uncommon.unit', url: cardInspectCommonUnit, triangles: 800, preload: false },
  { id: 'pieces.card.inspect.uncommon.spell', url: cardInspectCommonSpell, triangles: 600, preload: false },
  { id: 'pieces.card.inspect.uncommon.secret', url: cardInspectCommonSecret, triangles: 600, preload: false },
  { id: 'pieces.card.inspect.rare.unit', url: cardInspectRareUnit, triangles: 800, preload: false },
  { id: 'pieces.card.inspect.rare.spell', url: cardInspectRareSpell, triangles: 600, preload: false },
  { id: 'pieces.card.inspect.rare.secret', url: cardInspectRareSecret, triangles: 600, preload: false },
  { id: 'pieces.card.inspect.epic.unit', url: cardInspectEpicUnit, triangles: 800, preload: false },
  { id: 'pieces.card.inspect.epic.spell', url: cardInspectEpicSpell, triangles: 600, preload: false },
  { id: 'pieces.card.inspect.epic.secret', url: cardInspectEpicSecret, triangles: 600, preload: false },
  { id: 'pieces.card.inspect.legendary.unit', url: cardInspectLegendaryUnit, triangles: 800, preload: false },
  { id: 'pieces.card.inspect.legendary.spell', url: cardInspectLegendarySpell, triangles: 600, preload: false },
  { id: 'pieces.card.inspect.legendary.secret', url: cardInspectLegendarySecret, triangles: 600, preload: false },

  // Table props and token overlays.
  { id: 'pieces.deck', url: deck, triangles: 1200, preload: true },
  { id: 'pieces.endTurn', url: endTurn, triangles: 400, preload: true },
  { id: 'pieces.secret', url: secret, triangles: 200, preload: true },
  { id: 'pieces.frozenShell', url: frozenShell, triangles: 300 },
  { id: 'pieces.tauntWall', url: tauntWall, triangles: 500 },
  // Camera-space mana bar parts (WP-BOARD): crystals stand in the tray's sockets.
  { id: 'pieces.mana.crystal', url: manaCrystal, triangles: 150, preload: true },
  { id: 'pieces.mana.crystalSpent', url: manaCrystalSpent, triangles: 150, preload: true },
  { id: 'pieces.mana.tray', url: manaTray, triangles: 1300, preload: true },
];
