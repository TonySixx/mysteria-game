import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Float, OrbitControls, useGLTF } from '@react-three/drei';
import { Bloom, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing';
import type { Mesh, Object3D } from 'three';
import gemUrl from '../../assets/models/sandbox-gem.glb';
import { useSandboxStore } from './sandboxStore';

function countMeshes(root: Object3D): number {
  let count = 0;
  root.traverse((child) => {
    if ((child as Mesh).isMesh) count += 1;
  });
  return count;
}

/** GLB exported by tools/blender/make_sandbox_gem.py (emissive crystal on a pedestal). */
function Gem() {
  const { scene } = useGLTF(gemUrl);
  const setGlbMeshCount = useSandboxStore((s) => s.setGlbMeshCount);

  useEffect(() => {
    setGlbMeshCount(countMeshes(scene));
  }, [scene, setGlbMeshCount]);

  return (
    <Float speed={2} rotationIntensity={0.25} floatIntensity={0.4}>
      <primitive object={scene} />
    </Float>
  );
}

/** Plain lit mesh driven by useFrame. */
function SpinningKnot() {
  const ref = useRef<Mesh>(null);

  useFrame((_, delta) => {
    if (ref.current) ref.current.rotation.y += delta * 0.6;
  });

  return (
    <mesh ref={ref} position={[-1.5, 0.85, -0.2]} castShadow>
      <torusKnotGeometry args={[0.32, 0.11, 160, 24]} />
      <meshStandardMaterial color="#e3a548" roughness={0.35} metalness={0.6} />
    </mesh>
  );
}

function RendererProbe() {
  const gl = useThree((s) => s.gl);
  const setRenderer = useSandboxStore((s) => s.setRenderer);

  useEffect(() => {
    setRenderer(gl.capabilities.isWebGL2 ? 'WebGL2' : 'WebGL1');
  }, [gl, setRenderer]);

  return null;
}

export function SandboxScene() {
  return (
    <>
      <color attach="background" args={['#1a110b']} />
      <hemisphereLight args={['#ffe2b8', '#2a1a10', 0.7]} />
      <directionalLight position={[3, 5, 2]} intensity={2.4} castShadow shadow-mapSize={[1024, 1024]} />

      <Gem />
      <SpinningKnot />
      <ContactShadows position={[0, 0, 0]} opacity={0.6} scale={8} blur={2.4} far={3} />
      <OrbitControls makeDefault target={[0, 0.7, 0]} enableDamping minDistance={2} maxDistance={9} />
      <RendererProbe />

      <EffectComposer>
        <Bloom mipmapBlur intensity={1.1} luminanceThreshold={0.9} luminanceSmoothing={0.2} />
        <Vignette offset={0.25} darkness={0.7} />
        <ToneMapping />
      </EffectComposer>
    </>
  );
}

useGLTF.preload(gemUrl);
