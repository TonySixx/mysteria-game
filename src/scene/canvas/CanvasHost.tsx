import { Canvas } from '@react-three/fiber';
import { useState, type ReactNode } from 'react';
import { CustomToneMapping, SRGBColorSpace } from 'three';
import { log } from '../../core/log';
import { useQuality } from '../../quality/qualityStore';
import { StageLights } from '../materials/StageLights';
import { installToneCurve } from '../post/toneCurve';
import { cardArtCache } from '../textures/useCardArt';
import { preferredTierSettings, useQualitySync } from './useQualitySync';
import styles from './CanvasHost.module.css';

// Before any program compiles: `CustomToneMapping` = the Arcane curve (post/toneCurve.ts).
installToneCurve();

export interface CanvasHostProps {
  children: ReactNode;
  /** Rendered over the canvas while WebGL is being restored. */
  lostFallback?: ReactNode;
}

/**
 * The ONE WebGL canvas of the 2.0 app (ARCHITECTURE.md §6.2). Lazy-loaded with the 3D chunk;
 * screens swap scene content inside it instead of creating canvases. No real-time shadows
 * (blob shadows are geometry), no third-party fetches. On context loss the canvas is
 * remounted (new `epoch`) once the browser restores the context; GPU caches are dropped.
 *
 * Colour pipeline: linear HDR scene → Arcane tone curve (identity up to 0.88) → sRGB. The
 * context is multisampled only when the tier renders without a composer (`antialias: 'msaa'`);
 * with post-processing the composer does SMAA.
 */
export function CanvasHost({ children, lostFallback }: CanvasHostProps) {
  useQualitySync();
  const dpr = useQuality((s) => s.settings.dpr);
  const [epoch, setEpoch] = useState(0);
  const [lost, setLost] = useState(false);
  // Context attributes are fixed at creation: the tier in effect when the host mounts decides
  // whether the context is multisampled (a later tier change keeps the context).
  const [msaa] = useState(() => preferredTierSettings().antialias === 'msaa');

  return (
    <div className={styles.host}>
      <Canvas
        key={epoch}
        dpr={dpr}
        gl={{ antialias: msaa, powerPreference: 'high-performance', alpha: false, stencil: false }}
        camera={{ fov: 30, near: 0.5, far: 200, position: [0, 18, 12] }}
        onCreated={({ gl }) => {
          gl.outputColorSpace = SRGBColorSpace;
          gl.toneMapping = CustomToneMapping;
          gl.toneMappingExposure = 1;
          const canvas = gl.domElement;
          const onLost = (event: Event) => {
            event.preventDefault(); // allow the browser to restore the context
            log.warn('gl', 'WebGL context lost');
            setLost(true);
          };
          const onRestored = () => {
            cardArtCache().disposeAll();
            setLost(false);
            setEpoch((e) => e + 1);
          };
          canvas.addEventListener('webglcontextlost', onLost);
          canvas.addEventListener('webglcontextrestored', onRestored);
        }}
      >
        <StageLights />
        {children}
      </Canvas>
      {lost && (
        <div className={styles.lost} role="status">
          {lostFallback ?? 'Restoring graphics…'}
        </div>
      )}
    </div>
  );
}
