import { defineCardBack } from '../define';
import albedo1024 from '../../../assets/images/card-backs/ley-line-conduit/albedo-1024.webp';
import albedo512 from '../../../assets/images/card-backs/ley-line-conduit/albedo-512.webp';
import mask from '../../../assets/images/card-backs/ley-line-conduit/mask-512.webp';

/**
 * Rare (7 daily-challenge claims): teal ley-lines carved in slate converge on a rune circle.
 * Animated: the rune circle breathes and bright pulses run along the ley-lines into the centre.
 */
export const cardBack = defineCardBack(
  'ley-line-conduit',
  { albedo: { 512: albedo512, 1024: albedo1024 }, mask },
  {
    glow: '#2EE6D6',
    glowLevel: 0.45,
    cap: 1.7,
    center: [0.5, 0.5],
    glint: 0.45,
    pulse: { speed: 0.32, amount: 0.45 },
    wave: { color: '#45FFE4', speed: 0.42, spacing: 0.62, direction: 'in', strength: 0.85 },
  },
  { accent: '#3D8BFF', glow: '#2EE6D6' },
);
