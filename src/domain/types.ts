/**
 * Primitive domain vocabulary shared by every 2.0 module.
 *
 * The domain layer is pure TypeScript: no React, no three.js, no socket, no wire format.
 * Everything here is seen from ONE viewer: `self` is the local player, `opponent` the other seat.
 */

/** Viewer-relative seat. The server already sends events this way (`'self' | 'opponent'`). */
export type Side = 'self' | 'opponent';

export const SIDES: readonly Side[] = ['self', 'opponent'];

export function otherSide(side: Side): Side {
  return side === 'self' ? 'opponent' : 'self';
}

/** Stable per-game id of a card or unit, issued by the server (random, 12 chars base64url). */
export type InstanceId = string;

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

export const RARITIES: readonly Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

export type CardType = 'unit' | 'spell' | 'secret';

/** Keywords the engine tracks as unit flags. */
export type Keyword = 'taunt' | 'divineShield' | 'frozen';

/** VFX/colour family of a card or effect (style bible §1.6). Not engine data. */
export type Element = 'fire' | 'frost' | 'lightning' | 'arcane' | 'holy' | 'shadow' | 'nature' | 'physical';

export const ELEMENTS: readonly Element[] = [
  'fire',
  'frost',
  'lightning',
  'arcane',
  'holy',
  'shadow',
  'nature',
  'physical',
];

/** Why a game ended (server `gameOverReason`). `surrender` is new in 2.0. */
/** `draw`: both heroes fell at once (no winner, 2.0 server). */
export type GameOverReason = 'heroDefeated' | 'surrender' | 'disconnect' | 'draw' | 'unknown';
