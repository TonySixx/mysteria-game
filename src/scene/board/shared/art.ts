/**
 * Unlit card art on board pieces (review R4): WP-RENDER's art material (circle mask, focus,
 * vignette, bevel, flash, desaturate) instead of a lit material, one instance per piece.
 */
import { useEffect, useMemo } from 'react';
import { MeshBasicMaterial, type Color, type Texture } from 'three';
import { createArtMaterial, type ArtMaterial, type ArtShape } from '../../materials/artMaterial';

/**
 * The art material for `map`; while the texture is still loading a flat placeholder colour.
 * (createArtMaterial without a map fails to compile today: its shader samples `map`, which
 * three only declares when a map is set — reported to WP-RENDER.)
 */
export function useArtMaterial(map: Texture | null, placeholder: string, shape: ArtShape = 'circle'): ArtMaterial | MeshBasicMaterial {
  const material = useMemo(
    () => (map ? createArtMaterial({ shape, map, placeholder, vignette: 0.34, bevel: 0.4 }) : new MeshBasicMaterial({ color: placeholder, toneMapped: false })),
    [map, placeholder, shape],
  );
  useEffect(() => () => material.dispose(), [material]);
  return material;
}

/** Flash the art toward `color` by `amount` (0…1) and desaturate it (dimmed, used). */
export function tintArt(material: ArtMaterial | MeshBasicMaterial, color: Color, amount: number, desaturate: number): void {
  const u = (material as Partial<ArtMaterial>).userData?.art;
  if (!u) return;
  u.uFlash.value.set(color.r, color.g, color.b, amount);
  u.uDesaturate.value = desaturate;
}
