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
  'src/three',
];
const LEGACY_GLOBS = LEGACY.map((p) => (/\.[a-z]+$/.test(p) ? p : `${p}/**`));

// Package groups for the framework-free layers.
const REACT = ['react', 'react-dom', '@react-three/', 'framer-motion', 'styled-components', '@hello-pangea/dnd', 'use-sound', 'react-icons'];
const THREE = ['three', '@react-three/', 'postprocessing', 'troika-three-text'];
const FRAMEWORKS = [...REACT, ...THREE];

/**
 * ARCHITECTURE §2.1 "who may import whom" as data. Prefixes are repo-relative; a prefix covers
 * the file with any extension and everything below it. Same-module imports (src/match/** inside
 * src/match/**) are always allowed unless `mayNot` says otherwise; src/assets is open to all.
 * Tests, fixtures and src/test/ are exempt (integration tests cross layers on purpose).
 * Changing a line here means changing ARCHITECTURE §2.1 in the same commit.
 */
const LAYERS = [
  { name: 'core', path: 'src/core', may: [], packages: FRAMEWORKS },
  { name: 'domain', path: 'src/domain', may: ['src/core'], packages: FRAMEWORKS },
  { name: 'net', path: 'src/net', may: ['src/domain', 'src/core'], packages: FRAMEWORKS },
  {
    name: 'vfx (data)',
    path: 'src/vfx',
    may: ['src/domain/types', 'src/core'],
    mayNot: ['src/vfx/runtime'],
    packages: FRAMEWORKS,
  },
  {
    name: 'vfx/runtime',
    path: 'src/vfx/runtime',
    // Table: vfx, scene (anchors, materials), quality; of match only the cues. domain and core
    // are the shared base every layer builds on.
    may: ['src/scene/anchors', 'src/scene/materials', 'src/quality', 'src/match/cues', 'src/domain', 'src/core'],
  },
  {
    // "vfx (timings only)": effect types and the pure card → effect catalog. Not vfx/registry:
    // its import.meta.glob ties match code to Vite (timings must be injected or looked up).
    name: 'match',
    path: 'src/match',
    may: ['src/domain', 'src/net', 'src/vfx/types', 'src/vfx/catalog', 'src/core'],
    mayNot: ['src/net/protocol', 'src/match/react'],
    packages: FRAMEWORKS,
  },
  {
    name: 'match/react',
    path: 'src/match/react',
    may: ['src/domain', 'src/net', 'src/vfx/types', 'src/vfx/catalog', 'src/core'],
    mayNot: ['src/net/protocol'],
    packages: THREE,
  },
  {
    name: 'scene',
    path: 'src/scene',
    may: ['src/match', 'src/domain', 'src/vfx', 'src/quality', 'src/settings', 'src/ui/tokens', 'src/lib', 'src/core'],
    mayNot: ['src/net/protocol'],
  },
  {
    name: 'hud',
    path: 'src/hud',
    may: ['src/match', 'src/domain', 'src/ui', 'src/scene/anchors', 'src/audio', 'src/settings', 'src/core'],
    packages: THREE,
    typePackages: true, // reading anchors may need three's types, never three objects
  },
  {
    name: 'screens',
    path: 'src/screens',
    may: ['*'],
    mayNot: ['src/net/protocol', 'src/dev'],
    lazy: ['src/scene', 'src/vfx/runtime'],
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
    may: [
      'src/settings',
      'src/core',
      'src/match/cues',
      'src/match/store',
      'src/domain',
      'src/vfx/registry',
      'src/vfx/catalog',
      'src/vfx/types',
      'src/scene/layout/dimensions',
    ],
    mayNot: ['src/audio/react', 'src/audio/dev'],
    packages: FRAMEWORKS,
  },
  // quality/ and settings/ may import core only (no cycle between them).
  { name: 'quality', path: 'src/quality', may: ['src/core'], packages: THREE },
  { name: 'settings', path: 'src/settings', may: ['src/core'], packages: THREE },
  { name: 'legal', path: 'src/legal', may: ['src/ui', 'src/core'], packages: THREE },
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
  baseline: [
    { file: 'src/quality/qualityStore.ts', target: 'src/settings/settingsStore', owner: 'WP-RENDER (quality ↔ settings cycle, review L1)' },
    { file: 'src/settings/settingsStore.ts', target: 'src/quality/tiers', owner: 'WP-UI (quality ↔ settings cycle, review L1)' },
    { file: 'src/match/director/Director.ts', target: 'src/vfx/registry', owner: 'WP-MATCH (inject effect timings, review L1)' },
    { file: 'src/match/MatchController.ts', target: 'src/vfx/registry', owner: 'WP-MATCH (inject effect timings, review L1)' },
    { file: 'src/vfx/runtime/VfxLayer.tsx', target: 'src/match/react/matchContext', owner: 'WP-VFX-CORE (receive cues from scene, review L1)' },
  ],
};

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
      globals: { ...globals.browser, __MYSTERIA_3D_SANDBOX__: 'readonly' },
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
