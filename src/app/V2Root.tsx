import { lazy, Suspense, useEffect } from 'react';
import { ErrorBoundary } from './ErrorBoundary';
import { requestedDevTool } from './featureFlag';
import { ShellPlaceholder } from './ShellPlaceholder';
import { applyTokens } from '../ui/tokens';

// Dev tools are compiled only into sandbox-enabled builds (`__MYSTERIA_3D_SANDBOX__` is a
// build-time constant), so production bundles never contain the playground.
const PlaygroundScreen = __MYSTERIA_3D_SANDBOX__ ? lazy(() => import('../dev/playground/PlaygroundScreen')) : null;

/**
 * Root of the 2.0 client, loaded lazily by `src/index.jsx` when the v2 flag is on. Keeps the
 * shell light: everything 3D (three, R3F, the canvas) lives in lazily imported chunks.
 * WP-MENUS-A replaces ShellPlaceholder with the router, auth gate and screens.
 */
export default function V2Root() {
  useEffect(() => applyTokens(), []);
  const devTool = requestedDevTool(window.location.search);
  return (
    <ErrorBoundary>
      <Suspense fallback={<div style={{ position: 'fixed', inset: 0, background: '#120F2E' }} />}>
        {devTool === 'playground' && PlaygroundScreen ? <PlaygroundScreen /> : <ShellPlaceholder />}
      </Suspense>
    </ErrorBoundary>
  );
}
