import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { computeFraming } from '../../camera/framing';
import { rowScale, unitPosition } from '../../layout/boardLayout';
import { GEM_TEXT_RADIUS } from '../pieces/TokenSeal';
import { digitCapPx, isSmallScreen, MIN_DIGIT_PX, minTextScale, pxPerWorldUnit } from './minText';

/** The match camera at a phone in landscape (844×390 CSS px). */
function phoneCamera(): PerspectiveCamera {
  const f = computeFraming(844 / 390);
  const camera = new PerspectiveCamera(f.fov, 844 / 390, 0.1, 100);
  camera.position.set(...f.position);
  camera.lookAt(new Vector3(...f.target));
  camera.updateMatrixWorld();
  return camera;
}

describe('stat digits keep 11 px on a phone (844×390)', () => {
  it('measures own/opponent × 1/2 digits × row scale 1 / 0.92 / 0.85 and lifts every one to the floor', () => {
    const camera = phoneCamera();
    expect(isSmallScreen(844, 390)).toBe(true);
    const rows: string[] = [];
    for (const side of ['self', 'opponent'] as const) {
      for (const count of [5, 6, 7]) {
        const scale = rowScale(count);
        // Attack gem of the outermost token (farthest from the camera axis), gem anchor ≈ (−0.48, 0.28, 0.5).
        const [x, , z] = unitPosition(side, 0, count);
        const gem = new Vector3(x - 0.48 * scale, 0.28 * scale, z + 0.5 * scale);
        const ppu = pxPerWorldUnit(camera, 390, gem);
        for (const digits of [1, 2]) {
          const font = GEM_TEXT_RADIUS * (digits > 1 ? 1.32 : 1.5) * scale;
          const raw = digitCapPx(font, ppu);
          const k = minTextScale(font, ppu);
          const after = digitCapPx(font * k, ppu);
          rows.push(`${side.padEnd(8)} scale ${scale.toFixed(2)} ${digits} digit(s): ${raw.toFixed(1)} px → ${after.toFixed(1)} px (×${k.toFixed(2)})`);
          expect(after).toBeGreaterThanOrEqual(MIN_DIGIT_PX - 1e-6);
        }
      }
    }
    console.info(`[minText] 844×390 digit cap heights\n${rows.join('\n')}`);
  });

  it('leaves big screens alone', () => {
    expect(minTextScale(0.3, 80)).toBe(1);
    expect(isSmallScreen(1920, 1080)).toBe(false);
  });
});
