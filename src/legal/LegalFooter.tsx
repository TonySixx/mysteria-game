import type { LegalDocumentId } from './links';
import { LegalLinks } from './LegalLinks';
import styles from './Legal.module.css';

export { LegalLinks, type LegalLinksProps } from './LegalLinks';

export interface LegalFooterProps {
  /**
   * `bar`: the footer row at the bottom of a menu screen (`ScreenFrame` footer slot).
   * `panel`: inside a menu panel / at the end of scrollable content — use this on phones in
   * landscape so nothing is fixed over 3D controls (LEGAL-NOTES §6).
   */
  placement?: 'bar' | 'panel';
  /** See `LegalLinks.onOpenDocument`. */
  onOpenDocument?: (doc: LegalDocumentId) => void;
  /** Default true. */
  showCopyright?: boolean;
  className?: string;
}

/**
 * Footer of every menu screen, logged out and in (ARCHITECTURE §10.6). Never over the 3D battle:
 * the match settings menu shows `LegalLinks layout="stacked"` in a "Legal" section instead.
 * It is not positioned itself; the host (ScreenFrame) places it.
 */
export function LegalFooter({ placement = 'bar', onOpenDocument, showCopyright = true, className }: LegalFooterProps) {
  const base = placement === 'panel' ? styles.footerPanel : styles.footerBar;
  return (
    <footer className={className ? `${base} ${className}` : base}>
      <LegalLinks onOpenDocument={onOpenDocument} showCopyright={showCopyright} />
    </footer>
  );
}
