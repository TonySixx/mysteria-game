/**
 * Static HTML for `/legal/*.html` (`tools/legal/build-legal.mjs`): one self-contained page per
 * document — inline CSS, no scripts, fonts or third-party requests. While a document has open
 * `[TO CONFIRM` items the page carries a DRAFT banner and every item is highlighted.
 * Self-contained like `markdown.ts` (Node runs it directly).
 */
import { documentTitle, openItems, parseMarkdown, safeHref, type Block, type Inline } from './markdown.ts';

export interface LegalPageInput {
  markdown: string;
  /** e.g. "/legal/terms-of-service.html" for the other document's link in the header. */
  otherDocument: { href: string; label: string };
  backHref: string;
  backLabel: string;
  contactEmail: string;
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => ESCAPES[c]);

function inline(nodes: readonly Inline[]): string {
  return nodes
    .map((n) => {
      switch (n.type) {
        case 'text':
          return escapeHtml(n.text);
        case 'strong':
          return `<strong>${inline(n.children)}</strong>`;
        case 'em':
          return `<em>${inline(n.children)}</em>`;
        case 'code':
          return `<code>${escapeHtml(n.text)}</code>`;
        case 'confirm':
          return `<mark class="confirm">${escapeHtml(n.text)}</mark>`;
        case 'link': {
          const href = safeHref(n.href);
          if (!href) return inline(n.children);
          const external = href.startsWith('https://') ? ' rel="noopener noreferrer"' : '';
          return `<a href="${escapeHtml(href)}"${external}>${inline(n.children)}</a>`;
        }
      }
    })
    .join('');
}

