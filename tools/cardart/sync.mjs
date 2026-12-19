#!/usr/bin/env node
// Card-art variants (WP-CARDART, ARCHITECTURE §6.9). Copies the owner-approved upscaled art from
// the staging area into the client:
//
//   remake-design/staging/card-art/{512,1024}/<name>.webp   (manifest.json beside them)
//     -> src/assets/images/card-art/{512,1024}/<name>.webp
//
// The 1024 px masters (PNG) are NOT shipped. The legacy 256 px files in src/assets/images stay
// untouched and remain the 256 variant. The copy is byte-exact and repeatable: files are
// compared by SHA-256, stale variants (no longer in the manifest) are removed, and `--check`
// only reports (exit 1 when the client is out of date), so it can run in CI.
//
//   node tools/cardart/sync.mjs [--from <staging/card-art>] [--check] [--verbose]
//
// The staging folder is found automatically by walking up from the repository (it lives in the
// design repo next to the game checkout); `--from` or MYSTERIA_CARDART_STAGING override it.

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TARGET = join(REPO, 'src', 'assets', 'images', 'card-art');
const LEGACY = join(REPO, 'src', 'assets', 'images');
export const SIZES = [512, 1024];
/** Manifest categories shipped to the client. `unused` (old hero placeholders) is not. */
export const SHIPPED_CATEGORIES = ['card-art', 'token-art', 'hero-portrait', 'hero-power-icon', 'pack', 'card-back'];
const NAME_RE = /^[a-z0-9][a-z0-9_-]*$/;

function parseArgs(argv) {
  const args = { from: process.env.MYSTERIA_CARDART_STAGING ?? null, check: false, verbose: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--from') args.from = argv[++i];
    else if (a === '--check') args.check = true;
    else if (a === '--verbose' || a === '-v') args.verbose = true;
    else if (a === '--help' || a === '-h') args.help = true;
    else throw new Error(`unknown argument ${a}`);
  }
  return args;
}

function findStaging() {
  for (let dir = REPO; ; dir = dirname(dir)) {
    const candidate = join(dir, 'remake-design', 'staging', 'card-art');
    if (existsSync(join(candidate, 'manifest.json'))) return candidate;
    if (dirname(dir) === dir) return null;
  }
}

const sha256 = async (path) => createHash('sha256').update(await readFile(path)).digest('hex');

async function hashOrNull(path) {
  try {
    return await sha256(path);
  } catch {
    return null;
  }
}

/** Plan: every (name, size) the client should contain, with its staging source. */
export function planFromManifest(manifest, staging) {
  const plan = [];
  const problems = [];
  for (const [name, entry] of Object.entries(manifest.files ?? {})) {
    if (!SHIPPED_CATEGORIES.includes(entry.category)) continue;
    if (!NAME_RE.test(name)) problems.push(`${name}: not a valid asset name`);
    for (const size of SIZES) {
      const out = entry.outputs?.[String(size)];
      if (!out || out.format !== 'webp') {
        problems.push(`${name}: manifest has no ${size} webp output`);
        continue;
      }
      if (Math.max(...out.size) !== size) problems.push(`${name}: ${size} output is ${out.size.join('x')}`);
      plan.push({ name, size, category: entry.category, source: join(staging, out.path), bytes: out.bytes });
    }
  }
  return { plan, problems };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Usage: node tools/cardart/sync.mjs [--from <staging/card-art>] [--check] [--verbose]');
    return 0;
  }
  const staging = args.from ? resolve(args.from) : findStaging();
  if (!staging || !existsSync(join(staging, 'manifest.json'))) {
    console.error('cardart: staging folder with manifest.json not found (use --from <dir> or MYSTERIA_CARDART_STAGING)');
    return 2;
  }
  const manifest = JSON.parse(await readFile(join(staging, 'manifest.json'), 'utf8'));
  const { plan, problems } = planFromManifest(manifest, staging);

  const legacyNames = new Set((await readdir(LEGACY)).filter((f) => /\.(png|webp|jpe?g)$/i.test(f)).map((f) => f.replace(/\.[^.]+$/, '').toLowerCase()));
  for (const name of new Set(plan.map((p) => p.name))) {
    if (!legacyNames.has(name)) problems.push(`${name}: no legacy 256 px file in src/assets/images (the 256 variant would be missing)`);
  }

  let copied = 0;
  let unchanged = 0;
  let removed = 0;
  let bytes = { 512: 0, 1024: 0 };
  const stale = [];
  for (const item of plan) {
    const dest = join(TARGET, String(item.size), `${item.name}.webp`);
    const src = await hashOrNull(item.source);
    if (src === null) {
      problems.push(`${relative(staging, item.source)}: missing in staging`);
      continue;
    }
    const size = (await stat(item.source)).size;
    if (item.bytes !== undefined && item.bytes !== size) problems.push(`${relative(staging, item.source)}: ${size} bytes, manifest says ${item.bytes}`);
    bytes[item.size] += size;
    const current = await hashOrNull(dest);
    if (current === src) {
      unchanged += 1;
      continue;
    }
    stale.push(relative(REPO, dest));
    if (!args.check) {
      await mkdir(dirname(dest), { recursive: true });
      await copyFile(item.source, dest);
      if ((await sha256(dest)) !== src) problems.push(`${relative(REPO, dest)}: copy does not match the source`);
    }
    copied += 1;
    if (args.verbose) console.log(`${args.check ? 'outdated' : 'copied'} ${relative(REPO, dest)}`);
  }

  const wanted = new Set(plan.map((p) => join(TARGET, String(p.size), `${p.name}.webp`)));
  for (const size of SIZES) {
    const dir = join(TARGET, String(size));
    if (!existsSync(dir)) continue;
    for (const file of await readdir(dir)) {
      const path = join(dir, file);
      if (wanted.has(path)) continue;
      stale.push(relative(REPO, path));
      if (!args.check) await rm(path);
      removed += 1;
      if (args.verbose) console.log(`${args.check ? 'extra' : 'removed'} ${relative(REPO, path)}`);
    }
  }

  const names = new Set(plan.map((p) => p.name)).size;
  const mib = (n) => `${(n / 1048576).toFixed(2)} MiB`;
  console.log(
    `cardart: ${names} arts × ${SIZES.length} sizes from ${staging}\n` +
      `  ${args.check ? 'outdated' : 'copied'} ${copied}, unchanged ${unchanged}, ${args.check ? 'extra' : 'removed'} ${removed}\n` +
      `  shipped: 512 = ${mib(bytes[512])}, 1024 = ${mib(bytes[1024])} (masters not shipped)`,
  );
  for (const p of problems) console.error(`cardart: ERROR ${p}`);
  if (problems.length) return 1;
  if (args.check && stale.length) {
    console.error(`cardart: ${stale.length} file(s) out of date; run node tools/cardart/sync.mjs`);
    return 1;
  }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.error(`cardart: ${err.message}`);
      process.exit(2);
    },
  );
}
