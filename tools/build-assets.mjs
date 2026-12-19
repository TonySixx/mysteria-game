#!/usr/bin/env node
// Blender -> GLB asset pipeline (owner: WP-ASSET-PIPELINE). Docs: docs/ASSETS.md.
//
//   npm run assets:build -- <set> [<set>…] [--only make_x] [--preview] [--jobs n] [--verbose]
//   npm run assets:check [-- <set>…] [--json]
//   npm run assets:preview -- <file.glb | set> [--out dir] [--size px]
//   node tools/build-assets.mjs selftest      (library determinism + checks, temp dir only)
//
// Sets are the folders tools/blender/<set>/ with make_*.py scripts (outputs go to
// src/assets/models/<set>/); `sandbox` is tools/blender/make_sandbox_gem.py
// (src/assets/models/sandbox-gem.glb). Blender: $BLENDER_PATH, else the default install path,
// else `blender` on PATH. Node built-ins only.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import {
  MODELS_DIR,
  REPO_ROOT,
  checkGlb,
  listGlbs,
  loadBudgets,
  loadSetDeclarations,
  loadSlots,
  rel,
} from './blender/_lib/glb.mjs';

const BLENDER_DIR = join(REPO_ROOT, 'tools', 'blender');
const LIB_DIR = join(BLENDER_DIR, '_lib');
const SANDBOX_SCRIPT = join(BLENDER_DIR, 'make_sandbox_gem.py');

const HELP = `Mysteria asset pipeline (docs/ASSETS.md)

  npm run assets:build -- <set>… [options]   run tools/blender/<set>/make_*.py headless, then check
      --only <make_x>         only the script with this file name (make_x or make_x.py); repeatable
      --preview               also render a contact sheet PNG per exported GLB
      --preview-dir <dir>     where previews go (default: <tmp>/mysteria-asset-previews/<set>/)
      --jobs <n>              parallel Blender processes (default: min(4, cores / 2))
      --verbose               print the full Blender output
      --no-check              skip assets:check afterwards
      --keep-going            export even when the in-Blender validation fails (debugging only)
      (no set = every set)

  npm run assets:check [-- <set>…] [--json]   validate GLBs in src/assets/models (all sets by default)

  npm run assets:preview -- <file.glb|set>… [--out <dir>] [--size <px>] [--art <image>]
      contact sheet: 6 turntable views + top + game camera, toon-ish light, outlines

  node tools/build-assets.mjs selftest        library self-test (builds twice, compares bytes)

Sets: ${listSets().join(', ') || '(none yet)'}
Blender: $BLENDER_PATH or "C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe"`;

// ---------------------------------------------------------------- sets and Blender

function listSets() {
  const sets = existsSync(SANDBOX_SCRIPT) ? ['sandbox'] : [];
  if (!existsSync(BLENDER_DIR)) return sets;
  for (const entry of readdirSync(BLENDER_DIR).sort()) {
    const dir = join(BLENDER_DIR, entry);
    if (entry.startsWith('_') || entry.startsWith('.') || !statSync(dir).isDirectory()) continue;
    if (readdirSync(dir).some((f) => /^make_.*\.py$/.test(f))) sets.push(entry);
  }
  return sets;
}

function setScripts(set) {
  if (set === 'sandbox') return { scripts: [SANDBOX_SCRIPT], outDir: MODELS_DIR, glbDir: MODELS_DIR, flat: true };
  const dir = join(BLENDER_DIR, set);
  if (!existsSync(dir)) throw new UsageError(`unknown set '${set}' (sets: ${listSets().join(', ')})`);
  const scripts = readdirSync(dir).filter((f) => /^make_.*\.py$/.test(f)).sort().map((f) => join(dir, f));
  return { scripts, outDir: join(MODELS_DIR, set), glbDir: join(MODELS_DIR, set), flat: false };
}

function findBlender() {
  const candidates = [
    process.env.BLENDER_PATH,
    'C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe',
    'C:\\Program Files\\Blender Foundation\\Blender 5.1\\blender.exe',
    'C:\\Program Files\\Blender Foundation\\Blender 5.0\\blender.exe',
    '/Applications/Blender.app/Contents/MacOS/Blender',
    '/usr/bin/blender',
    '/snap/bin/blender',
  ].filter(Boolean);
  for (const c of candidates) if (existsSync(c)) return c;
  return 'blender';
}

class UsageError extends Error {}

