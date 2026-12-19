import { useId, useState } from 'react';
import { PRIVACY_UPDATED_LINK, PRIVACY_UPDATED_OK, PRIVACY_UPDATED_TEXT } from './copy';
import { LEGAL_PAGE_PATHS } from './links';
import { NewTabLink } from './NewTabLink';
import styles from './LegalPrompt.module.css';

export interface PrivacyNoticeProps {
  /** Store `privacy_version_seen` (`services.auth.markPrivacySeen(PRIVACY_VERSION)`). Failures are ignored: the notice shows again next time. */
  onDismiss: () => void | Promise<void>;
}

/**
 * One-time, non-blocking notice after a Privacy Policy change while the Terms stay accepted
 * (registration-consent.md §3, last paragraph). Sits at the bottom of the screen; play continues.
 */
export function PrivacyNotice({ onDismiss }: PrivacyNoticeProps) {
  const id = useId();
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  const dismiss = () => {
    setHidden(true);
    void Promise.resolve()
      .then(onDismiss)
      .catch(() => undefined);
  };
  return (
    <aside className={styles.notice} role="status" aria-labelledby={`${id}-text`}>
      <p id={`${id}-text`} className={styles.noticeText}>
        {PRIVACY_UPDATED_TEXT}{' '}
        <NewTabLink href={LEGAL_PAGE_PATHS.privacy}>{PRIVACY_UPDATED_LINK}</NewTabLink>
      </p>
      <button type="button" className={styles.noticeButton} onClick={dismiss}>
        {PRIVACY_UPDATED_OK}
      </button>
    </aside>
  );
}
