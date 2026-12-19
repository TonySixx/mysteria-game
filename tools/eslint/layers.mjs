// Local ESLint plugin (owner: tooling): enforces the module dependency table of
// docs/ARCHITECTURE.md §2.1 ("who may import whom"). The table itself is configured in
// eslint.config.js; this file only implements the check.
//
// Every import specifier is resolved to a repo-relative path ("src/net/protocol/wire") or a
// package name ("three", "@supabase/supabase-js"). The importing file belongs to the layer with
// the longest matching path prefix; the layer's rules decide whether the target is allowed.
//
// Layer options (all paths are repo-relative prefixes without trailing slash; a prefix matches
// itself, itself + extension, and everything below it):
//   name          label used in messages, e.g. "domain"
//   path          prefix of the files in the layer, e.g. "src/domain"
//   may           prefixes this layer may import from other top-level modules ("*" = any).
//                 Files of the same top-level module (src/match/** for src/match/react/x.ts)
//                 and the shared prefixes are always allowed, except what `mayNot` names
//   mayNot        prefixes denied even when `may` or the same-module rule allows them
//   family        override of the "top-level module" (default: first two path segments)
//   types         prefixes this layer may import with `import type` only
//   lazy          prefixes that may only be imported with dynamic import() or `import type`
//   eager         prefixes under a `lazy` prefix that may be imported statically anyway
//                 (three.js-free modules inside a 3D module; guard them with their own layer)
//   packages      package names/prefixes this layer must not import ("three", "@react-three/")
//   typePackages  true: `import type` from a denied package is allowed
//
// Rule-wide options:
//   root      absolute repo root (eslint.config.js passes import.meta.dirname)
//   shared    prefixes any layer may import (assets)
//   legacy    prefixes of legacy 1.x code: no layer may import them unless `may` names them
//   exempt    regex sources; files matching any of them are not checked (tests, fixtures)
//   only      [{ package, paths: [prefixes], why }]: a package only these paths may import,
//             checked for every non-legacy file in a layer
//   baseline  [{ file, target, owner }]: known violations in delivered code (target = the
//             resolved path without extension, or the package name). In mode 'enforce' they are
//             skipped; register the rule a second time with mode 'baseline' at "warn" to keep
//             them visible until their owner fixes them
//   mode      'enforce' (default) or 'baseline'

import { dirname, relative, resolve, sep } from 'node:path';

const EXT = /\.(?:d\.ts|tsx?|jsx?|mjs|cjs|json)$/;

function toPosix(p) {
  return p.split(sep).join('/');
}

/**
 * A prefix matches the path itself (with or without a file extension on either side) or anything
 * below it: "src/domain/types" matches "src/domain/types.ts" and "src/domain/types/cards".
 */
export function underPrefix(path, prefix) {
  if (path === prefix || path.startsWith(`${prefix}/`)) return true;
  return path.replace(EXT, '') === prefix.replace(EXT, '');
}

function matchesPackage(spec, pkg) {
  return pkg.endsWith('/') ? spec.startsWith(pkg) : spec === pkg || spec.startsWith(`${pkg}/`);
}

function isTypeOnly(node) {
  if (node.importKind === 'type' || node.exportKind === 'type') return true;
  const specifiers = node.specifiers ?? [];
  return (
    specifiers.length > 0 &&
    specifiers.every((s) => s.importKind === 'type' || s.exportKind === 'type')
  );
}

function layerOf(path, layers) {
  let best = null;
  for (const layer of layers) {
    if (underPrefix(path, layer.path) && (!best || layer.path.length > best.path.length)) best = layer;
  }
  return best;
}

const ruleSchema = [
  {
    type: 'object',
    properties: {
      root: { type: 'string' },
      shared: { type: 'array', items: { type: 'string' } },
      legacy: { type: 'array', items: { type: 'string' } },
      exempt: { type: 'array', items: { type: 'string' } },
      only: { type: 'array' },
      layers: { type: 'array' },
      baseline: { type: 'array' },
      mode: { enum: ['enforce', 'baseline'] },
    },
    required: ['root', 'layers'],
    additionalProperties: false,
  },
];

