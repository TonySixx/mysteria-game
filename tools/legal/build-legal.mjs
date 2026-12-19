#!/usr/bin/env node
// Legal pages (owner: WP-LEGAL, ARCHITECTURE §10.6).
//
//   node tools/legal/build-legal.mjs           docs/legal/*.md → public/legal/*.html (npm run legal:build,
//                                              run by `prebuild`). Never fails on drafts: pages with open
//                                              [TO CONFIRM …] items get a DRAFT banner and highlights.
//   node tools/legal/build-legal.mjs --check   release gate (npm run legal:check, part of release:check):
//                                              exits 1 while any [TO CONFIRM item is open, a document
//                                              version or effective date differs from src/legal/versions.ts,
//                                              or a committed page is out of date.
//
// The Markdown parser and the page template are TypeScript in src/legal/ (shared with the in-app
// viewer); Node runs them directly (type stripping, Node ≥ 22.18 / 24 — see package.json engines).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderLegalPage } from '../../src/legal/legalHtml.ts';
import { documentVersion, openItems } from '../../src/legal/markdown.ts';
import { CONTACT_EMAIL, LEGAL_EFFECTIVE_DATE, PRIVACY_VERSION, TERMS_VERSION } from '../../src/legal/versions.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const rel = (p) => relative(root, p).split('\\').join('/');
const normalize = (text) => text.replace(/\r\n?/g, '\n');

/** Must match BACK_TO_GAME_LABEL in src/legal/copy.ts (checked by src/legal/legalPages.test.ts). */
export const BACK_LABEL = 'Back to Mysteria';

export const DOCUMENTS = [
  {
    id: 'privacy',
    source: 'docs/legal/privacy-policy.md',
    output: 'public/legal/privacy-policy.html',
    version: PRIVACY_VERSION,
    versionName: 'PRIVACY_VERSION',
    other: { href: '/legal/terms-of-service.html', label: 'Terms of Service' },
  },
  {
    id: 'terms',
    source: 'docs/legal/terms-of-service.md',
    output: 'public/legal/terms-of-service.html',
    version: TERMS_VERSION,
    versionName: 'TERMS_VERSION',
    other: { href: '/legal/privacy-policy.html', label: 'Privacy Policy' },
  },
];

export function buildPage(doc, markdown) {
  return renderLegalPage({ markdown, otherDocument: doc.other, backHref: '/', backLabel: BACK_LABEL, contactEmail: CONTACT_EMAIL });
}

/** Release problems of one document (empty = ready). */
export function releaseProblems(doc, markdown, committedHtml) {
  const problems = [];
  for (const item of openItems(markdown)) problems.push(`open item: [TO CONFIRM: ${item}]`);
  const version = documentVersion(markdown);
  if (version !== doc.version) problems.push(`document says version ${version ?? '(none)'}, src/legal/versions.ts ${doc.versionName} = ${doc.version}`);
  const effective = /Effective from\s+(.+?)\s*$/m.exec(markdown)?.[1];
  if (effective !== LEGAL_EFFECTIVE_DATE) problems.push(`effective date "${effective ?? '(none)'}" differs from LEGAL_EFFECTIVE_DATE "${LEGAL_EFFECTIVE_DATE}"`);
  if (committedHtml === null) problems.push(`${doc.output} is missing — run npm run legal:build and commit it`);
  else if (normalize(committedHtml) !== buildPage(doc, markdown)) problems.push(`${doc.output} is out of date — run npm run legal:build and commit it`);
  return problems;
}

function main() {
  const check = process.argv.includes('--check');
  let open = 0;
  let failed = false;
  for (const doc of DOCUMENTS) {
    const sourcePath = resolve(root, doc.source);
    const outputPath = resolve(root, doc.output);
    const markdown = normalize(readFileSync(sourcePath, 'utf8'));
    const existing = existsSync(outputPath) ? readFileSync(outputPath, 'utf8') : null;
    if (check) {
      const problems = releaseProblems(doc, markdown, existing);
      if (problems.length) {
        failed = true;
        console.error(`legal:check ✗ ${doc.source}`);
        for (const p of problems) console.error(`  - ${p}`);
      } else console.log(`legal:check ✓ ${doc.source} (version ${doc.version})`);
      continue;
    }
    const html = buildPage(doc, markdown);
    if (existing === null || normalize(existing) !== html) {
      mkdirSync(dirname(outputPath), { recursive: true });
      writeFileSync(outputPath, html);
      console.log(`legal:build wrote ${rel(outputPath)}`);
    }
    open += openItems(markdown).length;
  }
  if (check) {
    if (LEGAL_EFFECTIVE_DATE.includes('[TO CONFIRM')) {
      failed = true;
      console.error(`legal:check ✗ src/legal/versions.ts: LEGAL_EFFECTIVE_DATE is still "${LEGAL_EFFECTIVE_DATE}"`);
    }
    if (failed) {
      console.error('legal:check failed: the legal documents are not ready for release (see docs/legal/, src/legal/versions.ts).');
      process.exit(1);
    }
    return;
  }
  console.log(open ? `legal:build: pages are DRAFTS — ${open} [TO CONFIRM] item(s) open (npm run legal:check lists them).` : 'legal:build: pages up to date, no open items.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
