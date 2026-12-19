import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cwd } from 'node:process';
import { describe, expect, it } from 'vitest';
import privacyMd from '../../docs/legal/privacy-policy.md?raw';
import termsMd from '../../docs/legal/terms-of-service.md?raw';
import { BACK_LABEL, buildPage, DOCUMENTS, releaseProblems } from '../../tools/legal/build-legal.mjs';
import { SETTINGS_STORAGE_KEY } from '../settings/settingsStore';
import { V2_STORAGE_KEY } from '../app/featureFlag';
import { BACK_TO_GAME_LABEL } from './copy';
import { renderLegalPage } from './legalHtml';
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
    const html = renderLegalPage({ markdown: termsMd, otherDocument: { href: '/x', label: 'X' }, backHref: '/', backLabel: 'Back', contactEmail: 'a@example.com' });
    expect(html).toContain('<strong>DRAFT</strong>');
    expect(html.match(/<mark class="confirm">/g)).toHaveLength(openItems(termsMd).length);
    const [terms] = (DOCUMENTS as Doc[]).filter((d) => d.id === 'terms');
    const problems: string[] = releaseProblems(terms, read(terms.source), read(terms.output));
    expect(problems.filter((p) => p.startsWith('open item'))).toHaveLength(openItems(termsMd).length);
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

describe('markdown subset', () => {
  it('parses nested lists with continuation paragraphs, tables and markers', () => {
    const blocks = parseMarkdown('- a\n- b:\n  - c\n  - d\n\n  more text\n- e\n\n| H1 | H2 |\n|---|---|\n| `x\\|y` | [TO CONFIRM: z [1]] |\n');
    expect(blocks[0]).toMatchObject({ type: 'list', items: [{}, { blocks: [{ type: 'list' }, { type: 'paragraph' }] }, {}] });
    expect(blocks[1]).toMatchObject({ type: 'table', rows: [[[{ type: 'code', text: 'x|y' }], [{ type: 'confirm', text: '[TO CONFIRM: z [1]]' }]]] });
  });
});

describe('in-app viewer', () => {
  it('renders the document with title, draft note, highlights, tables and links — no raw HTML', () => {
    const { container } = render(<LegalDocument markdown={privacyMd} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Mysteria — Privacy Policy');
    expect(screen.getByRole('note')).toHaveTextContent('DRAFT');
    expect(container.querySelectorAll('mark')).toHaveLength(openItems(privacyMd).length);
    expect(container.querySelectorAll('table').length).toBeGreaterThan(3);
    expect(screen.getAllByRole('link', { name: 'magicsoldier2@gmail.com' })[0]).toHaveAttribute('href', 'mailto:magicsoldier2@gmail.com');
    expect(screen.getAllByRole('heading', { level: 2 }).length).toBeGreaterThan(10);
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
  /** Files that touch browser storage, and the keys they write. A new entry needs a row in PP §7. */
  const KNOWN: Record<string, string[]> = {
    'src/app/featureFlag.ts': [V2_STORAGE_KEY],
    'src/settings/settingsStore.ts': [SETTINGS_STORAGE_KEY],
    'src/lib/preloadRecovery.ts': ['mysteria:preload-reload:'],
    'src/App.jsx': ['tutorial_completed_'],
    'src/components/tutorial/TutorialGuide.jsx': ['tutorial_completed_'],
    'src/screens/tutorial/progress.ts': ['tutorial_completed_'],
  };

  it(
    'every file using localStorage / sessionStorage is known, and nothing uses cookies or IndexedDB',
    async () => {
      const files = await sourceFiles();
      const users = [...files].filter(([, text]) => /\b(localStorage|sessionStorage)\b/.test(text)).map(([path]) => path);
      expect(users.sort()).toEqual(Object.keys(KNOWN).sort());
      const forbidden = [...files].filter(([, text]) => /document\.cookie|indexedDB/.test(text)).map(([path]) => path);
      expect(forbidden).toEqual([]);
    },
    SCAN_TIMEOUT_MS,
  );

  it('every key is listed in the Privacy Policy', () => {
    const section = privacyMd.slice(privacyMd.indexOf('## 7.'), privacyMd.indexOf('## 8.'));
    for (const [file, keys] of Object.entries(KNOWN)) {
      expect(read(file)).toContain(keys[0]);
      for (const key of keys) expect(section, key).toContain(key.replace(/[:_]$/, ''));
    }
    expect(section).toContain('-auth-token');
  });
});
