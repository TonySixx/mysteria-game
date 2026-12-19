import { useEffect, useRef } from 'react';
import { Button } from '../../ui/components/Button';
import { Icon } from '../../ui/components/Icon';
import { Spinner } from '../../ui/components/Spinner';
import { toast } from '../../ui/components/toastStore';
import { cx } from '../../ui/cx';
import { useSessionStatus, type PlaySession } from './gameSession';
import { connectionNotice } from './sessionCopy';
import { useSessionActions } from './useSessionActions';
import styles from './Session.module.css';

/**
 * PARITY 11: the game-server connection as a small banner (top centre of menu screens) while
 * it is not fine — connecting, reconnecting, server asleep, offline, replaced, outdated client —
 * with the action that helps; "Connected" is confirmed briefly after an outage.
 */
export function ConnectionStatus({ session, className }: { session: PlaySession | null; className?: string }) {
  const status = useSessionStatus(session);
  const notice = session ? connectionNotice(status) : null;
  const run = useSessionActions(session);
  const key = notice ? `${notice.tone}:${notice.message}` : null;
  const wasDown = useRef(false);

  useEffect(() => {
    if (key && !key.startsWith('info:')) {
      wasDown.current = true;
      return;
    }
    if (!key && wasDown.current) {
      wasDown.current = false;
      toast({ message: 'Connected to the game server.', tone: 'success', duration: 3000, key: 'connection' });
    }
  }, [key]);

  return (
    <div className={cx(styles.connection, className)} role="status" aria-live="polite">
      {notice && (
        <div className={cx(styles.banner, styles[notice.tone])}>
          {notice.tone === 'info' || (notice.action === null && notice.tone === 'warning') ? <Spinner size="sm" label={null} /> : <Icon name="alert" className={styles.bannerIcon} />}
          <span className={styles.bannerText}>{notice.message}</span>
          {notice.action && notice.actionLabel && (
            <Button variant="plain" size="sm" onClick={() => run(notice.action)}>
              {notice.actionLabel}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
