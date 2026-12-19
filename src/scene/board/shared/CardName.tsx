import { useCallback } from 'react';
import type { Object3D } from 'three';
import { GameText } from '../../text/GameText';
import { FONT_SIZE, ribbonScale, ribbonText } from './cardNameFit';

interface Synced extends Object3D {
  textRenderInfo?: { blockBounds: ArrayLike<number> } | null;
}

/**
 * A card's name on its ribbon: always ONE line, centred, shrunk to the ribbon's width once laid out
 * (down to `FLOOR`, then cut with an ellipsis). Hand cards, the lifted card and played-card flights.
 */
export function CardName({ name, position, renderOrder }: { name: string; position: [number, number, number]; renderOrder: number }) {
  const fit = useCallback((text: Synced) => {
    const b = text.textRenderInfo?.blockBounds;
    if (!b) return;
    const k = ribbonScale(b[2] - b[0]);
    text.scale.set(k, k, 1);
  }, []);
  return (
    <GameText font="body" position={position} fontSize={FONT_SIZE} whiteSpace="nowrap" textAlign="center" anchorX="center" anchorY="middle" renderOrder={renderOrder} onSync={fit}>
      {ribbonText(name)}
    </GameText>
  );
}
