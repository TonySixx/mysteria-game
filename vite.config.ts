/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');

  // The 3D sandbox (?sandbox=3d) is a dev tool. It is compiled in for `vite` (dev server)
  // and for builds made with VITE_ENABLE_3D_SANDBOX=true; in a normal production build the
  // constant is `false`, so the sandbox code and its assets are tree-shaken away entirely.
  const enable3dSandbox = command === 'serve' || env.VITE_ENABLE_3D_SANDBOX === 'true';

  return {
    plugins: [react()],
    define: {
      __MYSTERIA_3D_SANDBOX__: JSON.stringify(enable3dSandbox),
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
    },
  };
});
