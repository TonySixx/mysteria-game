import { defineCardBack } from '../define';
import albedo1024 from '../../../assets/images/card-backs/amethyst-eclipse/albedo-1024.webp';
import albedo512 from '../../../assets/images/card-backs/amethyst-eclipse/albedo-512.webp';
import mask from '../../../assets/images/card-backs/amethyst-eclipse/mask-512.webp';

/**
 * Epic (rare pack drop): a black moon eclipses a blazing amethyst corona in a violet nebula.
 * Animated: energy streams out of the corona along the channels, the nebula drifts at depth
 * behind the gold (parallax), violet motes float in the void.
 */
export const cardBack = defineCardBack(
  'amethyst-eclipse',
  { albedo: { 512: albedo512, 1024: albedo1024 }, mask },
  {
    glow: '#D98BFF',
    glowLevel: 0.6,
    center: [0.5, 0.73],
    glint: 0.45,
    pulse: { speed: 0.28, amount: 0.22 },
    flow: { color: '#A64DFF', color2: '#FFC2F4', mode: 'radial', speed: 0.22, scale: 3, strength: 0.6 },
    field: { mode: 'nebula', colors: ['#12082E', '#4A2483', '#C27BFF'], depth: 0.09, speed: 0.035, scale: 1.6, strength: 0.22, stars: 0.6 },
    motes: { color: '#E8B8FF', density: 6, speed: 0.035, direction: [0.15, 1], size: 0.11, where: 'window' },
  },
  { accent: '#A64DFF', glow: '#C77DFF' },
);
