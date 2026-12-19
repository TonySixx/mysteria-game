/**
 * Keyword state badges on a token (PARITY §3.1 / 73, review M4): sleeping, can't attack, attack
 * twice (and one attack left), cursed, blind, stolen. Each badge is a dark disc with a coloured
 * ring and a white glyph, so the SHAPE carries the meaning (colour-blind safe). Drawn once into a
 * small canvas atlas; every badge is a quad of one shared material.
 */
import { CanvasTexture, LinearFilter, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, type BufferGeometry } from 'three';
import type { UnitState } from '../../../domain/snapshot';

export type KeywordIcon = 'sleeping' | 'cannotAttack' | 'attackTwice' | 'attackOnceMore' | 'cursed' | 'blind' | 'stolen';

const ORDER: readonly KeywordIcon[] = ['sleeping', 'cannotAttack', 'attackTwice', 'attackOnceMore', 'cursed', 'blind', 'stolen'];
const RING: Record<KeywordIcon, string> = {
  sleeping: '#8FB8FF',
  cannotAttack: '#B9B2C8',
  attackTwice: '#FFB547',
  attackOnceMore: '#FFB547',
  cursed: '#B65BFF',
  blind: '#9AA3B5',
  stolen: '#5CE0C8',
};
const COLS = 4;
const ROWS = 2;
const CELL = 128;

/** Badges a unit shows, in display order. */
export function keywordIcons(unit: UnitState): KeywordIcon[] {
  const out: KeywordIcon[] = [];
  const f = unit.flags;
  if (f.cannotAttack) out.push('cannotAttack');
  else if (unit.sleeping) out.push('sleeping');
  if (f.attackTwice && !f.cannotAttack) {
    if (unit.attacksMade === 0) out.push('attackTwice');
    else if (unit.attacksMade === 1) out.push('attackOnceMore');
  }
  if (f.cursed) out.push('cursed');
  if (f.blind) out.push('blind');
  if (f.returnsInTurns !== undefined) out.push('stolen');
  return out;
}

let material: MeshBasicMaterial | null = null;
const geometries = new Map<KeywordIcon, BufferGeometry>();

/** The shared badge material (atlas texture; empty in environments without a 2D canvas). */
export function keywordMaterial(): MeshBasicMaterial {
  if (material) return material;
  material = new MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false });
  const texture = drawAtlas();
  if (texture) material.map = texture;
  else material.visible = false;
  return material;
}

/** Flat quad (lies in XZ, faces +Y) showing one badge of the atlas. */
export function keywordGeometry(icon: KeywordIcon): BufferGeometry {
  let g = geometries.get(icon);
  if (!g) {
    g = new PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    const i = ORDER.indexOf(icon);
    const u0 = (i % COLS) / COLS;
    const v0 = 1 - (Math.floor(i / COLS) + 1) / ROWS;
    const uv = g.getAttribute('uv');
    for (let k = 0; k < uv.count; k += 1) uv.setXY(k, u0 + uv.getX(k) / COLS, v0 + uv.getY(k) / ROWS);
    geometries.set(icon, g);
  }
  return g;
}

