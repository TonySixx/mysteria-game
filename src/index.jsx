import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import { isSandboxRequested } from './three/sandbox/sandboxGate';
import { installPreloadErrorRecovery } from './lib/preloadRecovery';
import { resolveAppVersion } from './app/featureFlag';

// A tab left open across a deploy may request lazy chunks that no longer exist: reload once.
installPreloadErrorRecovery();

const root = ReactDOM.createRoot(document.getElementById('root'));

// Dev-only 3D sandbox (?sandbox=3d). `__MYSTERIA_3D_SANDBOX__` is a build-time constant
// (see vite.config.ts), so in normal production builds this branch and the sandbox chunk are removed.
if (__MYSTERIA_3D_SANDBOX__ && isSandboxRequested(window.location.search)) {
  import('./three/sandbox/SandboxApp').then(({ default: SandboxApp }) => {
    root.render(<SandboxApp />);
  });
} else if (resolveAppVersion(window.location.search) === 'v2') {
  // Mysteria 2.0 (?v2=1, sticky; see src/app/featureFlag.ts). Loaded lazily so neither client
  // ships inside the other's bundle.
  import('./app/V2Root').then(({ default: V2Root }) => {
    root.render(<V2Root />);
  });
} else {
  import('./App').then(({ default: App }) => {
    root.render(<App />);
  });
}
