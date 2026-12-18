import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SandboxHud } from './SandboxHud';
import { isSandboxRequested } from './sandboxGate';

describe('3D sandbox', () => {
  it('opens only for ?sandbox=3d', () => {
    expect(isSandboxRequested('?sandbox=3d')).toBe(true);
    expect(isSandboxRequested('?sandbox=2d')).toBe(false);
    expect(isSandboxRequested('')).toBe(false);
  });

  it('renders the HUD status', () => {
    render(<SandboxHud glbMeshCount={2} renderer="WebGL2" />);
    expect(screen.getByTestId('sandbox-hud')).toHaveTextContent('loaded (2 meshes)');
    expect(screen.getByText(/WebGL2/)).toBeInTheDocument();
  });
});
