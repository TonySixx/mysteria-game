/**
 * Board material set for code-made pieces (props, overlays), from WP-RENDER: slot materials
 * (`materialForSlot`: gold, frame with owner rim, stat gems) so they match the GLB pieces, and
 * the Arcane toon / outline factories for the rest. One instance per (look, side), shared;
 * never mutate a slot material. Per-object materials are created by the components themselves.
 */
import { AdditiveBlending, Color, DoubleSide, MeshBasicMaterial, type Material, type MeshToonMaterial, type ShaderMaterial } from 'three';
import type { Side } from '../../../domain/types';
import { COLOR_BLIND } from '../../../ui/tokens';
import { SIDE_COLORS } from '../../../vfx/themes';
import { materialForSlot } from '../../materials/slotMaterials';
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

/**
 * Gilded metal (slot family 'metal'): `M_Frame` with the owner rim when the piece has an owner,
 * plain `M_Gold` otherwise. The owner colour follows the stage's side palette (colour-blind
 * switch included).
 */
export function goldMaterial(side: Side | null): Material {
  return side ? materialForSlot('M_Frame', { side }) : materialForSlot('M_Gold');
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

/** Faceted stat gem (slot family 'gem', style bible §1.2); spent mana is dark enamel. */
export function gemMaterial(kind: GemKind): Material {
  switch (kind) {
    case 'attack':
      return materialForSlot('M_Gem_Attack');
    case 'health':
      return materialForSlot('M_Gem_Health');
    case 'mana':
      return materialForSlot('M_Gem_Mana');
    case 'manaDim':
      return materialForSlot('M_Enamel');
  }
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
