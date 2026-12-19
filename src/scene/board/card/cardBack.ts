/**
 * Card-back material for backs drawn by the board (opponent hand, deck piles, draw flights).
 * Interim: the classic back art as an unlit texture. WP-ASSET-CARDBACKS delivers
 * `useCardBackMaterial(slug, { size })` in `src/scene/cardBacks/`; this hook keeps the same
 * signature so the swap is one import.
 */
import { useEffect, useMemo } from 'react';
import { MeshBasicMaterial, type Material } from 'three';
import { useCardArt } from '../../textures/useCardArt';

export const DEFAULT_CARD_BACK = 'sanctum-seal';

export function useBackMaterial(slug: string | null | undefined): Material {
  void slug;
  const texture = useCardArt('cardBack', 512);
  const material = useMemo(() => new MeshBasicMaterial({ color: '#3A2F6E', toneMapped: false }), []);
  useEffect(() => {
    material.map = texture;
    material.color.set(texture ? '#FFFFFF' : '#3A2F6E');
    material.needsUpdate = true;
  }, [material, texture]);
  useEffect(() => () => material.dispose(), [material]);
  return material;
}
