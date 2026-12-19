import { defineCardBack } from '../define';
import albedo1024 from '../../../assets/images/card-backs/frostglass-lattice/albedo-1024.webp';
import albedo512 from '../../../assets/images/card-backs/frostglass-lattice/albedo-512.webp';

/** Common (Store, 600 gold): frosted ice-glass lattice with a faceted snowflake sigil. Static. */
export const cardBack = defineCardBack(
  'frostglass-lattice',
  { albedo: { 512: albedo512, 1024: albedo1024 } },
  { glow: '#9FF3FF', glowLevel: 0, center: [0.5, 0.5], glint: 0 },
  { accent: '#C9D3E6', glow: '#9FF3FF' },
);
