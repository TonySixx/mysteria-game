/**
 * Public API of the material system (WP-RENDER). Slot names and rules: `slots.ts` + README.md.
 */
export { createArcaneMaterial, isArcaneMaterial, sideIndex, DEFAULT_BAND_EDGES } from './arcaneMaterial';
export type { ArcaneFamily, ArcaneMaterial, ArcaneOptions, ArcaneUniforms } from './arcaneMaterial';
export {
  createArtMaterial,
  isArtMaterial,
  setArtDesaturate,
  setArtFlash,
  setArtFocus,
  setArtTexture,
  DEFAULT_FOCUS,
} from './artMaterial';
export type { ArtFocus, ArtMaterial, ArtMaterialOptions, ArtShape } from './artMaterial';
export { createGlowMaterial, createShadowMaterial, radialTexture } from './glow';
export {
  attachOutline,
  createOutlineMaterial,
  makeOutlineHull,
  setOutlinesVisible,
  smoothNormalsGeometry,
  OUTLINE_MAX_PX,
  OUTLINE_MIN_PX,
  OUTLINE_SUFFIX,
  OUTLINE_TAG,
  OUTLINE_THICKNESS,
} from './outline';
export { linear, rarityColor, rarityRamp, ratio, sideColor, RAMPS } from './palette';
export type { Ramp } from './palette';
export {
  applySlotMaterials,
  clearSlotMaterials,
  endTurnCrystalMaterial,
  manaCrystalMaterial,
  materialForSlot,
  slotMaterialCount,
  type EndTurnCrystalState,
  type ManaCrystalState,
} from './slotMaterials';
export type { ApplySlotOptions, PreparedParts, SlotMaterialOptions } from './slotMaterials';
export * from './slots';
export { applySidePalette, applyStagePreset, STAGE, STAGE_PRESETS } from './stage';
export type { StagePreset, StagePresetName } from './stage';
export { StageLights } from './StageLights';
export type { StageLightsProps } from './StageLights';
export { createToonMaterial, toonGradient } from './toon';
export type { ToonOptions } from './toon';
