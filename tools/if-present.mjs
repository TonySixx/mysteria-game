#!/usr/bin/env node
// Runs a Node script only when the file it depends on exists (owner: tooling). Used by the
// package.json scripts whose implementation is delivered by another work package, so that
// `npm run build` (which runs legal:check first) and `npm run e2e` keep working until then.
//
//   node tools/if-present.mjs [--needs <file>] <script.mjs> [args…]
//
// Without --needs the script itself is the file that must exist. Extra arguments given to npm
// (`npm run e2e -- --project chromium`) are appended. Exit code: the script's, or 0 when skipped.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const argv = process.argv.slice(2);
let needs = null;
if (argv[0] === '--needs') {
  needs = argv[1];
  argv.splice(0, 2);
}
const [script, ...args] = argv;
if (!script) {
  console.error('usage: node tools/if-present.mjs [--needs <file>] <script.mjs> [args…]');
  process.exit(2);
}
const required = needs ?? script;
const task = process.env.npm_lifecycle_event ? `npm run ${process.env.npm_lifecycle_event}` : script;

if (!existsSync(resolve(required))) {
  console.log(`${task}: skipped — ${required} does not exist on this branch yet (see docs/DEV.md §6).`);
  process.exit(0);
}

const result = spawnSync(process.execPath, [script, ...args], { stdio: 'inherit' });
if (result.error) {
  console.error(`${task}: could not start ${script}: ${result.error.message}`);
  process.exit(2);
}
process.exit(result.status ?? 1);
