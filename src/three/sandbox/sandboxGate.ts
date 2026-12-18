/** Query value that opens the dev-only 3D sandbox: `/?sandbox=3d`. */
export const SANDBOX_QUERY_VALUE = '3d';

/** True when the URL search string asks for the 3D sandbox (e.g. `?sandbox=3d`). */
export function isSandboxRequested(search: string): boolean {
  return new URLSearchParams(search).get('sandbox') === SANDBOX_QUERY_VALUE;
}
