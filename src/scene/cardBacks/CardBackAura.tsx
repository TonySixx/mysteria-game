import { useEffect, useMemo, useState } from 'react';
import { PlaneGeometry, type ShaderMaterial } from 'three';
import { CARD } from '../layout/dimensions';
import type { CardBackRef } from './catalog';
import { AURA_MARGIN, retainAuraMaterial } from './cardBackMaterial';
import { getCardBack } from './registry';
import { useCardBackMode } from './useCardBackMaterial';

let geometry: PlaneGeometry | null = null;

function auraGeometry(): PlaneGeometry {
  geometry ??= new PlaneGeometry(CARD.width + AURA_MARGIN * 2, CARD.height + AURA_MARGIN * 2);
  return geometry;
}

export interface CardBackAuraProps {
  slug: CardBackRef;
  /**
   * Where the card's back face looks, in the parent's space: `-z` for card GLBs (front +Z, back
   * −Z; default; parent = the card's centre), `+y` for the top card of the deck pile
   * (`deck__back` faces up, top toward −Z; parent = a group at the top face's centre).
   */
  facing?: '-z' | '+y';
  /** Draw order (additive, no depth write); default = the camera-space hand band (80). */
  renderOrder?: number;
  /** Hide without unmounting. */
  visible?: boolean;
}

/**
 * Legendary aura (glow, light tongues, orbiting sparkles around the card outline). Mount it as
 * a child of the card, next to the back-face mesh. Renders nothing for designs without an aura
 * and on the low tier (ARCHITECTURE §8: legendary effects off on low).
 */
export function CardBackAura({ slug, facing = '-z', renderOrder = 80, visible = true }: CardBackAuraProps) {
  const def = getCardBack(slug);
  const mode = useCardBackMode();
  const [material, setMaterial] = useState<ShaderMaterial | null>(null);

  useEffect(() => {
    const handle = retainAuraMaterial(def, mode);
    setMaterial(handle?.material ?? null);
    return () => {
      handle?.release();
      setMaterial(null);
    };
  }, [def, mode]);

  const transform = useMemo(() => {
    const inset = CARD.thickness / 2 - 0.002;
    return facing === '+y'
      ? { position: [0, -0.002, 0] as const, rotation: [-Math.PI / 2, 0, 0] as const }
      : { position: [0, 0, -inset] as const, rotation: [0, Math.PI, 0] as const };
  }, [facing]);

  if (!material || !visible) return null;
  return (
    <mesh
      geometry={auraGeometry()}
      material={material}
      position={transform.position}
      rotation={transform.rotation}
      renderOrder={renderOrder}
      raycast={() => undefined}
    />
  );
}
