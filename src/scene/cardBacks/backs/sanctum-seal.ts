import { defineCardBack } from '../define';
import albedo1024 from '../../../assets/images/card-backs/sanctum-seal/albedo-1024.webp';
import albedo512 from '../../../assets/images/card-backs/sanctum-seal/albedo-512.webp';

/** Common, the default every player owns: the 1.x back (stacked gold chevrons, side diamonds, round seal with the eye) remade on a deep indigo field with a teal eye-of-rune. Static. */
export const cardBack = defineCardBack(
  'sanctum-seal',
  { albedo: { 512: albedo512, 1024: albedo1024 } },
  { glow: '#2EE6D6', glowLevel: 0, center: [0.5, 0.535], glint: 0 },
  { accent: '#C9D3E6', glow: '#2EE6D6' },
);
