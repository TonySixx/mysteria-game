import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';
import { defineConfig, globalIgnores } from 'eslint/config';

export default defineConfig([
  globalIgnores(['dist', 'build', 'coverage', 'node_modules']),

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
  {
    // `_CombatLog` is a component wrapped in memo(); its underscore name trips the hooks naming heuristic.
    files: ['src/components/CombatLog.jsx'],
    rules: { 'react-hooks/rules-of-hooks': 'off' },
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

  // Node-side config and tooling files.
  {
    files: ['*.config.{js,ts}'],
    languageOptions: { globals: globals.node },
  },
]);
