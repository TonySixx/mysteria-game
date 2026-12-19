import { defineCardBack } from '../define';
import albedo1024 from '../../../assets/images/card-backs/phoenix-pyre/albedo-1024.webp';
import albedo512 from '../../../assets/images/card-backs/phoenix-pyre/albedo-512.webp';
import mask from '../../../assets/images/card-backs/phoenix-pyre/mask-512.webp';

/**
 * Epic (rare pack drop): a gilded phoenix rising from its pyre.
 * Animated: fire licks up the burning feathers, flames roll through the sky behind the bird
 * (parallax depth), embers rise across the card.
 */
export const cardBack = defineCardBack(
  'phoenix-pyre',
  { albedo: { 512: albedo512, 1024: albedo1024 }, mask },
  {
    glow: '#FFB347',
    glowLevel: 0.55,
    center: [0.5, 0.655],
    glint: 0.4,
    pulse: { speed: 0.45, amount: 0.4 },
    flow: { color: '#FF6A1A', color2: '#FFE58A', mode: 'rise', speed: 0.55, scale: 3.4, strength: 0.85 },
    field: { mode: 'flame', colors: ['#2A0712', '#7A1624', '#FF7A2A'], depth: 0.07, speed: 0.32, scale: 0.6, strength: 0.55, stars: 0 },
    motes: { color: '#FFB357', density: 10, speed: 0.16, direction: [0.08, 1], size: 0.1, where: 'all' },
  },
  { accent: '#A64DFF', glow: '#FF8A2A' },
);
