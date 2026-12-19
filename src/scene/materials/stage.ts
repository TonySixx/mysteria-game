/**
 * The stage light rig shared by every Arcane material (style bible §1.3), as uniforms rather
 * than three.js lights: one warm key from the upper front, a low violet hemisphere fill, a teal
 * rim from the player's side and a magenta rim from the opponent's side, plus the clock that
 * drives emissive pulses and ley-line flow. All materials reference the SAME uniform objects,
 * so changing a value here updates the whole scene without recompiling anything.
 *
 * `<StageLights>` writes these every frame (time, resolution) and on preset/palette changes.
 */
import { Color, Vector2, Vector3 } from 'three';
import { COLORS } from '../../ui/tokens';
import { sideColor } from './palette';

export interface StagePreset {
  /** Direction TOWARD the key light, world space (normalised on apply). */
  keyDir: [number, number, number];
  keyColor: string;
  /** Key brightness multiplier (1 = nominal: the lit band shows the palette colour). */
  keyIntensity: number;
  fillSky: string;
  fillGround: string;
  /** Fill strength added on top of the ramp (0..0.3). */
  fill: number;
  /** Stage rim strength on environment surfaces (teal from +Z, magenta from −Z). */
  stageRim: number;
}

export const STAGE_PRESETS = {
  /** In-match battlefield (reference: battlefield.png). */
  match: {
    keyDir: [-0.42, 1.0, 0.62],
    keyColor: '#FFF6E8',
    keyIntensity: 1,
    fillSky: COLORS.astralViolet,
    fillGround: COLORS.voidIndigo,
    fill: 0.14,
    stageRim: 0.55,
  },
  /** Menu sanctum and pack altar: lower, more frontal key, stronger rims. */
  showcase: {
    keyDir: [-0.5, 0.8, 0.9],
    keyColor: '#FFF2E0',
    keyIntensity: 1.05,
    fillSky: COLORS.astralViolet,
    fillGround: COLORS.voidIndigo,
    fill: 0.18,
    stageRim: 0.8,
  },
} as const satisfies Record<string, StagePreset>;

export type StagePresetName = keyof typeof STAGE_PRESETS;

/** Shared uniform objects. Never replace them, only mutate `.value`. */
export const STAGE = {
  uTime: { value: 0 },
  /** Drawing-buffer size in px (outline width, screen-space effects). */
  uResolution: { value: new Vector2(1920, 1080) },
  uKeyDir: { value: new Vector3(-0.42, 1.0, 0.62).normalize() },
  uKeyColor: { value: new Color('#FFF6E8') },
  uFillSky: { value: new Color(COLORS.astralViolet) },
  uFillGround: { value: new Color(COLORS.voidIndigo) },
  uFill: { value: 0.14 },
  uStageRim: { value: 0.55 },
  /** World direction toward each side's rim light. */
  uRimDirSelf: { value: new Vector3(0, 0.35, 1).normalize() },
  uRimDirOpponent: { value: new Vector3(0, 0.35, -1).normalize() },
  /** Owner colours [self, opponent] (colour-blind aware). */
  uSideColors: { value: [new Color(sideColor('self')), new Color(sideColor('opponent'))] },
  /** Ley-line brightness per side [self, opponent]; the active side brightens on its turn. */
  uLeyLevel: { value: new Vector2(1, 1) },
};

export function applyStagePreset(preset: StagePreset): void {
  STAGE.uKeyDir.value.set(...preset.keyDir).normalize();
  STAGE.uKeyColor.value.set(preset.keyColor).multiplyScalar(preset.keyIntensity);
  STAGE.uFillSky.value.set(preset.fillSky);
  STAGE.uFillGround.value.set(preset.fillGround);
  STAGE.uFill.value = preset.fill;
  STAGE.uStageRim.value = preset.stageRim;
}

export function applySidePalette(colorBlind: boolean): void {
  STAGE.uSideColors.value[0].set(sideColor('self', colorBlind));
  STAGE.uSideColors.value[1].set(sideColor('opponent', colorBlind));
}