function runBlender(blender, script, args, { verbose, label }) {
  return new Promise((resolvePromise) => {
    const argv = ['-b', '--factory-startup', '--python-exit-code', '1', '-P', script, '--', ...args];
    const child = spawn(blender, argv, { cwd: REPO_ROOT, windowsHide: true });
    let out = '';
    const onData = (chunk) => {
      const text = chunk.toString();
      out += text;
      if (verbose) process.stdout.write(text.replace(/^/gm, `[${label}] `));
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (e) => resolvePromise({ code: 127, out: `${out}\ncannot start Blender (${blender}): ${e.message}` }));
    child.on('close', (code) => resolvePromise({ code: code ?? 1, out }));
  });
}

/** The lines of a Blender log worth showing when not verbose. */
function interesting(out) {
  const lines = out.split(/\r?\n/);
  const keep = [];
  let inTrace = false;
  for (const line of lines) {
    if (/^Traceback/.test(line)) inTrace = true;
    if (inTrace || /^\[(asset|preview|selftest)\]|^\s+- |Error|error:|warning:|WARNING/.test(line)) keep.push(line);
    if (inTrace && /^\w*(Error|Exception|Exit)\b/.test(line)) inTrace = false;
  }
  return keep;
}

async function pool(items, jobs, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(jobs, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

// ---------------------------------------------------------------- argument parsing

function parseArgs(argv) {
  const opts = { _: [], only: [], preview: false, verbose: false, check: true, keepGoing: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      if (i + 1 >= argv.length) throw new UsageError(`${a} needs a value`);
      return argv[++i];
    };
    if (a === '--only') opts.only.push(val().replace(/\.py$/, ''));
    else if (a === '--preview') opts.preview = true;
    else if (a === '--preview-dir' || a === '--out') opts.outDir = resolve(val());
    else if (a === '--jobs') opts.jobs = Math.max(1, Number(val()) || 1);
    else if (a === '--size') opts.size = Number(val());
    else if (a === '--art') opts.art = resolve(val());
    else if (a === '--verbose') opts.verbose = true;
    else if (a === '--no-check') opts.check = false;
    else if (a === '--keep-going') opts.keepGoing = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (a.startsWith('--')) throw new UsageError(`unknown option ${a}`);
    else opts._.push(a);
  }
  return opts;
}

// ---------------------------------------------------------------- check

async function makeContext() {
  return { budgets: loadBudgets(), slots: await loadSlots(), declarations: loadSetDeclarations() };
}

function glbsForSets(sets) {
  if (!sets.length) return listGlbs(MODELS_DIR);
  const files = [];
  for (const set of sets) {
    const { glbDir, flat } = setScripts(set);
    if (flat) files.push(...readdirSync(glbDir).filter((f) => f.endsWith('.glb')).map((f) => join(glbDir, f)));
    else files.push(...listGlbs(glbDir));
  }
  return files.sort();
}

const fmtBox = (s) => {
  if (!s || !Number.isFinite(s.bbox.min[0])) return '-';
  const size = s.bbox.max.map((v, i) => v - s.bbox.min[i]);
  return `${size.map((v) => v.toFixed(2)).join('x')} (y ${s.bbox.min[1].toFixed(2)}..${s.bbox.max[1].toFixed(2)})`;
};

function printReport(results) {
  const rows = results.map(({ path, r }) => {
    const s = r.stats;
    const tex = s ? s.images.map((i) => (i.size ? `${i.size.w}` : '?')).join('/') || '-' : '-';
    return [
      rel(path),
      r.category ?? '?',
      s ? `${s.triangles}${r.budget ? `/${r.budget}` : ''}` : '-',
      s ? String(s.outlineTriangles) : '-',
      s ? String(s.materials.length) : '-',
      tex,
      s ? `${(s.bytes / 1024).toFixed(1)}` : '-',
      fmtBox(s),
      r.errors.length ? `FAIL (${r.errors.length})` : r.warnings.length ? `ok, ${r.warnings.length} warn` : 'ok',
    ];
  });
  const head = ['GLB', 'category', 'tris/budget', 'outline', 'mats', 'tex px', 'KiB', 'bbox w x h x d (m)', 'status'];
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cols) => cols.map((c, i) => c.padEnd(widths[i])).join('  ');
  console.log(line(head));
  console.log(widths.map((w) => '-'.repeat(w)).join('  '));
  for (const row of rows) console.log(line(row));
  for (const { path, r } of results) {
    if (!r.errors.length && !r.warnings.length) continue;
    console.log(`\n${rel(path)}`);
    for (const e of r.errors) console.log(`  ERROR   ${e}`);
    for (const w of r.warnings) console.log(`  warning ${w}`);
  }
}

