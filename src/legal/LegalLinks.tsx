import type { MouseEvent } from 'react';
import { FOOTER_COPYRIGHT, FOOTER_LABELS } from './copy';
import { CONTACT_MAILTO, LEGAL_PAGE_PATHS, type LegalDocumentId } from './links';
import { NewTabLink } from './NewTabLink';
import styles from './Legal.module.css';

export interface LegalLinksProps {
  /** `inline`: one row with `·` separators (footer). `stacked`: a vertical list (settings "Legal" section, match menu). */
  layout?: 'inline' | 'stacked';
  /**
   * Open a document inside the app (the in-app viewer) instead of a new tab. The links keep their
   * real `href`, so middle-click / no-JS still reach the static page.
   */
  onOpenDocument?: (doc: LegalDocumentId) => void;
  /** Adds `© 2026 Antonín Fiala` after the links (registration-consent.md §4, optional). */
  showCopyright?: boolean;
  className?: string;
}

/**
 * `Privacy Policy` · `Terms of Service` · `Contact` (registration-consent.md §4). Used by the menu
 * footer (`LegalFooter`) and, without a footer, by the in-match settings "Legal" section.
 */
export function LegalLinks({ layout = 'inline', onOpenDocument, showCopyright = false, className }: LegalLinksProps) {
  const open = (doc: LegalDocumentId) =>
    onOpenDocument
      ? (event: MouseEvent<HTMLAnchorElement>) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          onOpenDocument(doc);
        }
      : undefined;

  const listClass = layout === 'stacked' ? styles.linksStacked : styles.linksInline;
  return (
    <nav aria-label="Legal" className={className ? `${styles.links} ${className}` : styles.links}>
      <ul className={listClass}>
        <li>
          <NewTabLink href={LEGAL_PAGE_PATHS.privacy} onOpen={open('privacy')}>
            {FOOTER_LABELS.privacy}
          </NewTabLink>
        </li>
        <li>
          <NewTabLink href={LEGAL_PAGE_PATHS.terms} onOpen={open('terms')}>
            {FOOTER_LABELS.terms}
          </NewTabLink>
        </li>
        <li>
          <a className={styles.link} href={CONTACT_MAILTO}>
            {FOOTER_LABELS.contact}
          </a>
        </li>
        {showCopyright && <li className={styles.copyright}>{FOOTER_COPYRIGHT}</li>}
      </ul>
    </nav>
  );
}
