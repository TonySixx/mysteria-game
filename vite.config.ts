/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs';
import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

interface VercelRoute {
  src?: string;
  dest?: string;
  headers?: Record<string, string>;
  continue?: boolean;
}

/**
 * Mirrors the `routes` of vercel.json locally, so `npm run shot` and e2e runs see what production
 * serves: `vite preview` gets the response headers (CSP, security, cache) and the static rewrites
 * (/privacy → /legal/privacy-policy.html); the dev server gets only the rewrites — a CSP would
 * break Vite's inline HMR/refresh scripts. The SPA fallback stays Vite's own.
 */
function vercelRoutes(): Plugin {
  const { routes } = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as {
    routes: VercelRoute[];
  };
  const compiled = routes.flatMap((r) => (r.src ? [{ ...r, re: new RegExp(`^${r.src}$`) }] : []));
  const headerRoutes = compiled.filter((r) => r.continue && r.headers);
  const rewrites = compiled.filter((r) => r.dest && r.dest !== '/index.html');
  const middleware =
    (withHeaders: boolean): Connect.NextHandleFunction =>
    (req, res, next) => {
      const [path, query] = (req.url ?? '/').split('?', 2);
      if (withHeaders) {
        for (const r of headerRoutes) {
          if (r.re.test(path)) for (const [name, value] of Object.entries(r.headers ?? {})) res.setHeader(name, value);
        }
      }
      const rewrite = rewrites.find((r) => r.re.test(path));
      if (rewrite?.dest) req.url = query === undefined ? rewrite.dest : `${rewrite.dest}?${query}`;
      next();
    };
  return {
    name: 'mysteria:vercel-routes',
    configureServer(server) {
      server.middlewares.use(middleware(false));
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware(true));
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');

  // The 3D sandbox (?sandbox=3d) is a dev tool. It is compiled in for `vite` (dev server)
  // and for builds made with VITE_ENABLE_3D_SANDBOX=true; in a normal production build the
  // constant is `false`, so the sandbox code and its assets are tree-shaken away entirely.
  const enable3dSandbox = command === 'serve' || env.VITE_ENABLE_3D_SANDBOX === 'true';

  // Opting into 2.0 with ?v2=1 before the flip (ARCHITECTURE §14.2, review F2) is honoured only
  // in the dev server and in builds made with VITE_V2_OPT_IN=true (preview/staging); in a normal
  // production build the constant is `false` and src/app/featureFlag.ts ignores the parameter.
  const allowV2OptIn = command === 'serve' || env.VITE_V2_OPT_IN === 'true';

  // The client version the Socket.IO handshake sends as `clientVersion` (the server refuses
  // versions below MIN_CLIENT_VERSION). Single source: the `version` field of package.json.
  const { version: appVersion } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
    version: string;
  };

  return {
    plugins: [react(), vercelRoutes()],
    define: {
      __MYSTERIA_3D_SANDBOX__: JSON.stringify(enable3dSandbox),
      __MYSTERIA_V2_OPT_IN__: JSON.stringify(allowV2OptIn),
      __APP_VERSION__: JSON.stringify(appVersion),
    },
    // 3D asset formats are not in Vite's default asset list; this lets code `import url from './x.glb'`
    // and get a content-hashed URL in the build. Only self-contained formats: a `.gltf` would reference
    // external .bin/texture files that Vite does not follow or emit, so ship models as `.glb`.
    assetsInclude: ['**/*.glb', '**/*.hdr', '**/*.exr', '**/*.ktx2'],
    server: {
      // The game server's CORS allow-list (mysteria-server CORS_ORIGIN) expects http://localhost:3000,
      // which is the port CRA used. Fail instead of silently moving to another port.
      port: 3000,
      strictPort: true,
    },
    preview: {
      port: 3000,
      strictPort: true,
    },
    build: {
      // `build/` is the old CRA output (kept untouched); Vercel serves `dist/` (see vercel.json).
      outDir: 'dist',
      // Minimum browsers, pinned on purpose so a Vite upgrade cannot silently move them (README
      // "Browser support"). All have WebGL2 and ES2022; Safari 16.4 also covers iOS/iPadOS 16.4+.
      target: ['chrome111', 'edge111', 'firefox114', 'safari16.4'],
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      // tools/**: Node-side tooling tests (ESLint boundaries, vercel.json); they opt into the
      // node environment with a `// @vitest-environment node` first line.
      include: ['src/**/*.{test,spec}.{js,jsx,ts,tsx}', 'tools/**/*.test.mjs'],
      css: false,
      // Guards against a loaded machine (many worktrees running gates at once), so it makes the
      // gates slower, never red. Not a budget: a test that needs more than about a second on an
      // idle machine is a defect to fix (docs/DEV.md §3). Per-test/hook timeouts still override.
      testTimeout: 20_000,
      hookTimeout: 20_000,
      // A quarter of the cores instead of all but one: with ~25 worktrees running gates at once,
      // half the cores per run still starved forks past Vitest's fixed 60 s worker start timeout.
      // `npx vitest run --maxWorkers=N` overrides.
      maxWorkers: '25%',
    },
  };
});
