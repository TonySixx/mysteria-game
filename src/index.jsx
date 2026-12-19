import './index.css';
import { isSandboxRequested } from './three/sandbox/sandboxGate';
import { installPreloadErrorRecovery } from './lib/preloadRecovery';
import { resolveAppVersion } from './app/featureFlag';

// A tab left open across a deploy may request lazy chunks that no longer exist: reload once.
installPreloadErrorRecovery();

const container = document.getElementById('root');
const search = window.location.search;

/**
 * The one app this page boots, as a lazy chunk, so neither client ships inside the other's
 * bundle: the dev-only 3D sandbox (?sandbox=3d; `__MYSTERIA_3D_SANDBOX__` is a build-time
 * constant from vite.config.ts, so production builds drop this branch), Mysteria 2.0
 * (src/app/featureFlag.ts) or the legacy 1.x app.
 */
function loadApp() {
  if (__MYSTERIA_3D_SANDBOX__ && isSandboxRequested(search)) return import('./three/sandbox/SandboxApp');
  if (resolveAppVersion(search) === 'v2') return import('./app/V2Root');
  return import('./App');
}

/** CommonJS packages (react, react-dom) arrive as `{ default: exports }` from a dynamic import. */
function cjs(module) {
  return module.default ?? module;
}

/**
 * Last resort when a chunk cannot be loaded even after preloadRecovery's one reload (offline,
 * broken deploy, blocked request). Plain DOM, because React itself may be what failed.
 */
function showLoadError(error) {
  console.error('Mysteria could not start:', error);
  const box = document.createElement('div');
  box.setAttribute('role', 'alert');
  Object.assign(box.style, {
    minHeight: '100vh',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '16px',
    padding: '24px',
    boxSizing: 'border-box',
    background: '#0b0a1a',
    color: '#f1e6c8',
    fontFamily: 'system-ui, sans-serif',
    textAlign: 'center',
  });
  const title = document.createElement('h1');
  title.textContent = 'Mysteria could not start';
  Object.assign(title.style, { margin: '0', fontSize: '24px' });
  const text = document.createElement('p');
  text.textContent =
    'Part of the game failed to load. This usually happens right after an update or on an unstable connection.';
  Object.assign(text.style, { margin: '0', maxWidth: '32em', lineHeight: '1.5', color: '#cfc6e6' });
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Reload';
  Object.assign(button.style, {
    minWidth: '160px',
    minHeight: '44px',
    padding: '0 24px',
    border: '1px solid #d9b45a',
    borderRadius: '8px',
    background: '#2a1f4d',
    color: '#f1e6c8',
    fontSize: '16px',
    cursor: 'pointer',
  });
  button.addEventListener('click', () => window.location.reload());
  box.append(title, text, button);
  container.replaceChildren(box);
  button.focus();
}

// React, ReactDOM and the app chunk are requested together, so the browser fetches them in
// parallel instead of loading the app only after a React-carrying entry chunk has run.
Promise.all([import('react'), import('react-dom/client'), loadApp()])
  .then(([react, reactDom, app]) => {
    // preloadRecovery cancelled the failed import because the page is reloading: render nothing.
    if (!app) return;
    cjs(reactDom).createRoot(container).render(cjs(react).createElement(app.default));
  })
  .catch(showLoadError);
