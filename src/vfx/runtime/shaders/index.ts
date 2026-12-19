import common from './common.glsl?raw';

/** Prepends the shared VFX GLSL helpers (toon banding, ramps, hashing) to a shader body. */
export function glsl(body: string): string {
  return `${common}\n${body}`;
}
