import { defineCardBack } from '../define';
import albedo1024 from '../../../assets/images/card-backs/astral-astrolabe/albedo-1024.webp';
import albedo512 from '../../../assets/images/card-backs/astral-astrolabe/albedo-512.webp';
import mask from '../../../assets/images/card-backs/astral-astrolabe/mask-512.webp';

/**
 * Rare (4 weekly-challenge claims): a gilded astrolabe over a midnight star chart.
 * Animated: the stars twinkle out of phase, the hub star breathes and a light circles the
 * zodiac ring like a turning dial.
 */
export const cardBack = defineCardBack(
  'astral-astrolabe',
  { albedo: { 512: albedo512, 1024: albedo1024 }, mask },
  {
    glow: '#8FC2FF',
    glowLevel: 0.6,
    center: [0.5, 0.533],
    glint: 0.55,
    pulse: { speed: 0.25, amount: 0.35, twinkle: 0.65 },
    sweep: { color: '#FFE3A0', inner: 0.3, outer: 0.42, speed: 0.55, strength: 0.95 },
  },
  { accent: '#3D8BFF', glow: '#5FA4FF' },
);
