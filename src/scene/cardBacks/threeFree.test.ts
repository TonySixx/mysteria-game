import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * `catalog.ts` and `preview/**` are imported by menu screens without lazy loading (the ESLint
 * screens rule exempts them), so their whole runtime import graph must stay free of three.js,
 * R3F, postprocessing and shaders. Type-only imports are erased and ignored; `import.meta.glob`
 * patterns are followed like imports.
 */
const here = dirname(fileURLToPath(import.meta.url));
const FORBIDDEN = /^(three(\/.*)?|@react-three\/.*|postprocessing|three-stdlib)$|\.glsl(\?raw)?$/;
const CODE = ['.ts', '.tsx', '.js', '.jsx', '.mjs'];

function resolveLocal(from: string, spec: string): string | null {
  const base = resolve(dirname(from), spec);
  if (CODE.some((e) => base.endsWith(e)) && existsSync(base)) return base;
  for (const e of CODE) if (existsSync(base + e)) return base + e;
  for (const e of CODE) if (existsSync(join(base, `index${e}`))) return join(base, `index${e}`);
  return null; // assets (css, webp, glb …) and anything that is not code
}

function globFiles(from: string, pattern: string): string[] {
  // Supports the `./dir/*.ext` form used by the registries (negations handled by the caller).
  const m = /^(.*)\/\*(\.[a-z]+)$/.exec(pattern);
  if (!m) return [];
  const dir = resolve(dirname(from), m[1]);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(m[2]) && !/\.test\.[a-z]+$/.test(f))
    .map((f) => join(dir, f));
}

/** Runtime specifiers of a module (static imports/re-exports, dynamic imports, glob patterns). */
function specifiers(file: string): { bare: string[]; local: string[] } {
  const src = readFileSync(file, 'utf8');
  const bare: string[] = [];
  const local: string[] = [];
  const add = (spec: string) => (spec.startsWith('.') ? local : bare).push(spec);
  const stmt = /^\s*(import|export)\s+(type\s+)?([^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm;
  for (const m of src.matchAll(stmt)) {
    if (m[2]) continue; // `import type` / `export type`
    // `import { type A, type B } from` is erased as well.
    const named = /^\s*\{([^}]*)\}\s*from\s+$/.exec(m[3] ?? '');
    const items = named ? named[1].split(',').map((s) => s.trim()).filter(Boolean) : [];
    if (items.length > 0 && items.every((s) => s.startsWith('type '))) continue;
    add(m[4]);
  }
  for (const m of src.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)) add(m[1]);
  for (const m of src.matchAll(/import\.meta\.glob(?:<[^>]*>)?\(\s*(\[[^\]]*\]|['"][^'"]+['"])/g)) {
    for (const p of m[1].matchAll(/['"]([^'"]+)['"]/g)) if (!p[1].startsWith('!')) local.push(`glob:${p[1]}`);
  }
  return { bare, local };
}

function forbiddenIn(entries: string[]): string[] {
  const seen = new Set<string>();
  const problems: string[] = [];
  const queue = [...entries];
  while (queue.length) {
    const file = queue.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    const { bare, local } = specifiers(file);
    for (const spec of bare) if (FORBIDDEN.test(spec)) problems.push(`${file} imports ${spec}`);
    for (const spec of local) {
      if (FORBIDDEN.test(spec)) problems.push(`${file} imports ${spec}`);
      const targets = spec.startsWith('glob:') ? globFiles(file, spec.slice(5)) : [resolveLocal(file, spec)];
      for (const t of targets) if (t) queue.push(t);
    }
  }
  expect(seen.size).toBeGreaterThan(entries.length - 1);
  return problems;
}

describe('three-free card-back modules (eager imports from menu screens)', () => {
  it('catalog.ts has no three.js in its import graph', () => {
    expect(forbiddenIn([join(here, 'catalog.ts')])).toEqual([]);
  });

  it('preview/** has no three.js in its import graph (registry and all back definitions included)', () => {
    const dir = join(here, 'preview');
    const entries = readdirSync(dir)
      .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f))
      .map((f) => join(dir, f));
    expect(entries.length).toBeGreaterThan(0);
    expect(forbiddenIn(entries)).toEqual([]);
  });

  it('the checker itself catches a three import (material module)', () => {
    expect(forbiddenIn([join(here, 'cardBackMaterial.ts')]).length).toBeGreaterThan(0);
  });
});
