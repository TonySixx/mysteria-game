import { defineCardBack } from '../define';
import albedo1024 from '../../../assets/images/card-backs/crown-of-the-sanctum/albedo-1024.webp';
import albedo512 from '../../../assets/images/card-backs/crown-of-the-sanctum/albedo-512.webp';
import mask from '../../../assets/images/card-backs/crown-of-the-sanctum/mask-512.webp';

/**
 * Legendary (win 100 games against Hard AI; never sold): the trophy. A jewelled sun-gold frame,
 * the Sanctum Seal crowned and laurelled, a window into the astral void.
 * Animated: the nebula swirls at depth behind the gold, gold motes drift, the crown's star-gems
 * and gold stars twinkle, holographic foil sweeps the gilding as the card tilts, the rim glows and
 * an aura of light tongues and sparkles circles the card (`<CardBackAura>`).
 */
export const cardBack = defineCardBack(
  'crown-of-the-sanctum',
  { albedo: { 512: albedo512, 1024: albedo1024 }, mask },
  {
    glow: '#FFD877',
    glowLevel: 0.55,
    center: [0.5, 0.505],
    glint: 0.45,
    pulse: { speed: 0.3, amount: 0.4, twinkle: 0.5 },
    flow: { color: '#2EE6D6', color2: '#C9A0FF', mode: 'radial', speed: 0.22, scale: 2, strength: 0.7 },
    field: { mode: 'nebula', colors: ['#100C2C', '#43288A', '#2EE6D6'], depth: 0.1, speed: 0.06, scale: 1.0, strength: 0.72, stars: 1 },
    motes: { color: '#FFE9A8', density: 8, speed: 0.05, direction: [0, 1], size: 0.12, where: 'window' },
    foil: { strength: 0.35, spill: 0.04 },
    rim: { color: '#FFC93C', strength: 0.6 },
    aura: { color: '#FFC93C', color2: '#2EE6D6', strength: 1 },
  },
  { accent: '#FFC93C', glow: '#FFD877' },
);
