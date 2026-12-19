import { Canvas } from '@react-three/fiber';
import { useMemo, useState, type ReactNode } from 'react';
import { CustomToneMapping, SRGBColorSpace } from 'three';
import { log } from '../../core/log';
import { useQuality } from '../../quality/qualityStore';
import { useSettings } from '../../settings/settingsStore';
import { StageLights } from '../materials/StageLights';
import { PostFX } from '../post/PostFX';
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
  /**
   * Stop rendering (`frameloop: 'never'`) while an opaque screen covers the canvas. The scene,
   * GPU resources and the context stay; frames resume when it turns false.
   */
  paused?: boolean;
  /**
   * Mount the shared post-processing (`PostFX`: bloom, Arcane grade, SMAA on medium/high).
   * Default true; false only for a dev tool that brings its own composer.
   */
  post?: boolean;
}

/**
 * The ONE WebGL canvas of the 2.0 app (ARCHITECTURE.md §6.2). Lazy-loaded with the 3D chunk;
 * screens swap scene content inside it instead of creating canvases. No real-time shadows
 * (blob shadows are geometry), no third-party fetches. On context loss the canvas is
 * remounted (new `epoch`) once the browser restores the context; GPU caches are dropped.
 *
 * Colour pipeline: linear HDR scene → Arcane tone curve (identity up to 0.88) → sRGB. The
 * context is multisampled only when the tier renders without a composer (`antialias: 'msaa'`,
 * low); with post-processing (`PostFX`) the composer does SMAA. Context attributes are fixed at
 * creation, so changing the quality setting to or from low recreates the canvas.
 */
export function CanvasHost({ children, lostFallback, paused = false, post = true }: CanvasHostProps) {
  useQualitySync();
  const dpr = useQuality((s) => s.settings.dpr);
  const [epoch, setEpoch] = useState(0);
  const [lost, setLost] = useState(false);
  // From the settings directly (pure), so the first context already has the right attributes.
  const quality = useSettings((s) => s.quality);
  const autoTierFloor = useSettings((s) => s.autoTierFloor);
  const msaa = useMemo(() => preferredTierSettings({ quality, autoTierFloor }).antialias === 'msaa', [quality, autoTierFloor]);

  return (
    <div className={styles.host}>
      <Canvas
        key={`${epoch}:${msaa ? 'msaa' : 'post'}`}
        frameloop={paused ? 'never' : 'always'}
        dpr={dpr}
        gl={{ antialias: msaa, powerPreference: 'high-performance', alpha: false, stencil: false }}
        camera={{ fov: 30, near: 0.5, far: 200, position: [0, 18, 12] }}
        onCreated={({ gl }) => {
          gl.outputColorSpace = SRGBColorSpace;
          gl.toneMapping = CustomToneMapping;
          gl.toneMappingExposure = 1;
          const canvas = gl.domElement;
          const onLost = (event: Event) => {
            // R3F forces a context loss on the canvas it unmounts (epoch / tier remount): ignore.
            if (!canvas.isConnected) return;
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
        {post && <PostFX />}
      </Canvas>
      {lost && (
        <div className={styles.lost} role="status">
          {lostFallback ?? 'Restoring graphics…'}
        </div>
      )}
    </div>
  );
}
