import { Button } from '../../ui/components/Button';
import { Icon } from '../../ui/components/Icon';
import { cx } from '../../ui/cx';
import type { SessionAction, SessionNotice } from './sessionCopy';
import styles from './Play.module.css';

/** A refused start (or a blocker) with the action that helps. */
export function StartNotice({ notice, onAction }: { notice: SessionNotice; onAction: (action: SessionAction) => void }) {
  return (
    <div className={cx(styles.notice, styles[notice.tone])} role={notice.tone === 'error' ? 'alert' : 'status'}>
      <Icon name={notice.tone === 'info' ? 'info' : 'alert'} className={styles.noticeIcon} />
      <span className={styles.noticeText}>{notice.message}</span>
      {notice.action && notice.actionLabel && (
        <Button variant="plain" size="sm" onClick={() => onAction(notice.action)}>
          {notice.actionLabel}
        </Button>
      )}
    </div>
  );
}
