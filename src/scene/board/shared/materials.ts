/**
 * Board material set, built once through WP-RENDER's factories (`createToonMaterial`,
 * `createOutlineMaterial`) so the toon ramp and owner rim stay consistent with every other 3D
 * package. One instance per (look, side) — shared by all tokens/heroes/props. Per-object
 * materials (art planes, dimming) are created by the components themselves.
 */
import { AdditiveBlending, Color, DoubleSide, MeshBasicMaterial, type Material, type MeshToonMaterial, type ShaderMaterial } from 'three';
import type { Side } from '../../../domain/types';
import { COLOR_BLIND } from '../../../ui/tokens';
import { SIDE_COLORS } from '../../../vfx/themes';
import { createOutlineMaterial, createToonMaterial } from '../../materials/toon';
import { glowTexture, ringGlowTexture } from './textures';

export const PALETTE = {
  gold: '#F2C14E',
  goldHalo: '#FFE9A8',
  bronze: '#9C6A24',
  bronzeOutline: '#5B3A10',
  stone: '#3B3470',
  stoneLight: '#AEB6D6',
  amber: '#FFAA2B',
  ruby: '#E2324E',
  mana: '#57D4FF',
  manaDeep: '#1D6FD1',
  heal: '#6CF79A',
  outline: '#1A1240',
  enemyTarget: '#FF6A3D',
  friendlyTarget: '#FFC93C',
} as const;

/** Owner colour (teal mine / magenta theirs), colour-blind safe variant on request. */
export function sideColor(side: Side, colorBlind = false): string {
  if (colorBlind) return side === 'self' ? COLOR_BLIND.self : COLOR_BLIND.opponent;
  return SIDE_COLORS[side];
}

const cache = new Map<string, Material>();

function get<T extends Material>(key: string, build: () => T): T {
  let m = cache.get(key) as T | undefined;
  if (!m) {
    m = build();
    cache.set(key, m);
  }
  return m;
}

/** Gilded frame with the owner rim (tokens, hero medallions, power bezels). */
export function goldMaterial(side: Side | null, colorBlind = false): MeshToonMaterial {
  const rim = side ? sideColor(side, colorBlind) : PALETTE.goldHalo;
  // Toon gold until WP-RENDER's Arcane metal is verified with the final tone mapping (A10):
  // today it renders near-white under ACES.
  return get(`gold:${side}:${colorBlind}`, () =>
    createToonMaterial({ color: '#F0B847', emissive: '#5A3208', emissiveIntensity: 0.3, rim, rimStrength: side ? 0.7 : 0.4 }),
  );
}

/** Darker bronze (bezels, inner rims, sockets). */
export function bronzeMaterial(): MeshToonMaterial {
  return get('bronze', () => createToonMaterial({ color: '#B98535', emissive: '#3A2208', emissiveIntensity: 0.3 }));
}

export function stoneMaterial(): MeshToonMaterial {
  return get('stone', () => createToonMaterial({ color: PALETTE.stone, emissive: '#120F2E', emissiveIntensity: 0.4 }));
}

export function outlineMaterial(kind: 'gold' | 'teal' | 'magenta' | 'default' = 'gold', thickness = 0.03): ShaderMaterial {
  const color = kind === 'gold' ? PALETTE.bronzeOutline : kind === 'teal' ? '#0B4F5A' : kind === 'magenta' ? '#4E0F47' : PALETTE.outline;
  return get(`outline:${kind}:${thickness}`, () => createOutlineMaterial(color, thickness));
}

export type GemKind = 'attack' | 'health' | 'mana' | 'manaDim';

/** Faceted gem with emissive core (style bible §1.2). */
export function gemMaterial(kind: GemKind): MeshToonMaterial {
  return get(`gem:${kind}`, () => {
    switch (kind) {
      case 'attack':
        return createToonMaterial({ color: '#FFB338', emissive: '#E06A00', emissiveIntensity: 0.55, rim: '#FFF1C2', rimStrength: 0.7 });
      case 'health':
        return createToonMaterial({ color: '#F0384F', emissive: '#A0102A', emissiveIntensity: 0.6, rim: '#FFB0BC', rimStrength: 0.6 });
      case 'mana':
        return createToonMaterial({ color: '#6CDCFF', emissive: '#1D7FD8', emissiveIntensity: 0.75, rim: '#E6FAFF', rimStrength: 0.7 });
      case 'manaDim':
        return createToonMaterial({ color: '#2A2F5A', emissive: '#0A0B20', emissiveIntensity: 0.4, rim: '#5A6192', rimStrength: 0.4 });
    }
  });
}

/** Coloured crystal (hero power, End Turn, secrets): toon + emissive core + rim in its own colour. */
export function crystalMaterial(color: string, glow = 0.7): MeshToonMaterial {
  return get(`crystal:${color}:${glow}`, () => {
    const c = new Color(color);
    const core = c.clone().multiplyScalar(0.55);
    const rim = c.clone().lerp(new Color('#FFFFFF'), 0.6);
    return createToonMaterial({ color: `#${c.getHexString()}`, emissive: `#${core.getHexString()}`, emissiveIntensity: glow, rim: `#${rim.getHexString()}`, rimStrength: 0.8 });
  });
}

/** Additive soft glow sprite material (the bloom stand-in on `low`, halos everywhere). */
export function glowMaterial(color: string, opacity = 1): MeshBasicMaterial {
  return get(`glow:${color}:${opacity}`, () => {
    const m = new MeshBasicMaterial({ map: glowTexture(), color, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false, toneMapped: false, side: DoubleSide });
    return m;
  });
}

/** Additive glow ring (annulus) in a colour: can-attack halo, selection. */
export function ringGlowMaterial(color: string, opacity = 1): MeshBasicMaterial {
  return get(`ringGlow:${color}:${opacity}`, () => new MeshBasicMaterial({ map: ringGlowTexture(), color, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false, toneMapped: false }));
}

/** Soft blob shadow under pieces (no shadow maps, ARCHITECTURE §6.2). */
export function shadowMaterial(): MeshBasicMaterial {
  return get('shadow', () => new MeshBasicMaterial({ map: glowTexture(), color: '#05030F', transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false }));
}