const layersRule = {
  meta: {
    type: 'problem',
    docs: { description: 'Module dependency rules of docs/ARCHITECTURE.md §2.1' },
    schema: ruleSchema,
    messages: {
      layer: '{{from}} must not import {{target}} (ARCHITECTURE §2.1). {{from}} may import: {{allowed}}.',
      denied: '{{from}} must not import {{target}} (ARCHITECTURE §2.1).',
      legacy: '{{from}} must not import legacy 1.x code ({{target}}); 2.0 code stays independent of it (ARCHITECTURE §2.1, §14).',
      lazy: '{{from}} may import {{target}} only lazily (dynamic import() / React.lazy) so three.js stays out of its chunk (ARCHITECTURE §2.3).',
      types: '{{from}} may import only types from {{target}} (`import type`, ARCHITECTURE §2.1).',
      pkg: '{{from}} must not import "{{target}}" (ARCHITECTURE §2.1).',
      only: '"{{target}}" may only be imported in {{paths}}{{why}}.',
      baseline: 'Known boundary violation, to be fixed by {{owner}}: {{detail}}',
    },
  },
  create(context) {
    const opts = context.options[0];
    const root = opts.root;
    const file = toPosix(relative(root, context.filename));
    if (file.startsWith('..')) return {};
    if ((opts.exempt ?? []).some((re) => new RegExp(re).test(file))) return {};
    const layers = opts.layers;
    const layer = layerOf(file, layers);
    if (!layer) return {};
    const shared = opts.shared ?? [];
    const legacy = opts.legacy ?? [];
    const only = opts.only ?? [];
    // Legacy 1.x files only get the layer check (they keep their own Supabase/socket clients).
    const inLegacy = legacy.some((p) => underPrefix(file, p));
    // Top-level module of the importing file: "src/match" for src/match/react/x.ts.
    const family = layer.family ?? file.split('/').slice(0, 2).join('/');
    // Baseline = violations that exist in delivered code and are owned by another work package.
    // mode 'enforce' (error) skips them; mode 'baseline' (warning) reports only them.
    const baselineMode = opts.mode === 'baseline';
    const known = (opts.baseline ?? []).filter((b) => b.file === file);
    const messages = layersRule.meta.messages;

    function report(node, messageId, data, target) {
      const entry = known.find((b) => b.target === target);
      if (baselineMode !== Boolean(entry)) return;
      if (!entry) {
        context.report({ node, messageId, data });
        return;
      }
      const detail = messages[messageId].replace(/\{\{(\w+)\}\}/g, (_, k) => data[k] ?? '');
      context.report({ node, messageId: 'baseline', data: { owner: entry.owner, detail } });
    }

    function check(node, source, dynamic) {
      if (!source || typeof source.value !== 'string') return;
      const raw = source.value.split('?')[0];
      const typeOnly = !dynamic && isTypeOnly(node);

      // Bare specifier: a package.
      if (!raw.startsWith('.') && !raw.startsWith('/')) {
        for (const rule of inLegacy ? [] : only) {
          if (matchesPackage(raw, rule.package) && !rule.paths.some((p) => underPrefix(file, p))) {
            const why = rule.why ? ` (${rule.why})` : '';
            report(source, 'only', { target: raw, paths: rule.paths.join(', '), why }, raw);
            return;
          }
        }
        const denied = (layer.packages ?? []).find((pkg) => matchesPackage(raw, pkg));
        if (denied && !(typeOnly && layer.typePackages)) {
          report(source, 'pkg', { from: layer.name, target: raw }, raw);
        }
        return;
      }
      if (raw.startsWith('/')) return; // public/ URL, not a module dependency

      const target = toPosix(relative(root, resolve(dirname(context.filename), raw)));
      if (target.startsWith('..')) return;

      const may = layer.may ?? [];
      const named = (list) => (list ?? []).some((p) => underPrefix(target, p));
      const data = { from: layer.name, target };

      // Inside the same top-level module (src/match/** ↔ src/match/**) everything is allowed
      // except what `mayNot` names (src/match must not reach into src/match/react).
      if (underPrefix(target, family)) {
        if (named(layer.mayNot)) report(source, 'denied', data, target);
        return;
      }
      if (shared.some((p) => underPrefix(target, p))) return;
      if (named(layer.mayNot)) {
        report(source, legacy.some((p) => underPrefix(target, p)) ? 'legacy' : 'denied', data, target);
        return;
      }
      if (legacy.some((p) => underPrefix(target, p)) && !named(may)) {
        report(source, 'legacy', data, target);
        return;
      }
      if (named(layer.lazy) && !named(layer.eager)) {
        if (!dynamic && !typeOnly) report(source, 'lazy', data, target);
        return;
      }
      if (named(layer.types)) {
        if (!typeOnly) report(source, 'types', data, target);
        return;
      }
      if (may.includes('*') || named(may)) return;
      const typesOnly = layer.types?.length ? [`types only from ${layer.types.join(', ')}`] : [];
      const allowed = [...may, ...shared, ...typesOnly].join(', ') || 'nothing outside itself';
      report(source, 'layer', { ...data, allowed }, target);
    }

    return {
      ImportDeclaration: (node) => check(node, node.source, false),
      ExportNamedDeclaration: (node) => check(node, node.source, false),
      ExportAllDeclaration: (node) => check(node, node.source, false),
      ImportExpression: (node) => check(node, node.source, true),
    };
  },
};

export default {
  meta: { name: 'mysteria-layers' },
  // Same rule twice so the baseline can run at a different severity (see `baseline`).
  rules: { layers: layersRule, 'layers-baseline': layersRule },
};
