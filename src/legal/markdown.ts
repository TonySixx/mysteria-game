/**
 * The small Markdown subset of the legal documents (`docs/legal/*.md`), parsed into a tree that
 * both the in-app viewer (React elements, no raw HTML) and `tools/legal/build-legal.mjs` (static
 * pages) render. Self-contained on purpose: Node runs this file directly (type stripping), so it
 * imports nothing and uses only erasable TypeScript.
 *
 * Blocks: `#`–`####` headings, paragraphs, `-`/`1.` lists (nested by indentation, with
 * continuation paragraphs), pipe tables, `>` quotes, `---` rules.
 * Inline: `**strong**`, `*em*`, `` `code` ``, `[text](url)`, bare e-mail addresses and
 * `https://` URLs, and `[TO CONFIRM: …]` markers (open owner decisions).
 */

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'strong'; children: Inline[] }
  | { type: 'em'; children: Inline[] }
  | { type: 'code'; text: string }
  | { type: 'link'; href: string; children: Inline[] }
  | { type: 'confirm'; text: string };

export interface ListItem {
  /** First paragraph of the item, then any nested blocks (sub-lists, continuation paragraphs). */
  content: Inline[];
  blocks: Block[];
}

export type Block =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; id: string; children: Inline[] }
  | { type: 'paragraph'; children: Inline[] }
  | { type: 'list'; ordered: boolean; start: number; items: ListItem[] }
  | { type: 'table'; header: Inline[][]; rows: Inline[][][] }
  | { type: 'quote'; blocks: Block[] }
  | { type: 'rule' };

export const CONFIRM_MARKER = '[TO CONFIRM';

/** Every `[TO CONFIRM: …]` text in a document, in order. */
export function openItems(markdown: string): string[] {
  return [...markdown.matchAll(/\[TO CONFIRM:?\s*([^\]]*)\]/g)].map((m) => m[1].trim());
}

/** `**Version 1.0**` in the document's header line. */
export function documentVersion(markdown: string): string | null {
  return /\*\*Version\s+([0-9][0-9A-Za-z.-]*)\*\*/.exec(markdown)?.[1] ?? null;
}

export function documentTitle(markdown: string): string {
  return /^#\s+(.+)$/m.exec(markdown)?.[1].trim() ?? '';
}

/** Only https, mailto, same-site paths and in-page anchors are rendered as links. */
export function safeHref(href: string): string | null {
  return /^(https:\/\/|mailto:|\/(?!\/)|#)/i.test(href) ? href : null;
}

/** Plain text of inline nodes (headings ids, titles, tests). */
export function inlineText(nodes: readonly Inline[]): string {
  return nodes.map((n) => ('children' in n ? inlineText(n.children) : n.text)).join('');
}

export function slug(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// ---------------------------------------------------------------------------------------------
// Inline

const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const URL = /^https:\/\/[^\s<>()\]]*[^\s<>()\].,;:!?'"]/;

function pushText(out: Inline[], text: string): void {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.type === 'text') last.text += text;
  else out.push({ type: 'text', text });
}

