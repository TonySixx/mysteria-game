import { create } from 'zustand';

export interface SandboxStatus {
  /** Number of meshes found in the loaded GLB, or null while it is still loading. */
  glbMeshCount: number | null;
  /** WebGL renderer string once the canvas is created, e.g. "WebGL2". */
  renderer: string | null;
  setGlbMeshCount: (count: number) => void;
  setRenderer: (renderer: string) => void;
}

/** Tiny store shared between the R3F scene and the DOM HUD (also proves zustand works across renderers). */
export const useSandboxStore = create<SandboxStatus>()((set) => ({
  glbMeshCount: null,
  renderer: null,
  setGlbMeshCount: (glbMeshCount) => set({ glbMeshCount }),
  setRenderer: (renderer) => set({ renderer }),
}));