function blocks(list: readonly Block[], indent: string): string {
  return list
    .map((b) => {
      switch (b.type) {
        case 'heading':
          return `${indent}<h${b.level} id="${escapeHtml(b.id)}">${inline(b.children)}</h${b.level}>`;
        case 'paragraph':
          return `${indent}<p>${inline(b.children)}</p>`;
        case 'rule':
          return `${indent}<hr>`;
        case 'quote':
          return `${indent}<blockquote>\n${blocks(b.blocks, `${indent}  `)}\n${indent}</blockquote>`;
        case 'list': {
          const tag = b.ordered ? 'ol' : 'ul';
          const start = b.ordered && b.start !== 1 ? ` start="${b.start}"` : '';
          const items = b.items.map((item) => {
            const nested = item.blocks.length ? `\n${blocks(item.blocks, `${indent}    `)}\n${indent}  ` : '';
            return `${indent}  <li>${inline(item.content)}${nested}</li>`;
          });
          return `${indent}<${tag}${start}>\n${items.join('\n')}\n${indent}</${tag}>`;
        }
        case 'table': {
          const head = b.header.length ? `${indent}  <thead><tr>${b.header.map((c) => `<th scope="col">${inline(c)}</th>`).join('')}</tr></thead>\n` : '';
          const rows = b.rows.map((r) => `${indent}    <tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('\n');
          return `${indent}<div class="table"><table>\n${head}${indent}  <tbody>\n${rows}\n${indent}  </tbody>\n${indent}</table></div>`;
        }
      }
    })
    .join('\n');
}

/** Arcane Sanctum palette (indigo night, gold rim, teal accent), system fonts only. */
const CSS = `
:root{color-scheme:dark;--bg:#0c0a1f;--panel:#16123a;--ink:#ece6ff;--muted:#b9b0dc;--gold:#e8c46a;--teal:#5fe1d2;--rim:rgba(232,196,106,.45);--mark:#ffd166;--draft:#5c1d2b}
*{box-sizing:border-box}
html{background:radial-gradient(120% 80% at 50% 0%,#2a1f63 0%,var(--bg) 60%) fixed;color:var(--ink);font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}
body{margin:0;padding:24px 16px 48px}
main{max-width:880px;margin:0 auto;background:linear-gradient(180deg,rgba(32,26,82,.92),rgba(18,14,48,.94));border:2px solid var(--rim);border-radius:14px;box-shadow:inset 0 0 0 1px rgba(95,225,210,.18),0 20px 60px rgba(0,0,0,.45);padding:28px clamp(16px,4vw,44px) 40px}
header.top{display:flex;flex-wrap:wrap;gap:8px 20px;justify-content:space-between;align-items:center;max-width:880px;margin:0 auto 16px}
header.top a{color:var(--teal)}
.brand{font-family:Georgia,"Times New Roman",serif;letter-spacing:.18em;text-transform:uppercase;color:var(--gold);font-weight:700}
h1,h2,h3,h4{font-family:Georgia,"Times New Roman",serif;color:var(--gold);line-height:1.25}
h1{font-size:clamp(1.7rem,4vw,2.3rem);margin:.2em 0 .4em}
h2{font-size:1.35rem;margin:1.8em 0 .5em;padding-top:.6em;border-top:1px solid rgba(232,196,106,.22)}
h3{font-size:1.1rem}
a{color:var(--teal);text-underline-offset:2px}
a:focus-visible{outline:2px solid var(--gold);outline-offset:2px;border-radius:2px}
strong{color:#fff}
code{font:.9em ui-monospace,SFMono-Regular,Consolas,monospace;background:rgba(255,255,255,.08);padding:.1em .35em;border-radius:4px;overflow-wrap:anywhere}
.table{overflow-x:auto;margin:1em 0}
table{border-collapse:collapse;width:100%;font-size:.95rem}
th,td{border:1px solid rgba(185,176,220,.25);padding:.55em .7em;vertical-align:top;text-align:left}
th{background:rgba(232,196,106,.12);color:var(--gold)}
blockquote{margin:1em 0;padding:.2em 1em;border-left:3px solid var(--teal);color:var(--muted)}
hr{border:0;border-top:1px solid rgba(232,196,106,.3);margin:2em 0}
mark.confirm{background:var(--mark);color:#1b1300;padding:.05em .3em;border-radius:3px;font-weight:600}
.draft{max-width:880px;margin:0 auto 16px;background:var(--draft);border:2px solid #ff8a98;border-radius:10px;padding:12px 16px;color:#fff}
.draft strong{letter-spacing:.12em}
footer{max-width:880px;margin:20px auto 0;color:var(--muted);font-size:.9rem;text-align:center}
@media print{html{background:#fff;color:#000}main{border:0;box-shadow:none;background:none}h1,h2,h3,h4,strong,th{color:#000}a{color:#000}.draft{border-color:#000;color:#000;background:#fff}}
`.trim();

export function renderLegalPage(input: LegalPageInput): string {
  const title = documentTitle(input.markdown);
  const open = openItems(input.markdown);
  const body = blocks(parseMarkdown(input.markdown), '    ');
  const draft = open.length
    ? `  <div class="draft" role="note"><strong>DRAFT</strong> — this document is not final yet. ${open.length} item${open.length === 1 ? ' is' : 's are'} still to be confirmed (highlighted below).</div>\n`
    : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'">
  <title>${escapeHtml(title)}</title>
  <style>${CSS}</style>
</head>
<body>
  <header class="top">
    <span class="brand">Mysteria</span>
    <nav aria-label="Legal"><a href="${escapeHtml(input.backHref)}">${escapeHtml(input.backLabel)}</a> · <a href="${escapeHtml(input.otherDocument.href)}">${escapeHtml(input.otherDocument.label)}</a> · <a href="mailto:${escapeHtml(input.contactEmail)}">Contact</a></nav>
  </header>
${draft}  <main>
${body}
  </main>
  <footer>Questions about this document? Write to <a href="mailto:${escapeHtml(input.contactEmail)}">${escapeHtml(input.contactEmail)}</a>.</footer>
</body>
</html>
`;
}
