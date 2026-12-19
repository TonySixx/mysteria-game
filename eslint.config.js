import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';
import { defineConfig, globalIgnores } from 'eslint/config';
import layers from './tools/eslint/layers.mjs';

// Legacy 1.x code (read-only, deleted at the end of the migration, ARCHITECTURE §14).
const LEGACY = [
  'src/App.jsx',
  'src/App.css',
  'src/index.css',
  'src/components',
  'src/services',
  'src/game',
  'src/utils',
  'src/styles',
  'src/config.js',
  'src/constants.js',
];
const LEGACY_GLOBS = LEGACY.map((p) => (/\.[a-z]+$/.test(p) ? p : `${p}/**`));

// Package groups for the framework-free layers.
const REACT = ['react', 'react-dom', '@react-three/', 'framer-motion', 'styled-components', '@hello-pangea/dnd', 'use-sound', 'react-icons'];
const THREE = ['three', '@react-three/', 'postprocessing', 'troika-three-text'];
const FRAMEWORKS = [...REACT, ...THREE];

/**
 * ARCHITECTURE §2.1 "who may import whom" (amendment 1) as data. Prefixes are repo-relative; a
 * prefix covers the file with any extension and everything below it. Same-module imports
 * (src/match/** inside src/match/**) are always allowed unless `mayNot` says otherwise;
 * src/assets is open to all. `types` = `import type` only; `lazy` = dynamic import() only.
 * Tests, fixtures and src/test/ are exempt (integration tests cross layers on purpose).
 * Changing a line here means changing ARCHITECTURE §2.1 in the same commit (and vice versa).
 * Where the table leaves a gap, `domain` and `core` (the shared base) are allowed.
 */
// Card backs: the collection/store screens import the catalogue and the 2D <CardBackPreview>
// statically (exempt from the screens' lazy rule below). They and what they load eagerly
// (registry → backs/* through import.meta.glob → define; types) must stay three.js-free, so each
// is its own layer that may only reach the others and non-3D layers.
const CARD_BACKS_2D = ['catalog', 'preview', 'registry', 'types', 'define', 'backs'].map(
  (module) => `src/scene/cardBacks/${module}`,
);

