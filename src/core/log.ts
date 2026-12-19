/**
 * Logging for 2.0 code. `warnOnce` keeps missing-asset / unknown-cue warnings from flooding the
 * console every frame. Production builds keep warnings and errors, drop debug.
 */
const seen = new Set<string>();

export const log = {
  debug(scope: string, ...args: unknown[]): void {
    if (import.meta.env?.DEV) console.debug(`[${scope}]`, ...args);
  },
  warn(scope: string, ...args: unknown[]): void {
    console.warn(`[${scope}]`, ...args);
  },
  error(scope: string, ...args: unknown[]): void {
    console.error(`[${scope}]`, ...args);
  },
  warnOnce(scope: string, key: string, ...args: unknown[]): void {
    const id = `${scope}:${key}`;
    if (seen.has(id)) return;
    seen.add(id);
    console.warn(`[${scope}]`, ...args);
  },
};
