/**
 * Backdrop look of the shared 3D card (`pieces.card.<rarity>.<type>`, WP-ASSET-PIECES) for the
 * menu and the pack opening: gilded metal frames tinted per rarity, glowing gems, unlit art and
 * a placeholder card back. Interim until WP-RENDER's slot materials cover cards; the mapping
 * stays in this file so swapping it is local.
 */
import { Color, MeshBasicMaterial, ShaderMaterial, type Material } from 'three';
import type { CardType, Rarity } from '../../../domain/types';
import { createOutlineMaterial } from '../../materials/outline';
import { bakedMetalMaterial, emissiveMaterial, type BackdropUniforms, type GltfMaterial } from './backdropMaterials';

/** Frame metal per rarity (style bible: silver, verdant, sapphire, amethyst, sun gold). */
export const CARD_FRAME: Record<Rarity, string> = {
  common: '#B9C1D9',
  uncommon: '#7FCB8E',
  rare: '#5C9CF5',
  epic: '#B36BFF',
  legendary: '#D99A38',
};

/** Glow behind a revealed card per rarity. */
export const CARD_GLOW: Record<Rarity, string> = {
  common: '#9FB4FF',
  uncommon: '#6FE3A0',
  rare: '#4DA6FF',
  epic: '#B45CFF',
  legendary: '#FFC24A',
};

const GEM: Record<string, string> = {
  M_Gem_Mana: '#3FA9FF',
  M_Gem_Attack: '#FFA12B',
  M_Gem_Health: '#E2324E',
};

export function cardModelId(rarity: Rarity, type: CardType): string {
  return `pieces.card.${rarity}.${type}`;
}

/** Placeholder card back (until WP-ASSET-CARDBACKS ships the 3D backs): stone panel with a gold sigil. */
export function cardBackMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uGold: { value: new Color('#E6A23C') },
      uStone: { value: new Color('#6E6A82') },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uGold; uniform vec3 uStone;
      varying vec2 vUv;
      float box(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
      void main() {
        vec2 p = (vUv - 0.5) * vec2(1.38, 1.98);
        float n = fract(sin(dot(floor(vUv * 64.0), vec2(12.9898, 78.233))) * 43758.5453);
        vec3 col = uStone * (0.82 + 0.12 * n) * (1.0 - 0.35 * length(p));
        float diamond = abs(p.x) + abs(p.y) * 0.72;
        float ring = abs(length(p) - 0.34);
        float g = 0.0;
        g = max(g, 1.0 - smoothstep(0.015, 0.03, abs(box(p, vec2(0.6, 0.9)))));
        g = max(g, 1.0 - smoothstep(0.02, 0.04, abs(diamond - 0.55)));
        g = max(g, 1.0 - smoothstep(0.02, 0.035, ring));
        g = max(g, 1.0 - smoothstep(0.08, 0.1, length(p)));
        col = mix(col, uGold * (0.9 + 0.3 * (p.y + 0.5)), g);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
    toneMapped: false,
  });
}

/** Material for one card slot; `null` keeps the GLB material. */
export function cardSlotMaterial(slot: string, original: GltfMaterial, rarity: Rarity, uniforms: BackdropUniforms): Material | null {
  switch (slot) {
    case 'M_Frame':
      return bakedMetalMaterial(uniforms, {
        color: CARD_FRAME[rarity],
        shine: 0.9,
        lit: true,
      });
    case 'M_Gold':
      return bakedMetalMaterial(uniforms, {
        color: '#D99A38',
        shine: 0.9,
        lit: true,
      });
    case 'M_Gem_Mana':
    case 'M_Gem_Attack':
    case 'M_Gem_Health':
      return emissiveMaterial(uniforms, null, {
        color: GEM[slot],
        intensity: 1.0,
        pulse: 0.1,
        speed: 0.3,
      });
    case 'M_Gem_Rarity':
      return emissiveMaterial(uniforms, null, {
        color: CARD_GLOW[rarity],
        intensity: 1.2,
        pulse: 0.2,
        speed: 0.3,
      });
    case 'M_Parchment':
      return new MeshBasicMaterial({ color: '#D8B97E', toneMapped: false });
    case 'M_Art':
      return new MeshBasicMaterial({ color: '#2a1d4a', toneMapped: false });
    case 'M_CardBack':
      return cardBackMaterial();
    default:
      return original.map ? null : new MeshBasicMaterial({ color: '#1E1636', toneMapped: false });
  }
}

/** Outline colour of the card hulls (dark bronze, like the reference frames). */
export function cardOutlineMaterial(): Material {
  return createOutlineMaterial('#2A1606', 0.018);
}
