import type { CSSProperties } from 'react';

export interface SandboxHudProps {
  glbMeshCount: number | null;
  renderer: string | null;
}

const panelStyle: CSSProperties = {
  position: 'absolute',
  top: 12,
  left: 12,
  padding: '8px 12px',
  borderRadius: 6,
  background: 'rgba(0, 0, 0, 0.55)',
  color: '#f4d9a0',
  font: '13px/1.5 monospace',
  pointerEvents: 'none',
};

/** DOM overlay for the 3D sandbox: shows what the pipeline check has proven so far. */
export function SandboxHud({ glbMeshCount, renderer }: SandboxHudProps) {
  return (
    <div style={panelStyle} data-testid="sandbox-hud">
      <div>Mysteria 3D sandbox (dev only)</div>
      <div>renderer: {renderer ?? 'starting…'}</div>
      <div>glb: {glbMeshCount === null ? 'loading…' : `loaded (${glbMeshCount} meshes)`}</div>
    </div>
  );
}
