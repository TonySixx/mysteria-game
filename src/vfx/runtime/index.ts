/**
 * Public surface of the VFX runtime. Scenes mount `VfxLayer` (matches) or `VfxStage` (menus,
 * pack opening, gallery); the board takes the persistent overlay materials and the aim ribbon
 * from here. Everything else under `vfx/runtime` is internal. Authoring guide: `src/vfx/README.md`.
 */
export { VfxLayer } from './VfxLayer';
export { DEFAULT_CRACK_FOR, VfxStage, type VfxStageProps } from './VfxStage';
export { VFX_LIMITS, VfxRuntime, type GhostSlot, type OverlayAction, type OverlayKind, type PlayRequest, type VfxHost, type VfxSettings, type VfxTier } from './VfxRuntime';
export { AimRibbon, type AimRibbonUniforms } from './aim/AimRibbon';
export {
  createAuraMaterial,
  createDivineShieldMaterial,
  createFrostShellMaterial,
  createSilenceMaterial,
  createStealthMaterial,
  overlayGeometry,
  type OverlayGeometryKind,
  type OverlayMaterial,
} from './persistent/overlayMaterials';
export { vfxTextures, type VfxTextures } from './textures/vfxTextures';
export { ENTITY_HIT_HEIGHT, GROUND_Y } from './core/anchors';
export { linearColor } from './core/colors';
export { SHATTER_LIFE, type ArtHandle, type ArtProvider } from './shatter/ShatterSystem';
