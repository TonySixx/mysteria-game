import { useEffect, useRef, useState } from 'react';
import { getServices, usernameProblem, USERNAME_PROBLEM_MESSAGES, userMessage, type UsernameProblem } from '../../data';

export type UsernameStatus =
  /** Nothing typed yet. */
  | { state: 'empty' }
  /** Breaks a local rule (length, characters, reserved). */
  | { state: 'invalid'; problem: UsernameProblem; message: string }
  /** Waiting for the pause in typing or for the server. */
  | { state: 'checking' }
  | { state: 'available'; username: string }
  /** The server says no (taken, or reserved by a rule the client does not know). */
  | { state: 'unavailable'; problem: UsernameProblem; message: string }
  /** The check itself failed (offline…): sign-up still validates on the server. */
  | { state: 'unknown'; message: string };

/** Pause after the last keystroke before asking the server. */
export const USERNAME_CHECK_DELAY_MS = 450;

const keyOf = (name: string) => name.trim().toLowerCase();

/**
 * Live username validation for the register form: the rules of `src/data/rules.ts` (after a
 * short pause, so a half-typed name is not scolded), then `auth.checkUsername` (debounced,
 * answers for older input are dropped, results remembered per name).
 */
export function useUsernameCheck(value: string, delay = USERNAME_CHECK_DELAY_MS): UsernameStatus {
  const name = value.trim();
  const key = keyOf(value);
  const [result, setResult] = useState<{ key: string; status: UsernameStatus } | null>(null);
  const cache = useRef(new Map<string, UsernameStatus>());

  useEffect(() => {
    if (!key) return;
    let live = true;
    const finish = (status: UsernameStatus, remember = true) => {
      if (remember) cache.current.set(key, status);
      if (live) setResult({ key, status });
    };
    const cached = cache.current.get(key);
    const timer = setTimeout(
      () => {
        if (cached) return finish(cached, false);
        const local = usernameProblem(name);
        if (local) return finish({ state: 'invalid', problem: local, message: USERNAME_PROBLEM_MESSAGES[local] });
        getServices()
          .auth.checkUsername(name)
          .then((check) => {
            const problem = check.problem ?? 'taken';
            finish(check.available ? { state: 'available', username: check.username || name } : { state: 'unavailable', problem, message: USERNAME_PROBLEM_MESSAGES[problem] });
          })
          .catch((error: unknown) => finish({ state: 'unknown', message: userMessage(error) }, false));
      },
      cached ? 0 : delay,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, name, delay]);

  if (!key) return { state: 'empty' };
  return result?.key === key ? result.status : { state: 'checking' };
}