/** Finds the matching `]` for a `[` at `open`, allowing nested brackets. */
function closingBracket(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '[') depth += 1;
    else if (text[i] === ']') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    if (rest.startsWith(CONFIRM_MARKER)) {
      const end = closingBracket(text, i);
      if (end > i) {
        out.push({ type: 'confirm', text: text.slice(i, end + 1) });
        i = end + 1;
        continue;
      }
    }
    if (rest.startsWith('**')) {
      const end = text.indexOf('**', i + 2);
      if (end > i + 2) {
        out.push({ type: 'strong', children: parseInline(text.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }
    if (rest[0] === '*' && rest[1] !== ' ' && rest[1] !== '*') {
      const end = text.indexOf('*', i + 1);
      if (end > i + 1 && text[end - 1] !== ' ') {
        out.push({ type: 'em', children: parseInline(text.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    if (rest[0] === '`') {
      const end = text.indexOf('`', i + 1);
      if (end > i) {
        out.push({ type: 'code', text: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (rest[0] === '[') {
      const end = closingBracket(text, i);
      if (end > i && text[end + 1] === '(') {
        const close = text.indexOf(')', end + 2);
        if (close > end) {
          out.push({ type: 'link', href: text.slice(end + 2, close).trim(), children: parseInline(text.slice(i + 1, end)) });
          i = close + 1;
          continue;
        }
      }
    }
    const prev = i > 0 ? text[i - 1] : ' ';
    if (!/[A-Za-z0-9._%+-]/.test(prev)) {
      const email = EMAIL.exec(rest);
      if (email) {
        out.push({ type: 'link', href: `mailto:${email[0]}`, children: [{ type: 'text', text: email[0] }] });
        i += email[0].length;
        continue;
      }
      const url = URL.exec(rest);
      if (url) {
        out.push({ type: 'link', href: url[0], children: [{ type: 'text', text: url[0] }] });
        i += url[0].length;
        continue;
      }
    }
    pushText(out, text[i]);
    i += 1;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Blocks

const indentOf = (line: string): number => line.length - line.trimStart().length;
const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const isTableRow = (line: string) => line.trim().startsWith('|');
const isRule = (line: string) => /^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line);
const isHeading = (line: string) => /^#{1,4}\s/.test(line);
const isBlockStart = (line: string) => isHeading(line) || isTableRow(line) || line.trimStart().startsWith('>') || isRule(line) || LIST_ITEM.test(line);

function splitRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|') && !row.endsWith('\\|')) row = row.slice(0, -1);
  const cells: string[] = [];
  let cell = '';
  let code = false;
  for (let i = 0; i < row.length; i += 1) {
    const c = row[i];
    if (c === '\\' && row[i + 1] === '|') {
      cell += '|';
      i += 1;
    } else if (c === '`') {
      code = !code;
      cell += c;
    } else if (c === '|' && !code) {
      cells.push(cell.trim());
      cell = '';
    } else cell += c;
  }
  cells.push(cell.trim());
  return cells;
}

interface Ids {
  used: Map<string, number>;
}

function uniqueId(ids: Ids, text: string): string {
  const base = slug(text) || 'section';
  const n = ids.used.get(base) ?? 0;
  ids.used.set(base, n + 1);
  return n === 0 ? base : `${base}-${n + 1}`;
}

function parseBlocks(lines: string[], ids: Ids): Block[] {
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const heading = /^(#{1,4})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      const children = parseInline(heading[2]);
      blocks.push({ type: 'heading', level: heading[1].length as 1 | 2 | 3 | 4, id: uniqueId(ids, inlineText(children)), children });
      i += 1;
      continue;
    }
    if (isRule(line)) {
      blocks.push({ type: 'rule' });
      i += 1;
      continue;
    }
    if (isTableRow(line)) {
      const rows: string[][] = [];
      while (i < lines.length && isTableRow(lines[i])) rows.push(splitRow(lines[i++]));
      const separator = rows[1]?.every((c) => /^:?-{1,}:?$/.test(c));
      const header = separator ? rows[0] : [];
      const body = separator ? rows.slice(2) : rows;
      blocks.push({ type: 'table', header: header.map(parseInline), rows: body.map((r) => r.map(parseInline)) });
      continue;
    }
    if (line.trimStart().startsWith('>')) {
      const quoted: string[] = [];
      while (i < lines.length && lines[i].trimStart().startsWith('>')) quoted.push(lines[i++].trimStart().replace(/^>\s?/, ''));
      blocks.push({ type: 'quote', blocks: parseBlocks(quoted, ids) });
      continue;
    }
    const item = LIST_ITEM.exec(line);
    if (item) {
      const base = item[1].length;
      const ordered = /\d/.test(item[2]);
      const list: Block & { type: 'list' } = { type: 'list', ordered, start: ordered ? parseInt(item[2], 10) : 1, items: [] };
      while (i < lines.length) {
        const m = LIST_ITEM.exec(lines[i]);
        if (!m || m[1].length !== base || /\d/.test(m[2]) !== ordered) break;
        const firstText = [m[3]];
        i += 1;
        // Lazy continuation lines of the first paragraph.
        while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i]) && indentOf(lines[i]) > base) firstText.push(lines[i++].trim());
        // Nested content: lines indented deeper than the marker (blank lines allowed between).
        const nested: string[] = [];
        while (i < lines.length) {
          const l = lines[i];
          if (l.trim() && indentOf(l) <= base) break;
          if (!l.trim()) {
            const next = lines.slice(i + 1).find((x) => x.trim());
            if (!next || indentOf(next) <= base) break;
          }
          nested.push(l);
          i += 1;
        }
        const depth = Math.min(...nested.filter((l) => l.trim()).map(indentOf));
        list.items.push({ content: parseInline(firstText.join(' ')), blocks: nested.length ? parseBlocks(nested.map((l) => l.slice(Number.isFinite(depth) ? depth : 0)), ids) : [] });
        while (i < lines.length && !lines[i].trim()) {
          const next = lines.slice(i).find((x) => x.trim());
          const m2 = next ? LIST_ITEM.exec(next) : null;
          if (m2 && m2[1].length === base && /\d/.test(m2[2]) === ordered) i += 1;
          else break;
        }
      }
      blocks.push(list);
      continue;
    }
    const text: string[] = [];
    while (i < lines.length && lines[i].trim() && (text.length === 0 || !isBlockStart(lines[i]))) text.push(lines[i++].trim());
    blocks.push({ type: 'paragraph', children: parseInline(text.join(' ')) });
  }
  return blocks;
}

export function parseMarkdown(markdown: string): Block[] {
  return parseBlocks(markdown.replace(/\r\n?/g, '\n').split('\n'), { used: new Map() });
}
