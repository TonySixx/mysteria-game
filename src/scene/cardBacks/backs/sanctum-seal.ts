import { defineCardBack } from '../define';
import albedo1024 from '../../../assets/images/card-backs/sanctum-seal/albedo-1024.webp';
import albedo512 from '../../../assets/images/card-backs/sanctum-seal/albedo-512.webp';

/**
 * Common, the default every player owns, matching the backs in the battlefield reference: grey
 * taupe stone with thin antique-gold filigree (about a fifth of the card), the 1.x emblem (stacked
 * chevrons, side diamonds) on a large charcoal lozenge and a round gold boss (ring, dark centre)
 * in the middle; slim gold border, dark ink outlines. Static.
 */
export const cardBack = defineCardBack(
  'sanctum-seal',
  { albedo: { 512: albedo512, 1024: albedo1024 } },
  { glow: '#E9B75F', glowLevel: 0, center: [0.5, 0.5], glint: 0 },
  { accent: '#B3894F', glow: '#E9B75F' },
);
