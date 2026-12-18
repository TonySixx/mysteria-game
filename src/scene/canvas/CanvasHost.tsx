import { Canvas } from '@react-three/fiber';
import { useEffect, useState, type ReactNode } from 'react';
import { ACESFilmicToneMapping, SRGBColorSpace } from 'three';
import { log } from '../../core/log';
import { useQuality } from '../../quality/qualityStore';
import { cardArtCache } from '../textures/useCardArt';
import styles from './CanvasHost.module.css';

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
 */
export function CanvasHost({ children, lostFallback }: CanvasHostProps) {
  const dpr = useQuality((s) => s.settings.dpr);
  const refresh = useQuality((s) => s.refresh);
  const [epoch, setEpoch] = useState(0);
  const [lost, setLost] = useState(false);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return (
    <div className={styles.host}>
      <Canvas
        key={epoch}
        dpr={dpr}
        gl={{ antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false }}
        camera={{ fov: 34, near: 0.5, far: 200, position: [0, 18, 12] }}
        onCreated={({ gl }) => {
          gl.outputColorSpace = SRGBColorSpace;
          gl.toneMapping = ACESFilmicToneMapping;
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