const LAYERS = [
  { name: 'core', path: 'src/core', may: [], packages: FRAMEWORKS },
  { name: 'domain', path: 'src/domain', may: ['src/core'], packages: FRAMEWORKS },
  { name: 'net', path: 'src/net', may: ['src/domain', 'src/core'], packages: FRAMEWORKS },
  {
    // Rule 2: net/session receives the access token through AuthService — the interface only.
    name: 'net/session',
    path: 'src/net/session',
    may: ['src/domain', 'src/core'],
    types: ['src/data/services', 'src/data/types'],
    packages: FRAMEWORKS,
  },
  {
    name: 'vfx (data)',
    path: 'src/vfx',
    may: ['src/domain/types', 'src/core'],
    mayNot: ['src/vfx/runtime'],
    packages: FRAMEWORKS,
  },
  {
    // Pure data that match/react injects into the match (createMatch: per-card and hero-power
    // effect ids), so it must run in plain Node: no React/three/DOM (see NODE_RUNNABLE below),
    // no vfx/registry (import.meta.glob), vfx/runtime for types only.
    name: 'vfx/catalog',
    path: 'src/vfx/catalog',
    family: 'src/vfx/catalog',
    may: ['src/vfx/types', 'src/domain/types', 'src/core'],
    types: ['src/vfx/runtime'],
    packages: FRAMEWORKS,
  },
  {
    name: 'vfx/runtime',
    path: 'src/vfx/runtime',
    // No settings and no scene/assets: reduced motion, colour-blind mode and the shatter template
    // are passed in by the mounting scene, which keeps the runtime pure (orchestrator decision).
    may: ['src/scene/anchors', 'src/scene/materials', 'src/scene/layout', 'src/quality', 'src/match/react', 'src/domain', 'src/core'],
    types: ['src/match/cues'],
  },
  {
    // vfx/types as types only; never vfx/registry or another import.meta.glob module (rule 3:
    // effect timings are injected).
    name: 'match',
    path: 'src/match',
    may: ['src/domain', 'src/net', 'src/core'],
    types: ['src/vfx/types'],
    mayNot: ['src/net/protocol', 'src/match/react'],
    packages: FRAMEWORKS,
  },
  {
    // Rule 3 exempts match/react from the plain-Node requirement, so this is where the app-side
    // wiring may fill the director's effectTiming option from vfx/registry.
    name: 'match/react',
    path: 'src/match/react',
    // vfx/catalog: pure data injected by createMatch (orchestrator decision); plain match/ may not.
    // audio/match/sounds: pure data (intro voice lengths) injected by createMatch.
    may: ['src/domain', 'src/net', 'src/vfx/registry', 'src/vfx/catalog', 'src/audio/match/sounds', 'src/core'],
    types: ['src/vfx/types'],
    mayNot: ['src/net/protocol'],
    packages: THREE,
  },
  {
    name: 'scene',
    path: 'src/scene',
    may: ['src/match', 'src/domain', 'src/vfx', 'src/quality', 'src/settings', 'src/ui/tokens', 'src/lib', 'src/core'],
    mayNot: ['src/net/protocol'],
  },
  ...CARD_BACKS_2D.map((path) => ({
    name: 'scene/cardBacks 2D (three-free)',
    path,
    family: path,
    may: [...CARD_BACKS_2D, 'src/settings', 'src/ui', 'src/domain', 'src/core'],
    packages: THREE,
    typePackages: true,
  })),
  {
    // Not audio: match sounds are audio/match's (rule 6); UI clicks go through ui/sound.
    name: 'hud',
    path: 'src/hud',
    may: ['src/match', 'src/domain', 'src/ui', 'src/scene/anchors', 'src/settings', 'src/core'],
    packages: THREE,
    typePackages: true, // reading anchors may need three's types, never three objects
  },
  {
    name: 'screens',
    path: 'src/screens',
    may: ['*'],
    mayNot: ['src/net/protocol', 'src/dev'],
    lazy: ['src/scene', 'src/vfx/runtime'],
    eager: ['src/scene/cardBacks/catalog', 'src/scene/cardBacks/preview'], // three-free, see CARD_BACKS_2D
    packages: THREE,
    typePackages: true,
  },
  { name: 'data', path: 'src/data', may: ['src/domain/types', 'src/core'], packages: FRAMEWORKS },
  { name: 'data/react', path: 'src/data/react', may: ['src/domain/types', 'src/core'], packages: THREE },
  { name: 'ui', path: 'src/ui', may: ['src/core'], packages: THREE },
  // audio/: settings, core, howler. React only in audio/react.ts and audio/dev/.
  {
    name: 'audio',
    path: 'src/audio',
    may: ['src/settings', 'src/core'],
    mayNot: ['src/audio/react', 'src/audio/dev'],
    packages: FRAMEWORKS,
  },
  { name: 'audio/react', path: 'src/audio/react', may: ['src/settings', 'src/core'], packages: THREE },
  { name: 'audio/dev', path: 'src/audio/dev', may: ['src/settings', 'src/core'], packages: THREE },
  {
    // Cue → sound binding: cue and store types, pure vfx data, board dimensions for panning.
    name: 'audio/match',
    path: 'src/audio/match',
    may: ['src/settings', 'src/core', 'src/domain', 'src/vfx/registry', 'src/vfx/catalog', 'src/vfx/types', 'src/scene/layout/dimensions'],
    types: ['src/match/cues', 'src/match/store'],
    mayNot: ['src/audio/react', 'src/audio/dev'],
    packages: FRAMEWORKS,
  },
  { name: 'settings', path: 'src/settings', may: ['src/core'], packages: THREE },
  { name: 'quality', path: 'src/quality', may: ['src/settings', 'src/core'], packages: THREE },
  {
    name: 'legal',
    path: 'src/legal',
    may: ['src/ui', 'src/data', 'src/core'],
    mayNot: ['src/data/supabase', 'src/net'],
    packages: THREE,
  },
  { name: 'lib', path: 'src/lib', may: [] },
  { name: 'app', path: 'src/app', may: ['*'] },
  { name: 'dev', path: 'src/dev', may: ['*'] },
  // Legacy may import itself and lib/, never 2.0 code.
  ...LEGACY.map((path) => ({ name: 'legacy 1.x', path, family: path, may: [...LEGACY, 'src/lib'] })),
];

const LAYER_OPTIONS = {
  root: import.meta.dirname,
  shared: ['src/assets'],
  legacy: LEGACY,
  exempt: ['\\.(test|spec)\\.[cm]?[jt]sx?$', '^src/test/', '/__fixtures__/'],
  layers: LAYERS,
  only: [
    { package: '@supabase/supabase-js', paths: ['src/data/supabase'], why: 'ARCHITECTURE §2.1 rule 2' },
    { package: 'socket.io-client', paths: ['src/net'], why: 'sockets live in net/protocol and net/session' },
    { package: 'howler', paths: ['src/audio'], why: 'everything else plays sounds through audio()' },
  ],
  // Violations already on remake-2.0. They are warnings (mysteria/layers-baseline) so the gate
  // stays green until the owner fixes them; delete the entry in the same commit as the fix.
  // Never add an entry for new code — fix the import instead.
  // Entry shape: { file: 'src/x/y.ts', target: 'src/z/w' | 'package', owner: 'WP-… (why)' }.
  baseline: [],
};

