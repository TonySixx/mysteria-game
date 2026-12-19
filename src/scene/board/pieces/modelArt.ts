import { useEffect } from 'react';
import type { BufferGeometry, Texture } from 'three';
import type { ModelInstance } from '../../assets/useModel';
import { setArtTexture, type ArtMaterial } from '../../materials/artMaterial';

/**
 * TEMPORARY (wp/board only, do not deliver): glTF art UVs start at the image's top-left while
 * the card-art cache uploads with three's default flipY, so art shows upside-down. WP-RENDER
 * fixes the orientation centrally; until then the art windows get a v-flipped copy of their
 * geometry (one per GLB geometry, shared). Set to false / delete when their fix lands.
 */
const FLIP_ART_UV = true;

const flipped = new WeakMap<BufferGeometry, BufferGeometry>();
const isFlipped = new WeakSet<BufferGeometry>();

function flipV(geometry: BufferGeometry): BufferGeometry {
  if (isFlipped.has(geometry)) return geometry;
  let out = flipped.get(geometry);
  if (!out) {
    out = geometry.clone();
    const uv = out.getAttribute('uv');
    if (uv) {
      for (let i = 0; i < uv.count; i += 1) uv.setY(i, 1 - uv.getY(i));
      uv.needsUpdate = true;
    }
    flipped.set(geometry, out);
    isFlipped.add(out);
  }
  return out;
}

/** Puts `texture` into the model's art window(s); returns nothing (read `model.art`). */
function showArt(model: ModelInstance, texture: Texture | null): void {
  for (const mesh of model.art) {
    if (FLIP_ART_UV) mesh.geometry = flipV(mesh.geometry);
    setArtTexture(mesh.material, texture);
  }
}

/** The model's first art material (per instance; safe to flash / desaturate). */
export function artOf(model: ModelInstance): ArtMaterial | null {
  return model.art[0]?.material ?? null;
}

/** Shows `texture` in the model's art window (placeholder colour while it loads). */
export function useModelArt(model: ModelInstance, texture: Texture | null): void {
  useEffect(() => showArt(model, texture), [model, texture]);
}