function drawAtlas(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = CELL * COLS;
  canvas.height = CELL * ROWS;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    ctx = null;
  }
  if (!ctx) return null;
  ORDER.forEach((icon, i) => {
    const cx = (i % COLS) * CELL + CELL / 2;
    const cy = Math.floor(i / COLS) * CELL + CELL / 2;
    drawBadge(ctx, icon, cx, cy);
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.anisotropy = 4;
  return texture;
}

function drawBadge(ctx: CanvasRenderingContext2D, icon: KeywordIcon, cx: number, cy: number): void {
  const r = CELL * 0.44;
  ctx.save();
  // Dark disc, coloured ring, dark outer edge (reads on any art and on the board).
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#1A1240';
  ctx.fill();
  ctx.lineWidth = CELL * 0.07;
  ctx.strokeStyle = RING[icon];
  ctx.beginPath();
  ctx.arc(cx, cy, r - CELL * 0.05, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const s = CELL * 0.26;
  switch (icon) {
    case 'sleeping':
      ctx.font = `bold ${Math.round(CELL * 0.36)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Z', cx - s * 0.35, cy + s * 0.25);
      ctx.font = `bold ${Math.round(CELL * 0.24)}px sans-serif`;
      ctx.fillText('z', cx + s * 0.55, cy - s * 0.4);
      break;
    case 'cannotAttack':
      sword(ctx, cx, cy, s);
      ctx.strokeStyle = '#FF5A6B';
      ctx.lineWidth = CELL * 0.08;
      ctx.beginPath();
      ctx.moveTo(cx - s, cy + s);
      ctx.lineTo(cx + s, cy - s);
      ctx.stroke();
      break;
    case 'attackTwice':
    case 'attackOnceMore': {
      // Two blade pips: both solid = two attacks left, one hollow = one left.
      for (const [dx, solid] of [
        [-0.42, true],
        [0.42, icon === 'attackTwice'],
      ] as const) {
        ctx.save();
        ctx.translate(cx + dx * s, cy);
        ctx.beginPath();
        ctx.moveTo(0, -s * 0.95);
        ctx.lineTo(s * 0.3, -s * 0.2);
        ctx.lineTo(s * 0.12, s * 0.95);
        ctx.lineTo(-s * 0.12, s * 0.95);
        ctx.lineTo(-s * 0.3, -s * 0.2);
        ctx.closePath();
        ctx.lineWidth = CELL * 0.045;
        if (solid) ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      break;
    }
    case 'cursed': {
      // Skull: dome, jaw, two hollow eyes.
      ctx.beginPath();
      ctx.arc(cx, cy - s * 0.15, s * 0.75, Math.PI * 0.85, Math.PI * 2.15);
      ctx.lineTo(cx + s * 0.4, cy + s * 0.85);
      ctx.lineTo(cx - s * 0.4, cy + s * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#1A1240';
      for (const sx of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(cx + sx * s * 0.3, cy - s * 0.1, s * 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'blind': {
      // Eye with a slash.
      ctx.lineWidth = CELL * 0.055;
      ctx.beginPath();
      ctx.moveTo(cx - s, cy);
      ctx.quadraticCurveTo(cx, cy - s * 0.95, cx + s, cy);
      ctx.quadraticCurveTo(cx, cy + s * 0.95, cx - s, cy);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, s * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = CELL * 0.075;
      ctx.strokeStyle = '#1A1240';
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.95, cy + s * 0.85);
      ctx.lineTo(cx + s * 0.95, cy - s * 0.85);
      ctx.stroke();
      ctx.lineWidth = CELL * 0.045;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();
      break;
    }
    case 'stolen': {
      // Two interlocked chain links.
      ctx.lineWidth = CELL * 0.06;
      for (const d of [-1, 1]) {
        ctx.save();
        ctx.translate(cx + d * s * 0.38, cy - d * s * 0.38);
        ctx.rotate(-Math.PI / 4);
        ctx.beginPath();
        ctx.ellipse(0, 0, s * 0.62, s * 0.32, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      break;
    }
  }
  ctx.restore();
}

function sword(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-Math.PI / 4);
  ctx.beginPath();
  ctx.moveTo(0, -s * 1.05);
  ctx.lineTo(s * 0.16, -s * 0.75);
  ctx.lineTo(s * 0.16, s * 0.35);
  ctx.lineTo(-s * 0.16, s * 0.35);
  ctx.lineTo(-s * 0.16, -s * 0.75);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(-s * 0.45, s * 0.35, s * 0.9, s * 0.14);
  ctx.fillRect(-s * 0.09, s * 0.49, s * 0.18, s * 0.42);
  ctx.restore();
}
