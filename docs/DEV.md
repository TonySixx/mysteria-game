# Developer guide — Mysteria 2.0 client

Practical companion to `docs/ARCHITECTURE.md` (binding) and `docs/WORK-PACKAGES.md`. Owner of
this file and of every config file named below: the tooling engineer. Ask through the
orchestrator for changes.

## 1. Ports — read this first

- **Port 3000 belongs to another project of the owner. Never use it, never stop it.**
  `vite.config.ts` still says 3000 (the production game server's CORS list expects it), so
  `npm run dev` / `npm start` are **not** for remake work. Always start Vite with your own port
  from your brief:

  ```
  npx vite --port <clientPort> --strictPort
  ```

  `--strictPort` makes Vite fail instead of silently taking another port someone else owns.
- A game server you start for yourself also uses the server port from your brief
  (`PORT=<serverPort> CORS_ORIGIN=http://localhost:<clientPort> node server.js`, then start the
  client with `VITE_SERVER_URL=http://localhost:<serverPort> VITE_API_URL=http://localhost:<serverPort>`).
- Stop the processes you started (by PID) when you are done; never stop anyone else's.

## 2. Worktree workflow (short version of TEAM-RULES §2)

```
git -C D:\git\mysteria\mysteria-game worktree add D:\git\mysteria\wt\<name> -b wp/<name> remake-2.0
cd D:\git\mysteria\wt\<name>
npm ci
```

- Never edit the main checkout `D:\git\mysteria\mysteria-game` (it stays on `remake-2.0`, clean).
- Commit only on your branch, staging files by explicit path (`git add path/a path/b`; never
  `git add -A` or `git add .`).
- Deliver: `git merge remake-2.0` into your branch → `npm ci` if `package-lock.json` changed →
  `npm run gates` → `git -C D:\git\mysteria\mysteria-game merge --no-ff wp/<name> -m "Merge wp/<name>: <what>"`.
  On a merge conflict in the main checkout: `git -C D:\git\mysteria\mysteria-game merge --abort`
  and merge `remake-2.0` into your branch first.
- Config files (`package.json`, `package-lock.json`, `vite.config.ts`, `eslint.config.js`,
  `tsconfig*.json`, `vercel.json`, `src/index.jsx`, `src/vite-env.d.ts`,
  `src/lib/preloadRecovery.*`, `tools/shot.mjs`, this file) are owned by tooling: request
  changes and dependencies with a reason, do not edit them.

## 3. Gates

| Command | What |
|---|---|
| `npm run lint` | ESLint: strict TS rules for new code, relaxed rules for legacy JS, module boundaries and the raw-HTML ban (§7) |
| `npm run typecheck` | `tsc -b` |
| `npm test` | Vitest (jsdom; `tools/**/*.test.mjs` run in Node) |
| `npm run build` | `prebuild` regenerates the legal pages (`legal:build`), then the production Vite build into `dist/` |
| `npm run gates` | all four above, in that order |

All four must pass before every delivery (`npm run gates`).

**Test timeouts under load.** Many worktrees run their gates at once, so `vite.config.ts` sets
`testTimeout` and `hookTimeout` to 20 s (Vitest's defaults: 5 s / 10 s) and runs at most a quarter
of the cores as workers (`maxWorkers: '25%'`; `npx vitest run --maxWorkers=N` overrides; half the
cores still starved forks past Vitest's fixed 60 s worker start timeout). A loaded
machine should make the gates slower, never red. The timeout is only a guard, not a budget: a
test that needs more than about a second on an idle machine is still a defect to fix (split it,
mock the slow part, or warm shared setup once in `beforeAll`). A per-test value
(`it(name, fn, 30_000)`) or per-hook value still overrides the project default, so keep one only
where the work really is slow (for example `tools/eslint/layers.test.mjs`).

**Release gate** — `npm run release:check` = `gates` + `legal:check` + `assets:check`. It must
pass before the owner flips or deploys 2.0, not for everyday deliveries: `legal:check` fails
while the legal documents still contain `[TO CONFIRM` items or their versions differ from
`src/legal/versions.ts`, and the everyday build must keep working meanwhile (the pages then
render with a DRAFT banner).

## 4. Running the 2.0 client

| URL (dev server on your port) | What |
|---|---|
| `http://localhost:<port>/` | legacy 1.x app (default until the flag flips) |
| `http://localhost:<port>/?v2=1` | Mysteria 2.0 shell (sticky: stored in `localStorage['mysteria.v2']`; `?v2=0` clears it) |
| `http://localhost:<port>/?v2=1&dev=playground` | **match playground**: scripted matches through the real `MatchController` + director + scene, no server needed |
| `http://localhost:<port>/?v2=1&dev=playground&script=<id>` | start a specific script (`src/dev/scripts/*.ts`, e.g. `basic-combat`) |

The playground panel (top left) has Pause/Resume, Next push, Skip, Restart, Server pace
(slow/normal/burst), **Time scale** (1×, 0.5×, 0.2×, 0.05× — use 0.05× to review VFX frame by
frame), Hurry, and the director status (`data-testid="director-status"`: turn, seq, queued,
beats, rate, input, desyncs). Dev tools exist only in the dev server and in builds made with
`VITE_ENABLE_3D_SANDBOX=true`; production bundles do not contain them.

## 5. Screenshots (`npm run shot`)

Headless Chromium (Playwright) with **real GPU WebGL2**, so 3D, textures, bloom and other
post-processing look exactly like a normal Chrome window. Use it for every visual check
(TEAM-RULES §4), then open the PNG with your Read tool.

```
npm run shot -- <url> <out.png> [options]          # full list: npm run shot -- --help
```

Put the PNGs in your scratchpad (or under `D:\git\mysteria\remake-design\` if they must be
kept); never commit them.

### Common recipes

```bash
# Desktop 1920×1080, 2 s after load + network idle
npm run shot -- "http://localhost:3110/?v2=1&dev=playground" C:/…/scratchpad/pg.png --wait 2000

# Phone landscape (844×390, touch + mobile emulation, DPR 3 → 2532×1170 PNG)
npm run shot -- "http://localhost:3110/?v2=1&dev=playground" C:/…/scratchpad/pg-phone.png --viewport 844x390
#   smaller file: add --dpr 2 (or 1); a named device: --device "Pixel 7 landscape"

# Animation review: one PNG per time (ms after ready) → anim-0.png, anim-250.png, …
npm run shot -- "<url>" C:/…/anim.png --times 0,250,500,1000,2000
npm run shot -- "<url>" C:/…/anim.png --every 100 --count 20        # 20 frames, 100 ms apart

# Click / tap, hover, drag, keys — run in the order given, after --wait
npm run shot -- "<url>" C:/…/after.png --click 52,102 --pause 300 --move 960,600 --drag 960,1000,960,600 --press Escape

# Only one element
npm run shot -- "<url>" C:/…/status.png --selector "[data-testid=director-status]"

# Anything more complex: a script (runs after the actions; shot(name) → <out>-<name>.png)
npm run shot -- "<url>" C:/…/flow.png --script C:/…/scratchpad/flow.mjs
```

```js
// flow.mjs — page is a Playwright Page
export default async ({ page, shot, sleep, log }) => {
  await page.getByRole('button', { name: 'Pause' }).click();
  await shot('paused');                       // → flow-paused.png
  await page.getByRole('button', { name: 'Next push' }).click();
  await sleep(1200);
  log(await page.getByTestId('director-status').innerText());
};                                            // the final flow.png is taken afterwards
```

### Timeline of one run

1. Navigate, wait for `load`, then for network idle (no http(s) request in flight for 500 ms;
   gives up after `--idle-timeout`, default 15 s, and lists what was still loading).
2. `--wait-for <css>` (optional) until the element is visible.
3. `--wait <ms>` (default 1000).
4. Actions (`--click`, `--click-selector`, `--move`, `--drag`, `--press`, `--pause`) in the order
   given. With touch emulation `--click` is a tap and `--drag` a touch drag.
5. `--script` (optional).
6. Single mode: wait `--after` (default 500 ms if there were actions or a script, else 0) and save
   `<out.png>`. Sequence mode (`--times` / `--every`+`--count`): frames at the given offsets from
   the end of step 5. A 1080p screenshot takes roughly 50–150 ms, so frames closer together than
   that are taken late (the tool says so); for frame-by-frame VFX review use the playground's
   Time scale 0.05× instead of tiny intervals.

### Report and exit code

After the paths of the saved PNGs the tool prints, deduplicated with counts:
console errors (incl. uncaught exceptions), console warnings, failed requests (network errors
and HTTP ≥ 400), and **third-party requests** (any http/ws request whose host is neither
localhost nor the page's own host).

| Exit | Meaning |
|---|---|
| 0 | screenshots saved, no console errors |
| 1 | console errors or uncaught exceptions (use `--allow-errors` to accept them); with `--strict` also warnings, failed and third-party requests |
| 2 | bad arguments, navigation failed, `--wait-for` timed out, or an action/script/screenshot failed (the page report is still printed) |

Known noise today (not caused by your work): `THREE.Clock: This module has been deprecated`
(from @react-three/fiber) and the Google Fonts stylesheet request of the legacy `index.html`
(removed when the fonts are self-hosted, ARCHITECTURE §10.3).

### WebGL / GPU

The first lines of every run say what you got, e.g.

```
browser: Chromium 161.0.8219.4  gl=hw  headless
webgl2: ANGLE (AMD, AMD Radeon RX 6700 XT (0x000073DF) Direct3D11 vs_5_0 ps_5_0, D3D11)
```

| `--gl` | Chromium flags | Use |
|---|---|---|
| `hw` (default) | `--enable-gpu --ignore-gpu-blocklist --use-angle=d3d11` (Windows; macOS uses `metal`, Linux `vulkan`) | normal checks: the real GPU, fast, same pixels as a Chrome window |
| `swiftshader` | `--use-angle=swiftshader --enable-unsafe-swiftshader` | CPU rendering, slower; the same pixels on any machine (CI-style comparisons) |
| `default` | none | whatever Playwright picks — on Windows headless that is SwiftShader |

Plain headless Chromium on Windows silently renders WebGL with SwiftShader. The game's quality
detection (`src/quality/detect.ts`) treats SwiftShader as a weak GPU and picks tier `low`, so
without `--gl hw` you would review the low-quality look. If `hw` is unavailable the tool prints
`warning: hardware WebGL is not available`. All runs also pass
`--disable-background-timer-throttling --disable-renderer-backgrounding
--disable-backgrounding-occluded-windows --autoplay-policy=no-user-gesture-required` (animations
never stall; howler does not log autoplay warnings).

Phone emulation turns on `(pointer: coarse)` and mobile viewport handling, so tier detection
treats the page as a phone (tier `low` on this desktop GPU) — that is the look phone players get.

Verified (2026-12-19, Windows 11, AMD RX 6700 XT, Playwright 1.66.1 / Chromium 161): a 3D scene
(GLB, ACES tone mapping, mipmap bloom, vignette) renders the same in headless `--gl hw`, in a
headed Chromium window (`--headed`) and in `--gl swiftshader`; the playground renders card-art textures and troika text at 1920×1080 and 844×390@3x.

### Setup

`npm ci` installs Playwright with the other devDependencies. The browser binary lives outside
the repo (`%LOCALAPPDATA%\ms-playwright`, shared by all worktrees). If the tool reports
`Executable doesn't exist`, run once:

```
npx playwright install chromium
```

## 6. Scripts owned by other work packages

| Command | Owner | What |
|---|---|---|
| `npm run assets:build -- <set> [<set>…] [--only <make_x>] [--preview]` | WP-ASSET-PIPELINE | rebuild GLB sets headless with Blender (`tools/build-assets.mjs`, see `docs/ASSETS.md`) |
| `npm run assets:check [-- <set>…]` | WP-ASSET-PIPELINE | budgets, naming, no external files (release gate) |
| `npm run assets:preview -- <path/to.glb\|set>` | WP-ASSET-PIPELINE | preview render of a model or set |
| `npm run legal:build` | WP-LEGAL | `docs/legal/*.md` → `public/legal/*.html` (`tools/legal/build-legal.mjs`); runs before every build |
| `npm run legal:check` | WP-LEGAL | fails on `[TO CONFIRM` or a version mismatch with `src/legal/versions.ts` (release gate only) |
| `npm run audio:import` / `audio:check` | WP-AUDIO | import SFX into `src/assets/sounds/v2/` / verify them (`tools/audio/import-sfx.mjs`) |
| `npm run e2e [-- <playwright args>]` | WP-QA | Playwright test runner (`playwright.config.ts`, `e2e/`) |

Until a tool exists on `remake-2.0`, `e2e` prints `skipped — … does not exist on this branch
yet` and exits 0 (`tools/if-present.mjs`).
The other scripts fail with Node's "Cannot find module" until their tool is delivered.

## 7. Module boundaries (ESLint)

`npm run lint` enforces the dependency table of ARCHITECTURE §2.1 with a local rule
(`tools/eslint/layers.mjs`; the table itself is `LAYERS` in `eslint.config.js`):

- Each file belongs to the layer with the longest matching path (`src/match/react` before
  `src/match`). It may import its own top-level module (except what `mayNot` lists, e.g.
  `src/match` must not reach into `src/match/react`), `src/assets`, and the prefixes in `may`.
- Lower layers have closed lists (amendment 1 of the table), for example `domain` → `core`;
  `match` → `domain`, `net` (not `net/protocol`), `core`, and **types only** from `vfx/types`
  (never `vfx/registry`, `vfx/catalog` or another `import.meta.glob` module); `match/react` may
  inject `vfx/registry` (the director's `effectTiming`) and `vfx/catalog` (`createMatch`:
  per-card and hero-power effect ids); `vfx/catalog` → `vfx/types`, `domain/types`, `core`,
  types from `vfx/runtime`, and runs in plain Node: no React/three, no browser globals
  (`no-restricted-globals`), no `import.meta.glob/env/hot` (`NODE_RUNNABLE` in
  `eslint.config.js`); `vfx/runtime` → `scene/anchors`,
  `scene/materials`, `scene/layout`, `quality`, `match/react`, types from `match/cues` (no
  `settings`, no `scene/assets`: the mounting scene passes reduced motion, colour-blind mode and
  templates in as props);
  `settings` → `core` only, `quality` → `core`, `settings`; `legal` → `ui`, `data` (not
  `data/supabase`, not `net`); `net/session` → types from `data/services` / `data/types`
  (AuthService, rule 2); `hud` → no `audio` (match sounds are `audio/match`'s, UI clicks go
  through `ui/sound`); `audio` → `settings`, `core` (+ `audio/match` → types from `match/cues`
  and `match/store`, `domain`, `vfx/registry|catalog|types`, `scene/layout/dimensions`).
- Framework bans: no React/three in `core`, `domain`, `net`, `match` (React only in
  `match/react`), `data` (React only in `data/react`), `vfx` data, `audio` (React only in
  `audio/react.ts` and `audio/dev/`). No three in `ui`, `hud` (type imports allowed), `screens`.
- Packages with one home: `@supabase/supabase-js` → `src/data/supabase`, `socket.io-client` →
  `src/net`, `howler` → `src/audio`.
- `screens` may import `scene` / `vfx/runtime` only with dynamic `import()` (or `import type`),
  never `net/protocol` or `src/dev`. Exception (`eager`): `scene/cardBacks/catalog` and
  `scene/cardBacks/preview` (the 2D `<CardBackPreview>`) may be imported statically. They and what
  they load eagerly (`registry`, `backs/*`, `define`, `types`) form a three.js-free island: no
  `three`/R3F values, and from `scene/cardBacks` only each other (`CARD_BACKS_2D` in
  `eslint.config.js`). Only `app` (and `dev`) may import `src/dev`; dev tools live
  in `src/dev/<name>/**` and may import any 2.0 code (never shipped to production).
- No 2.0 code may import legacy 1.x paths, and legacy may import only itself and `src/lib`.
- Tests (`*.test.*`, `*.spec.*`), `__fixtures__/` and `src/test/` are exempt (integration tests
  cross layers on purpose).
- `no-restricted-syntax` bans `dangerouslySetInnerHTML`, `innerHTML`/`outerHTML` assignment,
  `insertAdjacentHTML` and `document.write` in all non-legacy code.

**Baseline.** Violations already delivered by other work packages are listed in
`LAYER_OPTIONS.baseline` with their owner (empty at the moment: lint is clean). They show as warnings
(`mysteria/layers-baseline`) so the gate stays green; the owner removes the entry in the same
commit as the fix (request it through the orchestrator — `eslint.config.js` is tooling's file).
New code never gets a baseline entry. If you believe the table is wrong for your case, ask the
orchestrator (ARCHITECTURE §2.1 changes with the table). The rule's own tests:
`tools/eslint/layers.test.mjs` (lints snippets through the real `eslint.config.js`).

## 8. Production headers, routes and boot (`vercel.json`, `src/index.jsx`)

`vercel.json` (legacy `routes` format, validated with `@vercel/routing-utils`) sends on every
response:

| Header | Value / purpose |
|---|---|
| `Content-Security-Policy` | `default-src 'self'`; `script-src 'self' blob:` (troika's text worker loads its code with `importScripts(blob:)`); `style-src 'self' 'unsafe-inline'`; `font-src 'self' data:`; `img-src` / `media-src 'self' data: blob:`; `connect-src 'self' data: blob:` + the Supabase project and the game server (https and wss); `worker-src` / `child-src 'self' blob:`; `object-src 'none'`; `base-uri 'self'`; `form-action 'self'`; `frame-ancestors 'none'` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `X-Frame-Options` | `DENY` (older browsers; CSP `frame-ancestors` is the real rule) |
| `Permissions-Policy` | camera, microphone, geolocation, payment, usb disabled |

Notes:

- **Fonts are self-hosted** (1.x: `public/fonts/legacy/fonts.css`; 2.0: `src/ui/fonts.css`), so
  `style-src` / `font-src` allow no third-party host. A font from a CDN is blocked in production;
  `tools/vercel.test.mjs` fails if any host other than the backends appears in the CSP.
- **New backend host** (game server moves off onrender, another Supabase project, an analytics
  or error-reporting service): the request is blocked in production until `connect-src` lists
  it. `tools/vercel.test.mjs` fails when the origins in `.env` / `.env.production` are missing.
- **No `unsafe-eval`, no `wasm-unsafe-eval`:** WebAssembly decoders (meshopt, Draco, Basis) are
  refused — none are allowed in v1 (ARCHITECTURE §9). drei's `useGLTF(url, draco, meshopt)` must
  be called with `false, false`, otherwise it compiles the meshopt WASM decoder and the page logs
  a CSP error.
- Vercel's preview-deployment toolbar (`vercel.live`) is blocked by this CSP on purpose.
- Routes: response headers → `/assets/*` cached forever (immutable) → `/legal/*`, `/privacy`,
  `/terms` cached with `max-age=0, must-revalidate` → files → missing `/assets/*` = 404 (so a
  stale chunk fails and `preloadRecovery` reloads) → `/privacy[/]` → `/legal/privacy-policy.html`,
  `/terms[/]` → `/legal/terms-of-service.html` (logged out, static) → everything else
  `/index.html` (SPA).

**Locally:** `vite.config.ts` mirrors these routes. `npx vite preview --port <port> --strictPort`
serves a build with the same headers and rewrites (use it to check CSP: `npm run shot` reports
violations as console errors); the dev server only applies the rewrites — a CSP would break
Vite's inline HMR scripts. To preview a build that contains the dev tools and accepts `?v2=1`:

```
VITE_ENABLE_3D_SANDBOX=true VITE_V2_OPT_IN=true npx vite build --outDir <scratch>/dist --emptyOutDir
npx vite preview --port <port> --strictPort --outDir <scratch>/dist
```

A production build talks to the live game server (`.env.production`); the legacy app pings it on
start. Prefer the dev server unless you need the production headers.

**Build flags** (`vite.config.ts` → `define`, declared in `src/vite-env.d.ts`):

| Constant | True when | Used by |
|---|---|---|
| `__MYSTERIA_3D_SANDBOX__` | dev server, or build with `VITE_ENABLE_3D_SANDBOX=true` | dev tools are compiled in (`src/app/devTools.ts`) |
| `__MYSTERIA_V2_OPT_IN__` | dev server, or build with `VITE_V2_OPT_IN=true` (preview/staging) | `src/app/featureFlag.ts`: `?v2=1` opt-in before the flip (ARCHITECTURE §14.2, review F2) |
| `__APP_VERSION__` | always: the `version` of `package.json` (string, semver) | `net/session`: `clientVersion` in the Socket.IO handshake; the server refuses versions below its `MIN_CLIENT_VERSION` with `CLIENT_OUTDATED` |

**Boot (`src/index.jsx`).** The entry chunk is ~6 kB: it picks the app (2.0 or legacy; the legacy app also
gets the legacy global CSS `src/index.css` with its portrait "rotate your device" gate, 2.0 never
does)
and requests React, ReactDOM and that app's chunk **in parallel**. If one of them cannot be
loaded even after `preloadRecovery`'s single reload (offline, broken deploy, blocked request),
the page shows "Mysteria could not start" with a Reload button (plain DOM, `role="alert"`)
instead of staying blank (review F1).
