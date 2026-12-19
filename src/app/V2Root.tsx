import { Suspense, useEffect } from 'react';
import { ErrorBoundary } from './ErrorBoundary';
import { devToolComponent } from './devTools';
import { requestedDevTool } from './featureFlag';
import { ShellPlaceholder } from './ShellPlaceholder';
import { applyTokens } from '../ui/tokens';

/**
 * Root of the 2.0 client, loaded lazily by `src/index.jsx` when the v2 flag is on. Keeps the
 * shell light: everything 3D (three, R3F, the canvas) lives in lazily imported chunks.
 * `?dev=<name>` opens a dev tool from `src/dev/<name>/index.tsx` (see `devTools.ts`; compiled
 * only into sandbox-enabled builds).
 */
// Resolved once per page load (the query string picks the app before React starts).
const devTool = requestedDevTool(window.location.search);
const DevTool = devTool ? devToolComponent(devTool) : null;

export default function V2Root() {
  useEffect(() => applyTokens(), []);
  return (
    <ErrorBoundary>
      <Suspense fallback={<div style={{ position: 'fixed', inset: 0, background: '#120F2E' }} />}>
        {DevTool ? <DevTool /> : <ShellPlaceholder unknownDevTool={devTool} />}
      </Suspense>
    </ErrorBoundary>
  );
}
