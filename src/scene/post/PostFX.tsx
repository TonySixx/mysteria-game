import { useThree } from '@react-three/fiber';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import { EffectPass, SMAAEffect } from 'postprocessing';
import { useEffect, useMemo } from 'react';
import { HalfFloatType } from 'three';
import { useQuality } from '../../quality/qualityStore';
import { ArcaneGradeEffect } from './ArcaneGrade';
import { BLOOM, VIGNETTE } from './postSettings';

/**
 * Post-processing of the ONE canvas (ARCHITECTURE §6.7), mounted by `CanvasHost`:
 * - medium/high: HalfFloat composer without MSAA → [mipmap bloom + Arcane grade (tone curve except
 *   card art, vignette)] in one pass (the grade needs the scene alpha = art marker) → SMAA in its
 *   own pass on the graded LDR image (SMAA samples its input buffer, so it must not share a pass).
 *   The composer sets `NoToneMapping` on the renderer while mounted; the grade applies the curve.
 * - low: no composer. The renderer applies the same curve (`CustomToneMapping`), the context is
 *   multisampled, and glow cards (`createGlowMaterial`, `useBloomActive() === false`) stand in
 *   for bloom.
 */
export function PostFX() {
  const settings = useQuality((s) => s.settings);
  if (!settings.bloom) return null;
  return <Composer levels={settings.bloomLevels} vignette={settings.vignette ? VIGNETTE : 0} smaa={settings.antialias === 'smaa'} />;
}

function Composer({ levels, vignette, smaa }: { levels: number; vignette: number; smaa: boolean }) {
  const camera = useThree((s) => s.camera);
  const grade = useMemo(() => new ArcaneGradeEffect({ vignette }), [vignette]);
  const smaaPass = useMemo(() => (smaa ? new EffectPass(camera, new SMAAEffect()) : null), [camera, smaa]);
  useEffect(() => () => grade.dispose(), [grade]);
  useEffect(() => () => smaaPass?.dispose(), [smaaPass]);

  return (
    <EffectComposer multisampling={0} frameBufferType={HalfFloatType} enableNormalPass={false}>
      <Bloom
        mipmapBlur
        luminanceThreshold={BLOOM.threshold}
        luminanceSmoothing={BLOOM.smoothing}
        intensity={BLOOM.intensity}
        radius={BLOOM.radius}
        levels={levels}
      />
      <primitive object={grade} />
      {smaaPass ? <primitive object={smaaPass} /> : <></>}
    </EffectComposer>
  );
}
