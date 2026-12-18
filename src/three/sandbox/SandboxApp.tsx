import { Suspense } from 'react';
import { Canvas } from '@react-three/fiber';
import { SandboxHud } from './SandboxHud';
import { SandboxScene } from './SandboxScene';
import { useSandboxStore } from './sandboxStore';

/**
 * Dev-only pipeline check, opened with `/?sandbox=3d` (see src/index.jsx).
 * Proves R3F + drei + postprocessing + GLB loading + TypeScript work in dev and in a production build.
 */
export default function SandboxApp() {
  const glbMeshCount = useSandboxStore((s) => s.glbMeshCount);
  const renderer = useSandboxStore((s) => s.renderer);

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#1a110b' }}>
      <Canvas shadows="percentage" dpr={[1, 2]} camera={{ position: [2.4, 1.8, 3.6], fov: 42 }} gl={{ antialias: false }}>
        <Suspense fallback={null}>
          <SandboxScene />
        </Suspense>
      </Canvas>
      <SandboxHud glbMeshCount={glbMeshCount} renderer={renderer} />
    </div>
  );
}
