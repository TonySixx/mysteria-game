/**
 * Art tint of board pieces (review R4: art is unlit, WP-RENDER's art material). The model's
 * own per-instance art material is flashed toward a colour (hits, heals, death glow) and
 * desaturated (dimmed targets, spent powers) through WP-RENDER's setters.
 */
import type { Color } from 'three';
import { setArtDesaturate, setArtFlash, type ArtMaterial } from '../../materials/artMaterial';

export function tintArt(material: ArtMaterial | null, color: Color, amount: number, desaturate: number): void {
  if (!material) return;
  setArtFlash(material, amount, color);
  setArtDesaturate(material, desaturate);
}
