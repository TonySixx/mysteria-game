import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import { isSandboxRequested } from './three/sandbox/sandboxGate';
import { installPreloadErrorRecovery } from './lib/preloadRecovery';

// A tab left open across a deploy may request lazy chunks that no longer exist: reload once.
installPreloadErrorRecovery();

const root = ReactDOM.createRoot(document.getElementById('root'));

// Dev-only 3D sandbox (?sandbox=3d). `__MYSTERIA_3D_SANDBOX__` is a build-time constant
// (see vite.config.ts), so in normal production builds this branch and the sandbox chunk are removed.
if (__MYSTERIA_3D_SANDBOX__ && isSandboxRequested(window.location.search)) {
  import('./three/sandbox/SandboxApp').then(({ default: SandboxApp }) => {
    root.render(<SandboxApp />);
  });
} else {
  root.render(
    <App />
  );
}
