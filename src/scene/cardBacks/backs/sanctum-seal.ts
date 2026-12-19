import { defineCardBack } from '../define';
import albedo1024 from '../../../assets/images/card-backs/sanctum-seal/albedo-1024.webp';
import albedo512 from '../../../assets/images/card-backs/sanctum-seal/albedo-512.webp';

/**
 * Common, the default every player owns, matching the backs in the battlefield reference: the 1.x
 * emblem (stacked gold chevrons, side diamonds, round seal with the eye) as gold filigree on a dark
 * charcoal lozenge, warm stone field, slim gold border; the small teal eye is the only accent. Static.
 */
export const cardBack = defineCardBack(
  'sanctum-seal',
  { albedo: { 512: albedo512, 1024: albedo1024 } },
  { glow: '#2EE6D6', glowLevel: 0, center: [0.5, 0.435], glint: 0 },
  { accent: '#C9D3E6', glow: '#2EE6D6' },
);
