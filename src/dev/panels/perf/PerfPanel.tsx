import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useState } from 'react';
import type { WebGLRenderer } from 'three';

interface FrameStats {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  ms: number;
}

const stats: FrameStats = { calls: 0, triangles: 0, geometries: 0, textures: 0, programs: 0, ms: 0 };

/**
 * Inside the canvas: sums the renderer's counters over every render pass of a frame (post
 * passes included) and publishes them as `window.__boardPerf` for scripted checks.
 */
export function PerfProbe() {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const before = setAutoReset(gl, false);
    const w = window as unknown as { __boardPerf?: () => FrameStats };
    w.__boardPerf = () => ({ ...stats });
    return () => {
      setAutoReset(gl, before);
      delete w.__boardPerf;
    };
  }, [gl]);
  useFrame((_, dt) => {
    // Runs before the frame's renders: what is counted now is the previous frame.
    const info = gl.info;
    stats.calls = info.render.calls;
    stats.triangles = info.render.triangles;
    stats.geometries = info.memory.geometries;
    stats.textures = info.memory.textures;
    stats.programs = info.programs?.length ?? 0;
    stats.ms = stats.ms * 0.9 + dt * 1000 * 0.1;
    info.reset();
  }, -1000);
  return null;
}

/** Count every pass of a frame, not just the last one (returns the previous setting). */
function setAutoReset(gl: WebGLRenderer, on: boolean): boolean {
  const before = gl.info.autoReset;
  gl.info.autoReset = on;
  return before;
}

export function PerfReadout() {
  const [s, setS] = useState<FrameStats>(stats);
  useEffect(() => {
    const id = setInterval(() => setS({ ...stats }), 500);
    return () => clearInterval(id);
  }, []);
  return (
    <dl style={{ display: 'grid', gridTemplateColumns: 'auto auto', gap: '2px 10px', margin: 0, fontSize: 12 }}>
      <dt>draw calls</dt>
      <dd style={{ margin: 0 }}>{s.calls}</dd>
      <dt>triangles</dt>
      <dd style={{ margin: 0 }}>{Math.round(s.triangles / 100) / 10}k</dd>
      <dt>geometries</dt>
      <dd style={{ margin: 0 }}>{s.geometries}</dd>
      <dt>textures</dt>
      <dd style={{ margin: 0 }}>{s.textures}</dd>
      <dt>programs</dt>
      <dd style={{ margin: 0 }}>{s.programs}</dd>
      <dt>frame</dt>
      <dd style={{ margin: 0 }}>{s.ms.toFixed(1)} ms</dd>
    </dl>
  );
}

