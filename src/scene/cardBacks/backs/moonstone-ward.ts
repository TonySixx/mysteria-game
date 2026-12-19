import { defineCardBack } from '../define';
import albedo1024 from '../../../assets/images/card-backs/moonstone-ward/albedo-1024.webp';
import albedo512 from '../../../assets/images/card-backs/moonstone-ward/albedo-512.webp';

/** Common (Store, 400 gold): silver crescent ward cradling a glowing moonstone on dusk-slate stone. Static. */
export const cardBack = defineCardBack(
  'moonstone-ward',
  { albedo: { 512: albedo512, 1024: albedo1024 } },
  { glow: '#BFE3FF', glowLevel: 0, center: [0.5, 0.5], glint: 0 },
  { accent: '#C9D3E6', glow: '#BFE3FF' },
);
