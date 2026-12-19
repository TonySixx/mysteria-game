import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import type { ShaderMaterial } from 'three';
import { useQuality } from '../../quality/qualityStore';
import { prefersReducedMotion, useSettings } from '../../settings/settingsStore';
import type { CardBackRef } from './catalog';
import { peekCardBackMaterial, retainCardBackMaterial, tickCardBacks, type CardBackMode } from './cardBackMaterial';
import { getCardBack } from './registry';
import type { CardBackTextureSize } from './types';

export interface UseCardBackOptions {
  /** Texture size: 512 (default; hand, opponent hand, deck) or 1024 (inspect, pack reveal). Low tier always uses 512. */
  size?: CardBackTextureSize;
  /** Freeze the animation for this mesh (e.g. cards stacked under the top card). */
  still?: boolean;
}

/** Motion mode for the current tier and settings (low tier = painting only). */
export function useCardBackMode(still = false): CardBackMode {
  const tier = useQuality((s) => s.tier);
  const reduced = prefersReducedMotion(useSettings((s) => s.reducedMotion));
  if (tier === 'low') return 'low';
  return reduced || still ? 'still' : 'full';
}

/**
 * Material for a card's back face (`card__back` / `deck__back`, slot `M_CardBack`). Accepts a
 * slug, a DB id or the server's `{ id, slug }`; unknown → Sanctum Seal. Shared between all
 * meshes showing the same back; reads quality tier and reduced motion itself.
 *
 *   const back = useCardBackMaterial(opponentBack);
 *   <mesh geometry={nodes.card__back.geometry} material={back} />
 */
export function useCardBackMaterial(ref: CardBackRef, opts: UseCardBackOptions = {}): ShaderMaterial {
  const mode = useCardBackMode(opts.still);
  const size: CardBackTextureSize = mode === 'low' ? 512 : (opts.size ?? 512);
  const slug = getCardBack(ref).slug;
  const material = useMemo(() => peekCardBackMaterial(slug, { size, mode }), [slug, size, mode]);
  useEffect(() => {
    const handle = retainCardBackMaterial(slug, { size, mode });
    return () => handle.release();
  }, [slug, size, mode]);
  useFrame((state) => {
    if (mode === 'full') tickCardBacks(state.clock.elapsedTime);
  });
  return material;
}
