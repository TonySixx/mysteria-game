import { useEffect } from 'react';
import type { Texture } from 'three';
import type { ModelInstance } from '../../assets/useModel';
import { setArtTexture, type ArtMaterial } from '../../materials/artMaterial';

/** Puts `texture` into the model's art window(s) (WP-RENDER's art material handles the glTF UV origin). */
function showArt(model: ModelInstance, texture: Texture | null): void {
  for (const mesh of model.art) setArtTexture(mesh.material, texture);
}

/** The model's first art material (per instance; safe to flash / desaturate). */
export function artOf(model: ModelInstance): ArtMaterial | null {
  return model.art[0]?.material ?? null;
}

/** Shows `texture` in the model's art window (placeholder colour while it loads). */
export function useModelArt(model: ModelInstance, texture: Texture | null): void {
  useEffect(() => showArt(model, texture), [model, texture]);
}
