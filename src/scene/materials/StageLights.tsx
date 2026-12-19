import { useFrame } from '@react-three/fiber';
import { useEffect } from 'react';
import { useSettings } from '../../settings/settingsStore';
import { applySidePalette, applyStagePreset, STAGE, STAGE_PRESETS, type StagePresetName } from './stage';

export interface StageLightsProps {
  /** Light preset: `match` (battlefield) or `showcase` (menu, pack altar). */
  preset?: StagePresetName;
  /** Ley-line brightness [self, opponent] (the active side brightens on its turn). */
  leyLevel?: readonly [number, number];
}

/**
 * Drives the shared stage uniforms every Arcane material reads (stage.ts): clock, drawing-buffer
 * size (outline width), the light preset and the side palette (colour-blind setting, live).
 * Mounted once by `CanvasHost`; screens may mount another with a different preset (last wins).
 */
export function StageLights({ preset = 'match', leyLevel }: StageLightsProps) {
  const colorBlind = useSettings((s) => s.colorBlind);
  useEffect(() => applySidePalette(colorBlind), [colorBlind]);
  useEffect(() => applyStagePreset(STAGE_PRESETS[preset]), [preset]);
  const leySelf = leyLevel?.[0] ?? 1;
  const leyOpponent = leyLevel?.[1] ?? 1;
  useEffect(() => {
    STAGE.uLeyLevel.value.set(leySelf, leyOpponent);
  }, [leySelf, leyOpponent]);

  useFrame((state, dt) => {
    // Wrap the clock so float precision never degrades the pulses in long sessions.
    STAGE.uTime.value = (STAGE.uTime.value + Math.min(dt, 0.1)) % 3600;
    state.gl.getDrawingBufferSize(STAGE.uResolution.value);
  });
  return null;
}
