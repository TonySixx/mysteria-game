import { Button } from '../ui/components/Button';
import { StatusScreen } from '../ui/components/StatusScreen';
import { getServices } from '../data';
import { SESSION_PROBLEM_MESSAGES } from '../net/session/types';
import { getGameSession, useGameSessionStatus } from './gameSession';
import { navigate, routeTable } from './router';

/**
 * App-wide blocking states of the game session: opened in another tab/device, client too old,
 * sign-in expired. Other problems (server waking up, offline) are shown by the play screens.
 */
export function SessionProblems() {
  const status = useGameSessionStatus();
  const problem = status?.problem ?? null;

  if (problem === 'sessionReplaced') {
    return (
      <StatusScreen
        title="Mysteria is open elsewhere"
        message={<p>{SESSION_PROBLEM_MESSAGES.sessionReplaced} Only one window can play at a time.</p>}
        actions={
          <Button variant="cta" size="sm" onClick={() => getGameSession()?.connect()}>
            Play here
          </Button>
        }
      />
    );
  }
  if (problem === 'versionRejected') {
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
  }
  if (problem === 'authFailed') {
    return (
      <StatusScreen
        title="Please sign in again"
        message={<p>{SESSION_PROBLEM_MESSAGES.authFailed}</p>}
        actions={
          <Button
            variant="cta"
            size="sm"
            onClick={() => {
              void getServices()
                .auth.signOut()
                .catch(() => undefined)
                .finally(() => {
                  if (routeTable().has('auth.login')) navigate('auth.login', undefined, { replace: true });
                  else window.location.reload();
                });
            }}
          >
            Sign in
          </Button>
        }
      />
    );
  }
  return null;
}
