import { useState } from 'react';
import { Button } from '../ui/components/Button';
import { Spinner } from '../ui/components/Spinner';
import { StatusScreen } from '../ui/components/StatusScreen';
import { getServices } from '../data';
import { SESSION_PROBLEM_MESSAGES } from '../net/session';
import { getGameSession, sessionNotice, useGameSessionStatus } from './gameSession';
import { navigate, routeTable } from './router';
import styles from './SessionProblems.module.css';

function signInAgain() {
  void getServices()
    .auth.signOut()
    .catch(() => undefined)
    .finally(() => {
      if (routeTable().has('auth.login')) navigate('auth.login', undefined, { replace: true });
      else window.location.reload();
    });
}

function FinishAccount() {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="cta"
      size="sm"
      loading={busy}
      onClick={() => {
        setBusy(true);
        void getServices()
          .profile.getMyAccount()
          .then(
            () => getGameSession()?.connect(),
            () => undefined,
          )
          .finally(() => setBusy(false));
      }}
    >
      Finish setup
    </Button>
  );
}

/**
 * App-wide states of the game session. Blocking (full screen): opened in another window, client
 * outdated, sign-in expired, account incomplete. Non-blocking banner: reconnecting, offline,
 * server waking up.
 */
export function SessionProblems() {
  const status = useGameSessionStatus();
  const notice = sessionNotice(status);
  if (!notice) return null;

  if (notice.kind === 'banner') {
    const text = notice.problem === 'reconnecting' ? 'Reconnecting…' : SESSION_PROBLEM_MESSAGES[notice.problem as 'offline' | 'serverUnavailable'];
    return (
      <div className={styles.banner} role="status" aria-live="polite">
        {notice.problem !== 'offline' && <Spinner size="sm" label={null} />}
        <span>{text}</span>
      </div>
    );
  }

  switch (notice.problem) {
    case 'sessionReplaced':
      return (
        <StatusScreen
          title="Playing in another window"
          message={<p>{SESSION_PROBLEM_MESSAGES.sessionReplaced} Only one window can play at a time.</p>}
          actions={
            <Button variant="cta" size="sm" onClick={() => getGameSession()?.connect()}>
              Play here
            </Button>
          }
        />
      );
    case 'versionRejected':
      return (
        <StatusScreen
          title="A new version is here"
          message={<p>{SESSION_PROBLEM_MESSAGES.versionRejected}</p>}
          actions={
            <Button variant="cta" size="sm" onClick={() => window.location.reload()}>
              Reload
            </Button>
          }
        />
      );
    case 'authFailed':
      return (
        <StatusScreen
          title="Please sign in again"
          message={<p>{SESSION_PROBLEM_MESSAGES.authFailed}</p>}
          actions={
            <Button variant="cta" size="sm" onClick={signInAgain}>
              Sign in
            </Button>
          }
        />
      );
    default:
      return <StatusScreen title="Almost ready" message={<p>{SESSION_PROBLEM_MESSAGES.accountRequired}</p>} actions={<FinishAccount />} />;
  }
}
