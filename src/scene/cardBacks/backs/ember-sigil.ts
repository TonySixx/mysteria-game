import { defineCardBack } from '../define';
import albedo1024 from '../../../assets/images/card-backs/ember-sigil/albedo-1024.webp';
import albedo512 from '../../../assets/images/card-backs/ember-sigil/albedo-512.webp';

/** Common (Store, 800 gold): bronze fire sigil over cooling lava stone. Static. */
export const cardBack = defineCardBack(
  'ember-sigil',
  { albedo: { 512: albedo512, 1024: albedo1024 } },
  { glow: '#FF9A3C', glowLevel: 0, center: [0.5, 0.5], glint: 0 },
  { accent: '#C9D3E6', glow: '#FF9A3C' },
);
