# Mysteria – game client

React 19 + Vite client for Mysteria. The 3D remake (Mysteria 2.0) is built with three.js /
React Three Fiber; new code is TypeScript (`.ts`/`.tsx`), the original game code stays JS/JSX.

Requires Node 24 (see `engines`). Run `npm install` once.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` (alias `npm start`) | Vite dev server on http://localhost:3000 (fixed port: the game server's CORS allow-list expects it). |
| `npm run build` | Production build into `dist/` (the old `build/` folder is the former CRA output and is not used). |
| `npm run preview` | Serves `dist/` on http://localhost:3000. |
| `npm run typecheck` | `tsc -b` – strict type check of TS/TSX (JS/JSX is included via `allowJs` but not checked). |
| `npm run lint` | ESLint (flat config): strict for TS/TSX, relaxed for legacy JS/JSX. |
| `npm test` / `npm run test:watch` | Vitest + Testing Library (jsdom). |

## Environment

Vite only exposes variables prefixed with `VITE_` (`import.meta.env.VITE_*`). See `env_example.txt`.
`.env` is used by dev and build; `.env.production` overrides it for `npm run build`.

| Variable | Used for |
|---|---|
| `VITE_SERVER_URL` | Socket.IO game server (dev: `http://localhost:3001`). |
| `VITE_API_URL` | Keep-alive ping target (production builds only). |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Supabase auth/data. |
| `VITE_ENABLE_3D_SANDBOX` | `true` compiles the 3D sandbox into a production build (pipeline checks only). |

## 3D sandbox

`http://localhost:3000/?sandbox=3d` (dev server) renders `src/three/sandbox`: an R3F canvas with a
lit mesh, drei helpers, a bloom pass and a GLB made by `tools/blender/make_sandbox_gem.py`:

```
blender -b --factory-startup --python tools/blender/make_sandbox_gem.py -- src/assets/models/sandbox-gem.glb
```

Normal production builds strip the sandbox entirely. `.glb/.gltf/.hdr/.exr/.ktx2` files can be
imported from code and get hashed URLs (see `assetsInclude` in `vite.config.ts`).

## Card art and videos in new code

Use `getCardArtUrl(card.image)` / `getCardVideoUrl(card.image)` from `src/lib/cardAssets.ts`
instead of importing files one by one. The lookup is by name and ignores the extension: when
`earth-golem.webp` and `earth-golem.png` both exist, WebP wins (WebM before MP4 for videos).
The legacy screens still import the PNGs explicitly, so keep them until those screens are gone.

## Deployment

Vercel (`vercel.json`): `@vercel/static-build` runs `npm run build` and serves `dist/` with an SPA
fallback to `index.html`.
