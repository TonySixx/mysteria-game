/**
 * Board look for the WP-ASSET-PIECES models, per material SLOT (src/scene/materials/slots.ts).
 *
 * Stand-in until WP-RENDER's `applySlotMaterials` lands: the same slot → look mapping the board
 * used for its procedural pieces (toon gold with the owner rim, amber/ruby gems, rarity gem,
 * coloured crystals), cached per (slot, side, rarity, vertex colours) so every token of a kind
 * shares its materials. Card art and card backs are per piece and supplied by the caller.
 * Swap the body of `slotMaterial` for WP-RENDER's `materialForSlot` when it exists.
 */
import { type Material, type MeshToonMaterial } from 'three';
import type { Rarity, Side } from '../../../domain/types';

import { RARITY_COLORS } from '../../../ui/tokens';
import { createOutlineMaterial } from '../../materials/outline';
import { SLOT_COLOR_HEX, SLOT_SPECS, slotColor, type SlotName } from '../../materials/slots';
import { createToonMaterial } from '../../materials/toon';
import { crystalMaterial, gemMaterial, goldMaterial, shadowMaterial, sideColor } from '../shared/materials';

export interface PieceLook {
  /** Owner (rim colour, `Self`/`Opponent` colour slots); null for neutral pieces. */
  side: Side | null;
  colorBlind: boolean;
  /** Recolours `M_Gem_Rarity`. */
  rarity?: Rarity | null;
}

const cache = new Map<string, Material>();

function cached<T extends Material>(key: string, build: () => T): T {
  let m = cache.get(key) as T | undefined;
  if (!m) {
    m = build();
    cache.set(key, m);
  }
  return m;
}

/** Same material with the model's painted COLOR_0 shading switched on (a shared variant). */
function withVertexColors(key: string, base: Material): Material {
  return cached(`vc:${key}`, () => {
    const m = base.clone();
    m.vertexColors = true;
    // Cloning drops the rim hook; keep the base's shader patch.
    m.onBeforeCompile = base.onBeforeCompile;
    m.customProgramCacheKey = base.customProgramCacheKey;
    return m;
  });
}

function toon(key: string, color: string, emissive = '#000000', emissiveIntensity = 0, rim: string | null = null, rimStrength = 0.4): MeshToonMaterial {
  return cached(`toon:${key}`, () => createToonMaterial({ color, emissive, emissiveIntensity, rim, rimStrength }));
}

/** `Self` = the piece owner's colour; `Opponent` = always the opponent colour. */
function ownerHex(color: 'Self' | 'Opponent', look: PieceLook): string {
  return sideColor(color === 'Self' ? (look.side ?? 'self') : 'opponent', look.colorBlind);
}

function baseMaterial(slot: SlotName | null, look: PieceLook): { key: string; material: Material } {
  const side = look.side;
  switch (slot) {
    case 'M_Frame':
      return { key: `frame:${side}:${look.colorBlind}`, material: goldMaterial(side, look.colorBlind) };
    case 'M_Gold':
      return { key: 'gold', material: goldMaterial(null) };
    case 'M_Silver':
      return { key: 'silver', material: toon('silver', '#C8D0E0', '#2C3350', 0.25, '#FFFFFF', 0.45) };
    case 'M_Metal':
      return { key: 'metal', material: toon('metal', '#4A5578', '#0E1226', 0.3, '#9DB0FF', 0.35) };
    case 'M_Stone':
      return { key: 'stone', material: toon('stone', '#9A96C4', '#1A1240', 0.25) };
    case 'M_Rock':
      return { key: 'rock', material: toon('rock', '#5A4F86', '#120F2E', 0.3) };
    case 'M_Enamel':
      return { key: 'enamel', material: toon('enamel', '#2B2270', '#120A3A', 0.5, '#7C6BFF', 0.35) };
    case 'M_Parchment':
      return { key: 'parchment', material: toon('parchment', '#F3E3BE', '#3A2A10', 0.15) };
    case 'M_Leather':
      return { key: 'leather', material: toon('leather', '#34466A', '#0A1020', 0.3) };
    case 'M_Gem_Attack':
      return { key: 'gemAttack', material: gemMaterial('attack') };
    case 'M_Gem_Health':
      return { key: 'gemHealth', material: gemMaterial('health') };
    case 'M_Gem_Mana':
      return { key: 'gemMana', material: gemMaterial('mana') };
    case 'M_Gem_Rarity': {
      const hex = RARITY_COLORS[look.rarity ?? 'common'];
      return { key: `gemRarity:${hex}`, material: crystalMaterial(hex, 0.8) };
    }
    case 'M_Shadow':
      return { key: 'shadow', material: shadowMaterial() };
    default: {
      const named = slot ? slotColor(slot) : null;
      if (slot && named) {
        const hex = named === 'Self' || named === 'Opponent' ? ownerHex(named, look) : SLOT_COLOR_HEX[named];
        if (SLOT_SPECS[slot].family === 'crystal') return { key: `crystal:${hex}`, material: crystalMaterial(hex, 0.85) };
        return { key: `emissive:${hex}`, material: toon(`emissive:${hex}`, hex, hex, 0.9) };
      }
      return { key: 'toon', material: toon('default', '#B8B0D8', '#120F2E', 0.2, '#9D8CFF', 0.25) };
    }
  }
}

/** Board material for a slot (shared; never mutate). */
export function slotMaterial(slot: SlotName | null, look: PieceLook, vertexColors: boolean): Material {
  const { key, material } = baseMaterial(slot, look);
  // Gems and crystals are flat-shaded by the material; their painted COLOR_0 would only darken them.
  const family = slot ? SLOT_SPECS[slot].family : 'surface';
  if (!vertexColors || family === 'gem' || family === 'crystal' || family === 'shadow') return material;
  return withVertexColors(key, material);
}

/** Inverted-hull outline for a model's `__outline` node, coloured from the outlined part's slot. */
export function hullMaterial(slot: SlotName | null, thickness = 0.03): Material {
  return createOutlineMaterial(slot ? SLOT_SPECS[slot].outline : '#1A1240', thickness);
}
