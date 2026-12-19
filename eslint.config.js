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
    // Table: vfx, scene (anchors, materials), quality; "match internals other than cues" are
    // off limits — match/react is the public binding the runtime subscribes through.
    may: ['src/scene/anchors', 'src/scene/materials', 'src/quality', 'src/match/cues', 'src/match/react', 'src/domain', 'src/core'],
  },
  {
    name: 'match',
    path: 'src/match',
    may: ['src/domain', 'src/net', 'src/vfx', 'src/core'],
    mayNot: ['src/net/protocol', 'src/vfx/runtime', 'src/match/react'],
    packages: FRAMEWORKS,
  },
  {
    name: 'match/react',
    path: 'src/match/react',
    may: ['src/domain', 'src/net', 'src/vfx', 'src/core'],
    mayNot: ['src/net/protocol', 'src/vfx/runtime'],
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
  { name: 'audio', path: 'src/audio', may: ['src/settings', 'src/core'], packages: THREE },
  // quality/ and settings/ share one row of the table: each may use the other.
  { name: 'quality', path: 'src/quality', may: ['src/settings', 'src/core'], packages: THREE },
  { name: 'settings', path: 'src/settings', may: ['src/quality', 'src/core'], packages: THREE },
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
    selector: "CallExpression > MemberExpression.callee[property.name=/^(insertAdjacentHTML|write|writeln)$/]",
    message: 'No insertAdjacentHTML / document.write in 2.0 code (XSS): use textContent or React.',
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
    rules: { 'mysteria/layers': ['error', LAYER_OPTIONS] },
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
