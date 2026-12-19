import { render, screen } from '@testing-library/react';
import { existsSync, readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cwd } from 'node:process';
import { describe, expect, it } from 'vitest';
import privacyMd from '../../docs/legal/privacy-policy.md?raw';
import termsMd from '../../docs/legal/terms-of-service.md?raw';
import { BACK_LABEL, buildPage, DOCUMENTS, releaseProblems } from '../../tools/legal/build-legal.mjs';
import { SETTINGS_STORAGE_KEY } from '../settings/settingsStore';
import { BACK_TO_GAME_LABEL } from './copy';
import { renderLegalPage } from './legalHtml';
import { LEGAL_PAGE_PATHS, LEGAL_SHORT_PATHS } from './links';
import { LegalDocument } from './LegalDocument';
import { documentVersion, openItems, parseMarkdown } from './markdown';
import { PRIVACY_VERSION, TERMS_VERSION } from './versions';

/** Vitest runs from the repository root. */
const ROOT = cwd();
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8').replace(/\r\n?/g, '\n');

interface Doc {
  id: string;
  source: string;
  output: string;
}

describe('static legal pages', () => {
  it('the committed pages are generated from the current documents (run npm run legal:build)', () => {
    for (const doc of DOCUMENTS as Doc[]) {
      expect(read(doc.output), doc.output).toBe(buildPage(doc, read(doc.source)));
    }
  });

  it('use the same back label as the app', () => {
    expect(BACK_LABEL).toBe(BACK_TO_GAME_LABEL);
  });

  it('documents carry the versions of src/legal/versions.ts', () => {
    expect(documentVersion(privacyMd)).toBe(PRIVACY_VERSION);
    expect(documentVersion(termsMd)).toBe(TERMS_VERSION);
  });

  it('drafts get a banner and highlighted items; the release check lists them', () => {
    const draft = termsMd.replace('governed by the law of the Czech Republic', 'governed by the law of [TO CONFIRM: country]');
    expect(openItems(draft)).toHaveLength(1);
    const html = renderLegalPage({ markdown: draft, otherDocument: { href: '/x', label: 'X' }, backHref: '/', backLabel: 'Back', contactEmail: 'a@example.com' });
    expect(html).toContain('<strong>DRAFT</strong>');
    expect(html.match(/<mark class="confirm">/g)).toHaveLength(1);
    const [terms] = (DOCUMENTS as Doc[]).filter((d) => d.id === 'terms');
    const problems: string[] = releaseProblems(terms, draft, buildPage(terms, draft));
    expect(problems).toEqual(['open item: [TO CONFIRM: country]']);
  });

  it('the released documents have no open items and pass the release check', () => {
    for (const doc of DOCUMENTS as Doc[]) {
      expect(releaseProblems(doc, read(doc.source), read(doc.output)), doc.source).toEqual([]);
      expect(read(doc.output)).not.toContain('DRAFT');
    }
  });

  it('a finished document passes the release check apart from the effective date constant', () => {
    const [terms] = (DOCUMENTS as Doc[]).filter((d) => d.id === 'terms');
    const finished = `# Mysteria — Terms of Service\n\n**Version ${TERMS_VERSION}** · Effective from [TO CONFIRM: launch date of Mysteria 2.0]\n\nText.\n`.replace('[TO CONFIRM: launch date of Mysteria 2.0]', 'X');
    const problems: string[] = releaseProblems(terms, finished, buildPage(terms, finished));
    expect(problems).toEqual([expect.stringContaining('effective date')]);
  });

  it('pages are self-contained and safe', () => {
    const html = renderLegalPage({
      markdown: '# T\n\nA <script>alert(1)</script> [x](javascript:alert(1)) [y](https://example.com/a) mail me at a@example.com.',
      otherDocument: { href: '/x', label: 'X' },
      backHref: '/',
      backLabel: 'Back',
      contactEmail: 'a@example.com',
    });
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('<a href="https://example.com/a" rel="noopener noreferrer">y</a>');
    expect(html).toContain('<a href="mailto:a@example.com">a@example.com</a>');
    expect(html).not.toMatch(/<link|@import|url\(/);
    expect(html).not.toContain('DRAFT');
  });
});

describe('legal link targets exist (review M4)', () => {
  it('every page path is a generated file, and every short path is rewritten to one', () => {
    for (const path of Object.values(LEGAL_PAGE_PATHS)) expect(existsSync(join(ROOT, 'public', path)), path).toBe(true);
    const routes = (JSON.parse(read('vercel.json')) as { routes: { src?: string; dest?: string }[] }).routes;
    for (const short of Object.values(LEGAL_SHORT_PATHS)) {
      const route = routes.find((r) => r.dest && r.src && new RegExp(`^${r.src}$`).test(short));
      expect(route, short).toBeDefined();
      expect(Object.values(LEGAL_PAGE_PATHS)).toContain(route?.dest);
    }
  });
});

describe('markdown subset', () => {
  it('parses nested lists with continuation paragraphs, tables and markers', () => {
    const blocks = parseMarkdown('- a\n- b:\n  - c\n  - d\n\n  more text\n- e\n\n| H1 | H2 |\n|---|---|\n| `x\\|y` | [TO CONFIRM: z [1]] |\n');
    expect(blocks[0]).toMatchObject({ type: 'list', items: [{}, { blocks: [{ type: 'list' }, { type: 'paragraph' }] }, {}] });
    expect(blocks[1]).toMatchObject({ type: 'table', rows: [[[{ type: 'code', text: 'x|y' }], [{ type: 'confirm', text: '[TO CONFIRM: z [1]]' }]]] });
  });
});

describe('in-app viewer', () => {
  it('renders the document with title, tables and links — no draft note, no raw HTML', () => {
    const { container } = render(<LegalDocument markdown={privacyMd} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Mysteria — Privacy Policy');
    expect(screen.queryByRole('note')).toBeNull();
    expect(container.querySelectorAll('mark')).toHaveLength(0);
    expect(container.querySelectorAll('table').length).toBeGreaterThan(3);
    expect(screen.getAllByRole('link', { name: 'magicsoldier2@gmail.com' })[0]).toHaveAttribute('href', 'mailto:magicsoldier2@gmail.com');
    expect(screen.getAllByRole('heading', { level: 2 }).length).toBeGreaterThan(10);
  });
  it('shows a draft note and highlights while items are open', () => {
    const { container } = render(<LegalDocument markdown={privacyMd.replace('based in the Czech Republic', 'based in [TO CONFIRM: country]')} />);
    expect(screen.getByRole('note')).toHaveTextContent('DRAFT');
    expect(container.querySelectorAll('mark')).toHaveLength(1);
  });
});

/** Generous: the scan reads every source file, and gates run on a busy machine. */
const SCAN_TIMEOUT_MS = 30_000;
const SOURCE_FILE = /\.(ts|tsx|js|jsx|mjs)$/;
/** Folders without app code: `src/assets` holds art, sounds, fonts and offline generator scripts. */
const SKIPPED_DIRS = new Set(['src/assets']);

/** Every non-test source file under `src/` with its text — walked and read once per run, in parallel. */
let sourceScan: Promise<Map<string, string>> | null = null;
function sourceFiles(): Promise<Map<string, string>> {
  sourceScan ??= (async () => {
    const paths: string[] = [];
    const walk = async (dir: string): Promise<void> => {
      const entries = await readdir(join(ROOT, dir), { withFileTypes: true });
      await Promise.all(
        entries.map(async (e) => {
          const path = `${dir}/${e.name}`;
          if (e.isDirectory()) return SKIPPED_DIRS.has(path) ? undefined : walk(path);
          if (SOURCE_FILE.test(e.name) && !/\.test\./.test(e.name)) paths.push(path);
        }),
      );
    };
    await walk('src');
    const texts = await Promise.all(paths.map((path) => readFile(join(ROOT, path), 'utf8')));
    return new Map(paths.map((path, i) => [path, texts[i]]));
  })();
  return sourceScan;
}

describe('browser storage disclosure (Privacy Policy §7, ARCHITECTURE §10.6)', () => {
  const section = privacyMd.slice(privacyMd.indexOf('## 7.'), privacyMd.indexOf('## 8.'));
  /** Key names as string literals (the fixed part before a `${…}` or `+`). */
  const KEY_LITERAL = /['"`]((?:mysteria[.:][a-z0-9][a-z0-9.:_-]*)|(?:tutorial_completed_))/gi;
  const keysIn = (text: string) => [...new Set([...text.matchAll(KEY_LITERAL)].map((m) => m[1]))];

  it(
    'every key that code stores in localStorage / sessionStorage is listed; nothing uses cookies or IndexedDB',
    async () => {
      const files = await sourceFiles();
      const users = [...files].filter(([, text]) => /\b(localStorage|sessionStorage)\b/.test(text));
      expect(users.length).toBeGreaterThan(3);
      for (const [path, text] of users) {
        const keys = keysIn(text);
        // Declare the key as a literal in the file that uses storage, so this check can see it.
        expect(keys, `${path}: no storage key literal found`).not.toEqual([]);
        for (const key of keys) expect(section, `${path}: ${key} is not in Privacy Policy §7`).toContain(key.replace(/[:_.-]+$/, ''));
      }
      const forbidden = [...files].filter(([, text]) => /document\.cookie|indexedDB/.test(text)).map(([path]) => path);
      expect(forbidden).toEqual([]);
    },
    SCAN_TIMEOUT_MS,
  );

  it('the known keys are found and listed (guards the check above)', () => {
    for (const key of [SETTINGS_STORAGE_KEY, 'mysteria:preload-reload:', 'tutorial_completed_', 'mysteria.packs.v1']) expect(section).toContain(key.replace(/[:_]$/, ''));
    expect(keysIn("localStorage.setItem(`mysteria:preload-reload:${file}`, '1'); sessionStorage.getItem('mysteria.packs.v1')")).toEqual(['mysteria:preload-reload:', 'mysteria.packs.v1']);
    expect(section).toContain('-auth-token');
  });
});