async function check(sets, opts) {
  const ctx = await makeContext();
  const files = glbsForSets(sets);
  if (!files.length) {
    console.log(`assets:check: no GLBs found${sets.length ? ` for ${sets.join(', ')}` : ''}`);
    return 0;
  }
  const results = files.map((path) => ({ path, r: checkGlb(path, ctx) }));
  if (opts.json) {
    console.log(JSON.stringify(results.map(({ path, r }) => ({
      glb: rel(path), category: r.category, budget: r.budget, triangles: r.stats?.triangles, outlineTriangles: r.stats?.outlineTriangles,
      materials: r.stats?.materials.map((m) => m.name), textures: r.stats?.images.map((i) => i.size), bytes: r.stats?.bytes,
      bbox: r.stats?.bbox, errors: r.errors, warnings: r.warnings,
    })), null, 2));
  } else {
    printReport(results);
  }
  const failed = results.filter(({ r }) => r.errors.length).length;
  console.log(`\nassets:check: ${results.length} GLB(s), ${failed} failing (slots from ${ctx.slots.source === 'import' ? 'slots.ts' : 'slots.ts (regex)'})`);
  return failed ? 1 : 0;
}

// ---------------------------------------------------------------- build

async function build(sets, opts) {
  const blender = findBlender();
  const chosen = sets.length ? sets : listSets();
  const jobs = opts.jobs ?? Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)));
  const tasks = [];
  for (const set of chosen) {
    const { scripts, outDir } = setScripts(set);
    const picked = opts.only.length ? scripts.filter((s) => opts.only.includes(basename(s, '.py'))) : scripts;
    if (!picked.length) console.log(`[${set}] no scripts${opts.only.length ? ` matching ${opts.only.join(', ')}` : ''}`);
    for (const script of picked) tasks.push({ set, script, outDir });
  }
  if (!tasks.length) return 0;
  const tmp = mkdtempSync(join(tmpdir(), 'mysteria-assets-'));
  console.log(`assets:build: ${tasks.length} script(s) with ${blender}, ${jobs} job(s)`);
  const started = Date.now();
  const results = await pool(tasks, jobs, async (task, i) => {
    mkdirSync(task.outDir, { recursive: true });
    const report = join(tmp, `report-${i}.jsonl`);
    const label = `${task.set}/${basename(task.script)}`;
    const args = ['--out', task.outDir, '--report', report];
    if (opts.keepGoing) args.push('--keep-going');
    const t0 = Date.now();
    const { code, out } = await runBlender(blender, task.script, args, { verbose: opts.verbose, label });
    const exported = existsSync(report)
      ? readFileSync(report, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
      : [];
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    if (!opts.verbose) {
      const lines = interesting(out);
      console.log(`[${label}] ${code === 0 ? 'ok' : `FAILED (exit ${code})`} in ${secs}s`);
      for (const l of lines) console.log(`    ${l}`);
      if (code !== 0 && !lines.length) console.log(out.split(/\r?\n/).slice(-30).map((l) => `    ${l}`).join('\n'));
    }
    return { ...task, code, exported };
  });
  const failed = results.filter((r) => r.code !== 0);
  // Stale outputs: GLBs in a fully rebuilt set folder that no script wrote.
  if (!opts.only.length) {
    for (const set of chosen) {
      if (set === 'sandbox') continue;
      const produced = new Set(results.filter((r) => r.set === set).flatMap((r) => r.exported.map((e) => resolve(REPO_ROOT, e.glb))));
      for (const f of listGlbs(join(MODELS_DIR, set))) {
        if (!produced.has(resolve(f))) console.log(`[${set}] warning: ${rel(f)} was not produced by any script of this set (stale? delete it or restore its script)`);
      }
    }
  }
  rmSync(tmp, { recursive: true, force: true });
  console.log(`assets:build: ${results.length - failed.length}/${results.length} script(s) ok in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  let status = failed.length ? 1 : 0;
  const glbs = results.flatMap((r) => r.exported.map((e) => ({ set: r.set, glb: resolve(REPO_ROOT, e.glb) })));
  if (opts.preview && glbs.length) {
    status = (await previewFiles(glbs, opts, blender)) || status;
  }
  if (opts.check) {
    console.log('');
    status = (await check(chosen, opts)) || status;
  }
  return status;
}

// ---------------------------------------------------------------- preview

async function previewFiles(items, opts, blender = findBlender()) {
  const jobs = opts.jobs ?? Math.max(1, Math.min(3, Math.floor(availableParallelism() / 3)));
  const results = await pool(items, jobs, async ({ set, glb }) => {
    const outDir = opts.outDir ?? join(tmpdir(), 'mysteria-asset-previews', set);
    mkdirSync(outDir, { recursive: true });
    const png = join(outDir, `${basename(glb, '.glb')}.png`);
    const args = [glb, png];
    if (opts.size) args.push('--size', String(opts.size));
    if (opts.art) args.push('--art', opts.art);
    const { code, out } = await runBlender(blender, join(LIB_DIR, 'preview.py'), args, { verbose: opts.verbose, label: `preview ${basename(glb)}` });
    if (code === 0) console.log(`[preview] ${png}`);
    else console.log(`[preview] FAILED ${rel(glb)} (exit ${code})\n${interesting(out).join('\n') || out.split(/\r?\n/).slice(-20).join('\n')}`);
    return code;
  });
  return results.some((c) => c !== 0) ? 1 : 0;
}

async function preview(targets, opts) {
  if (!targets.length) throw new UsageError('assets:preview needs a GLB path or a set name');
  const items = [];
  for (const t of targets) {
    if (t.toLowerCase().endsWith('.glb')) {
      const p = resolve(t);
      if (!existsSync(p)) throw new UsageError(`no such file: ${t}`);
      items.push({ set: basename(resolve(p, '..')), glb: p });
    } else {
      for (const glb of glbsForSets([t])) items.push({ set: t, glb });
    }
  }
  if (!items.length) throw new UsageError(`no GLBs for ${targets.join(', ')}`);
  return previewFiles(items, opts);
}

// ---------------------------------------------------------------- selftest

async function selftest(opts) {
  const blender = findBlender();
  const script = join(LIB_DIR, 'selftest.py');
  const dirs = [mkdtempSync(join(tmpdir(), 'mysteria-selftest-a-')), mkdtempSync(join(tmpdir(), 'mysteria-selftest-b-'))];
  for (const dir of dirs) {
    const { code, out } = await runBlender(blender, script, ['--out', dir], { verbose: opts.verbose, label: 'selftest' });
    for (const l of interesting(out)) console.log(`    ${l}`);
    if (code !== 0) {
      console.log(`selftest: Blender run FAILED (exit ${code})\n${out.split(/\r?\n/).slice(-30).join('\n')}`);
      return 1;
    }
  }
  const hash = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
  const files = readdirSync(dirs[0]).filter((f) => f.endsWith('.glb')).sort();
  let status = 0;
  for (const f of files) {
    const same = existsSync(join(dirs[1], f)) && hash(join(dirs[0], f)) === hash(join(dirs[1], f));
    console.log(`selftest: ${f} ${same ? 'byte-identical across two builds' : 'DIFFERS between two builds'}`);
    if (!same) status = 1;
  }
  const ctx = await makeContext();
  for (const f of files) {
    const r = checkGlb(join(dirs[0], f), ctx);
    const unexpected = r.errors.filter((e) => !/source script|not registered/.test(e));
    console.log(`selftest: check ${f}: ${unexpected.length ? `FAIL\n  ${unexpected.join('\n  ')}` : 'ok'}`);
    if (unexpected.length) status = 1;
  }
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  console.log(`selftest: ${status ? 'FAILED' : 'passed'}`);
  return status;
}

// ---------------------------------------------------------------- main

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  let opts;
  try {
    opts = parseArgs(rest);
  } catch (e) {
    console.error(e.message);
    return 2;
  }
  if (!command || command === 'help' || opts.help) {
    console.log(HELP);
    return command ? 0 : 2;
  }
  try {
    if (command === 'build') return await build(opts._, opts);
    if (command === 'check') return await check(opts._, opts);
    if (command === 'preview') return await preview(opts._, opts);
    if (command === 'selftest') return await selftest(opts);
    console.error(`unknown command '${command}'\n\n${HELP}`);
    return 2;
  } catch (e) {
    if (e instanceof UsageError) {
      console.error(e.message);
      return 2;
    }
    throw e;
  }
}

process.exitCode = await main();
