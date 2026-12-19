import { lazy, Suspense } from 'react';
import '../ui/fonts.css';
import '../ui/global.css';
import { applyTokens } from '../ui/tokens';
import { devToolComponent } from './devTools';
import { ErrorBoundary } from './ErrorBoundary';
import { requestedDevTool } from './featureFlag';
import { ShellPlaceholder } from './ShellPlaceholder';

// Applied before the first render so the legacy page styles never flash.
document.documentElement.dataset.app = 'v2';
applyTokens();

const AppShell = lazy(() => import('./AppShell'));

// Resolved once per page load (the query string picks the app before React starts).
const devTool = requestedDevTool(window.location.search);
const DevTool = devTool ? devToolComponent(devTool) : null;

/**
 * Root of the 2.0 client, loaded lazily by `src/index.jsx` when the v2 flag is on. Keeps the
 * shell light: everything 3D (three, R3F, the canvas) lives in lazily imported chunks.
 * `?dev=<name>` opens a dev tool from `src/dev/<name>/index.tsx` (see `devTools.ts`; compiled
 * only into sandbox-enabled builds).
 */
export default function V2Root() {
  return (
    <ErrorBoundary scope="app">
      <Suspense fallback={<div style={{ position: 'fixed', inset: 0, background: '#120F2E' }} />}>
        {DevTool ? <DevTool /> : devTool ? <ShellPlaceholder unknownDevTool={devTool} /> : <AppShell />}
      </Suspense>
    </ErrorBoundary>
  );
}
