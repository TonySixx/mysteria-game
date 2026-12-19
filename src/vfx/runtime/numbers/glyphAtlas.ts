import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, UnsignedByteType } from 'three';
import lilitaOneUrl from '../../../assets/fonts/lilita-one/LilitaOne-Regular.ttf?url';
import { coverageToSdf } from './sdf';

/**
 * Glyphs of the number atlas, in atlas order. `-` is drawn as a comic bar (the font's hyphen is
 * thin and low), `@` is a skull (fatigue), `M I S` spell "MISS".
 */
export const NUMBER_GLYPHS = '0123456789+-MIS@';
export const NUMBER_GRID = { columns: 4, rows: 4 } as const;
const CELL = 128;
const FONT_PX = 104;
const SPREAD = 14;
/** Digit height as a fraction of a cell (cap height of Lilita One at FONT_PX). */
export const DIGIT_HEIGHT_IN_CELLS = 0.58;

export interface GlyphAtlas {
  texture: DataTexture;
  /** Advance per glyph in cell units (one quad = one cell). */
  advance: Float32Array;
  ready: boolean;
}

let shared: GlyphAtlas | null = null;
const FAMILY = 'MysteriaVfxNumbers';

/**
 * SDF atlas of the number glyphs, rendered at runtime from the self-hosted Lilita One font
 * (canvas 2D + exact EDT). Until the font has loaded the texture is empty (numbers stay
 * hidden for those frames) and advances are estimates.
 */
export function glyphAtlas(): GlyphAtlas {
  if (shared) return shared;
  const w = CELL * NUMBER_GRID.columns;
  const h = CELL * NUMBER_GRID.rows;
  const texture = new DataTexture(new Uint8Array(w * h), w, h, RedFormat, UnsignedByteType);
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  const advance = new Float32Array(NUMBER_GLYPHS.length).fill(0.5);
  const atlas: GlyphAtlas = { texture, advance, ready: false };
  shared = atlas;
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return atlas;
  const face = new FontFace(FAMILY, `url(${lilitaOneUrl})`);
  face
    .load()
    .then((loaded) => {
      document.fonts.add(loaded);
      build(atlas, w, h);
    })
    .catch(() => build(atlas, w, h));
  return atlas;
}

/** A chunky comic skull (fatigue damage), `size` ≈ the digit height. */
function drawSkull(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number): void {
  const r = size * 0.5;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.12, r, Math.PI * 0.82, Math.PI * 2.18);
  ctx.lineTo(cx + r * 0.55, cy + r * 0.95);
  ctx.lineTo(cx - r * 0.55, cy + r * 0.95);
  ctx.closePath();
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  for (const sx of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + sx * r * 0.4, cy - r * 0.05, r * 0.27, r * 0.31, sx * 0.25, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(cx, cy + r * 0.3);
  ctx.lineTo(cx - r * 0.13, cy + r * 0.55);
  ctx.lineTo(cx + r * 0.13, cy + r * 0.55);
  ctx.closePath();
  ctx.fill();
  for (const tx of [-0.27, 0, 0.27]) ctx.fillRect(cx + tx * r - r * 0.035, cy + r * 0.72, r * 0.07, r * 0.26);
  ctx.restore();
}

function build(atlas: GlyphAtlas, w: number, h: number): void {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  ctx.fillStyle = '#fff';
  ctx.font = `${FONT_PX}px ${FAMILY}, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const zero = ctx.measureText('0');
  const capHeight = zero.actualBoundingBoxAscent || FONT_PX * 0.72;
  for (let i = 0; i < NUMBER_GLYPHS.length; i += 1) {
    const ch = NUMBER_GLYPHS[i];
    const cx = (i % NUMBER_GRID.columns) * CELL + CELL / 2;
    const cy = Math.floor(i / NUMBER_GRID.columns) * CELL + CELL / 2;
    if (ch === '@') {
      drawSkull(ctx, cx, cy, FONT_PX * 0.62);
      atlas.advance[i] = (FONT_PX * 0.7) / CELL;
    } else if (ch === '-') {
      // Chunky rounded minus bar (the font's hyphen is thin and low).
      const bw = FONT_PX * 0.46;
      const bh = FONT_PX * 0.17;
      ctx.beginPath();
      ctx.roundRect(cx - bw / 2, cy - bh / 2, bw, bh, bh * 0.35);
      ctx.fill();
      atlas.advance[i] = (bw * 1.25) / CELL;
    } else {
      ctx.fillText(ch, cx, cy + capHeight / 2);
      atlas.advance[i] = ctx.measureText(ch).width / CELL;
    }
  }
  const pixels = ctx.getImageData(0, 0, w, h).data;
  const coverage = new Float32Array(w * h);
  for (let i = 0; i < w * h; i += 1) coverage[i] = pixels[i * 4 + 3] / 255;
  const sdf = coverageToSdf(coverage, w, h, SPREAD);
  (atlas.texture.image.data as Uint8Array).set(sdf);
  atlas.texture.needsUpdate = true;
  atlas.ready = true;
}
