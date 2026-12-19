import { Fragment, useMemo, type ReactNode } from 'react';
import { documentTitle, openItems, parseMarkdown, safeHref, type Block, type Inline } from './markdown';
import styles from './LegalDocument.module.css';

export interface LegalDocumentProps {
  /** The document's Markdown (`docs/legal/*.md?raw`). */
  markdown: string;
  className?: string;
}

function inline(nodes: readonly Inline[], key = ''): ReactNode[] {
  return nodes.map((n, i) => {
    const k = `${key}${i}`;
    switch (n.type) {
      case 'text':
        return <Fragment key={k}>{n.text}</Fragment>;
      case 'strong':
        return <strong key={k}>{inline(n.children, `${k}.`)}</strong>;
      case 'em':
        return <em key={k}>{inline(n.children, `${k}.`)}</em>;
      case 'code':
        return <code key={k}>{n.text}</code>;
      case 'confirm':
        return (
          <mark key={k} className={styles.confirm}>
            {n.text}
          </mark>
        );
      case 'link': {
        const href = safeHref(n.href);
        if (!href) return <Fragment key={k}>{inline(n.children, `${k}.`)}</Fragment>;
        const external = href.startsWith('https://');
        return (
          <a key={k} href={href} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined}>
            {inline(n.children, `${k}.`)}
          </a>
        );
      }
    }
  });
}

function blocks(list: readonly Block[], key = ''): ReactNode[] {
  return list.map((b, i) => {
    const k = `${key}${i}`;
    switch (b.type) {
      case 'heading': {
        const Tag = `h${b.level}` as 'h1' | 'h2' | 'h3' | 'h4';
        return (
          <Tag key={k} id={`legal-${b.id}`}>
            {inline(b.children)}
          </Tag>
        );
      }
      case 'paragraph':
        return <p key={k}>{inline(b.children)}</p>;
      case 'rule':
        return <hr key={k} />;
      case 'quote':
        return <blockquote key={k}>{blocks(b.blocks, `${k}.`)}</blockquote>;
      case 'list': {
        const items = b.items.map((item, j) => (
          <li key={j}>
            {inline(item.content)}
            {blocks(item.blocks, `${k}.${j}.`)}
          </li>
        ));
        return b.ordered ? (
          <ol key={k} start={b.start}>
            {items}
          </ol>
        ) : (
          <ul key={k}>{items}</ul>
        );
      }
      case 'table':
        return (
          <div key={k} className={styles.table} tabIndex={0} role="region" aria-label="Table">
            <table>
              {b.header.length > 0 && (
                <thead>
                  <tr>
                    {b.header.map((c, j) => (
                      <th key={j} scope="col">
                        {inline(c)}
                      </th>
                    ))}
                  </tr>
                </thead>
              )}
              <tbody>
                {b.rows.map((r, j) => (
                  <tr key={j}>
                    {r.map((c, m) => (
                      <td key={m}>{inline(c)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
    }
  });
}

/**
 * A legal document rendered in the app (in-app viewer, ARCHITECTURE §10.6) from the same
 * Markdown as the static pages — React elements only, never raw HTML. The document's `#` title
 * becomes the page's `h1`; while `[TO CONFIRM` items are open a DRAFT note is shown and every
 * item is highlighted, as on the static pages.
 */
export function LegalDocument({ markdown, className }: LegalDocumentProps) {
  const { title, body, open } = useMemo(() => {
    const parsed = parseMarkdown(markdown);
    const first = parsed[0];
    return {
      title: documentTitle(markdown),
      body: first?.type === 'heading' && first.level === 1 ? parsed.slice(1) : parsed,
      open: openItems(markdown).length,
    };
  }, [markdown]);
  return (
    <article className={[styles.document, className].filter(Boolean).join(' ')} aria-label={title}>
      {open > 0 && (
        <p className={styles.draft} role="note">
          <strong>DRAFT</strong> — this document is not final yet. {open} {open === 1 ? 'item is' : 'items are'} still to be confirmed (highlighted below).
        </p>
      )}
      <h1>{title}</h1>
      {blocks(body)}
    </article>
  );
}
