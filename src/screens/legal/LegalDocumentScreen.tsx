import { LegalDocument, LegalLinks, LEGAL_PAGE_PATHS, type LegalDocumentId } from '../../legal';
import styles from './LegalDocumentScreen.module.css';

export interface LegalDocumentScreenProps {
  document: LegalDocumentId;
  markdown: string;
}

/** A legal document inside the app, with a link to the printable static page. */
export function LegalDocumentScreen({ document, markdown }: LegalDocumentScreenProps) {
  return (
    <div className={styles.screen}>
      <div className={styles.panel}>
        <LegalDocument markdown={markdown} />
        <p className={styles.printable}>
          <a href={LEGAL_PAGE_PATHS[document]} target="_blank" rel="noopener">
            Open the printable version<span className={styles.visuallyHidden}> (opens in a new tab)</span>
          </a>
        </p>
      </div>
      <LegalLinks className={styles.links} />
    </div>
  );
}