// Modules that must run in plain Node (no browser, no Vite): browser-only globals and Vite's
// import.meta extensions are errors there. Node ≥ 22 has navigator/localStorage, data never needs them.
const BROWSER_ONLY_GLOBALS = [
  ...Object.keys(globals.browser).filter((name) => !(name in globals['shared-node-browser']) && !(name in globals.node)),
  'navigator',
  'localStorage',
  'sessionStorage',
];
const NODE_RUNNABLE = ['src/vfx/catalog/**/*.{ts,tsx,js,mjs}'];
const NODE_RUNNABLE_WHY = 'runs in plain Node (match/react injects it into createMatch)';

// Raw-HTML sinks. Server strings (names, chat, notifications, logs) are plain text in 2.0.
const NO_RAW_HTML = [
  {
    selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
    message: 'No dangerouslySetInnerHTML in 2.0 code (XSS, ARCHITECTURE §10.2): render text as React children.',
  },
  {
    selector: "Property[key.name='dangerouslySetInnerHTML']",
    message: 'No dangerouslySetInnerHTML in 2.0 code (XSS, ARCHITECTURE §10.2): render text as React children.',
  },
  {
    selector: "AssignmentExpression > MemberExpression.left[property.name=/^(innerHTML|outerHTML)$/]",
    message: 'No innerHTML/outerHTML in 2.0 code (XSS): use textContent or React.',
  },
  {
    selector: "CallExpression > MemberExpression.callee[property.name='insertAdjacentHTML']",
    message: 'No insertAdjacentHTML in 2.0 code (XSS): use textContent or React.',
  },
  {
    selector: "CallExpression > MemberExpression.callee[object.name='document'][property.name=/^(write|writeln)$/]",
    message: 'No document.write in 2.0 code (XSS): use textContent or React.',
  },
];

export default defineConfig([
  globalIgnores(['dist', 'build', 'coverage', 'node_modules', 'test-results', 'playwright-report']),

  // Legacy game code (pre-remake JS/JSX). Linted with a relaxed set so the gate stays green
  // without rewriting it: rules that catch real breakage (undefined names, hook misuse, syntax
  // hazards from eslint:recommended) stay errors; style/clean-up rules the old code violates are off.
  // All NEW code is TS/TSX and gets the strict block below.
  {
    files: ['src/**/*.{js,jsx}'],
    extends: [js.configs.recommended],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.browser,
        __MYSTERIA_3D_SANDBOX__: 'readonly',
        __MYSTERIA_V2_OPT_IN__: 'readonly',
        __APP_VERSION__: 'readonly',
      },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      'no-unused-vars': 'off',
      'no-case-declarations': 'off',
      'react-hooks/rules-of-hooks': 'error',
    },
  },

  // New remake code (TS/TSX): strict.
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat['recommended-latest'],
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 'latest',
      globals: globals.browser,
    },
  },

  // Module boundaries (ARCHITECTURE §2.1) for everything under src/, legacy included.
  {
    files: ['src/**/*.{js,jsx,ts,tsx,mjs}'],
    plugins: { mysteria: layers },
    rules: {
      'mysteria/layers': ['error', LAYER_OPTIONS],
      'mysteria/layers-baseline': ['warn', { ...LAYER_OPTIONS, mode: 'baseline' }],
    },
  },

  // No raw HTML in any non-legacy code.
  {
    files: ['**/*.{js,jsx,ts,tsx,mjs}'],
    ignores: LEGACY_GLOBS,
    rules: { 'no-restricted-syntax': ['error', ...NO_RAW_HTML] },
  },

  // Plain-Node data modules: no DOM/browser globals, no import.meta.glob/env (Vite-only).
  {
    files: NODE_RUNNABLE,
    ignores: ['**/*.{test,spec}.*'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...BROWSER_ONLY_GLOBALS.map((name) => ({ name, message: `No browser globals here: this module ${NODE_RUNNABLE_WHY}.` })),
      ],
      'no-restricted-syntax': [
        'error',
        ...NO_RAW_HTML,
        {
          selector: "MemberExpression[object.type='MetaProperty'][property.name=/^(glob|env|hot)$/]",
          message: `No import.meta.glob/env/hot here (Vite-only): this module ${NODE_RUNNABLE_WHY}.`,
        },
      ],
    },
  },

  // Node-side config and tooling files.
  {
    files: ['*.config.{js,ts,mjs}'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['tools/**/*.{js,mjs,cjs}'],
    extends: [js.configs.recommended],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.node },
  },
]);
