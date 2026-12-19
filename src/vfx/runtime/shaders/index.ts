import common from './common.glsl?raw';

/** Prepends the shared VFX GLSL helpers (toon banding, ramps, hashing) to a fragment shader. */
export function glsl(body: string): string {
  return `${common}\n${body}`;
}

/** Vertex-stage variant: derivative helpers (`fwidth`) are left out. */
export function glslVert(body: string): string {
  return `#define VFX_VERTEX 1\n${common}\n${body}`;
}
