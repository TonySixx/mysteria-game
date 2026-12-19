import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { RouteComponentProps } from '../../app/routeTypes';
import { DataError, emailProblem, getServices, isDataError, passwordProblem } from '../../data';
import { useSession } from '../../data/react/hooks';
import { Button } from '../../ui/components/Button';
import { Icon } from '../../ui/components/Icon';
import { LoadingScreen } from '../../ui/components/StatusScreen';
import { TextField } from '../../ui/components/TextField';
import { toast } from '../../ui/components/toastStore';
import { playUiSound, UI_SOUNDS } from '../../ui/sound';
import { go, ROUTES } from '../menu/nav';
import { RouteLink } from '../menu/RouteLink';
import { AuthLayout } from './AuthLayout';
import { authProblem } from './authErrors';
import { FormMessage } from './FormMessage';
import { PasswordField } from './PasswordField';
import { EXPIRED_LINK_MESSAGE as EXPIRED_MESSAGE, PASSWORD_SAVED_MESSAGE, RECOVERY_WAIT_MS, recoveryHint } from './recovery';
import styles from './Auth.module.css';


function requestReset(email: string): Promise<void> {
  const auth = getServices().auth;
  if (!auth.requestPasswordReset) return Promise.reject(new DataError('unavailable'));
  return auth.requestPasswordReset(email);
}

function savePassword(password: string): Promise<void> {
  const auth = getServices().auth;
  if (!auth.updatePassword) return Promise.reject(new DataError('unavailable'));
  return auth.updatePassword(password);
}

function RequestStep({ onSent }: { onSent: (email: string) => void }) {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const ref = useRef<HTMLInputElement>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const bad = email.trim() ? emailProblem(email) : 'Please enter the e-mail address of your account.';
    setError(bad ?? undefined);
    setProblem(null);
    if (bad) {
      playUiSound(UI_SOUNDS.invalid);
      ref.current?.focus();
      return;
    }
    setPending(true);
    try {
      await requestReset(email.trim());
      onSent(email.trim());
    } catch (err) {
      const p = authProblem(err, 'reset');
      if (p.field === 'email') {
        setError(p.message);
        ref.current?.focus();
      } else setProblem(p.message);
      playUiSound(UI_SOUNDS.invalid);
    } finally {
      setPending(false);
    }
  };

  return (
    <form className={styles.form} noValidate onSubmit={submit} aria-busy={pending || undefined}>
      <p className={styles.lead}>Enter the e-mail address of your account. We will send you a link to choose a new password.</p>
      <TextField
        ref={ref}
        label="E-mail"
        type="email"
        name="email"
        autoComplete="email"
        inputMode="email"
        autoCapitalize="none"
        spellCheck={false}
        value={email}
        error={error}
        onChange={(e) => {
          setEmail(e.target.value);
          if (error) setError(undefined);
        }}
      />
      {problem && <FormMessage tone="error">{problem}</FormMessage>}
      <Button type="submit" variant="cta" tone="teal" size="md" fullWidth loading={pending} className={styles.submit}>
        Send reset link
      </Button>
      <p className={styles.switch}>
        <RouteLink to={ROUTES.login} replace className={styles.link}>
          Back to log in
        </RouteLink>
      </p>
    </form>
  );
}

function NewPasswordStep({ onDone, onRequestNew }: { onDone: () => void; onRequestNew: () => void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [pending, setPending] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const next = {
      password: password ? (passwordProblem(password) ?? undefined) : 'Please choose a new password.',
      confirm: !confirm ? 'Please enter the password again.' : confirm !== password ? 'Passwords do not match.' : undefined,
    };
    setErrors(next);
    setProblem(null);
    if (next.password || next.confirm) {
      playUiSound(UI_SOUNDS.invalid);
      (next.password ? passwordRef : confirmRef).current?.focus();
      return;
    }
    setPending(true);
    try {
      await savePassword(password);
      onDone();
    } catch (err) {
      // Weak, same-as-before and expired-link refusals belong to the new password itself.
      const code = isDataError(err) ? err.code : null;
      if (code === 'weakPassword' || code === 'validation' || code === 'unauthenticated') {
        setExpired(code === 'unauthenticated');
        setErrors({ password: code === 'unauthenticated' ? EXPIRED_MESSAGE : authProblem(err, 'newPassword').message });
        passwordRef.current?.focus();
      } else setProblem(authProblem(err, 'newPassword').message);
      playUiSound(UI_SOUNDS.invalid);
    } finally {
      setPending(false);
    }
  };

  return (
    <form className={styles.form} noValidate onSubmit={submit} aria-busy={pending || undefined}>
      <p className={styles.lead}>Choose a new password for your account.</p>
      <PasswordField
        ref={passwordRef}
        label="New password"
        name="new-password"
        autoComplete="new-password"
        value={password}
        error={errors.password}
        hint={errors.password ? undefined : 'At least 6 characters.'}
        onChange={(e) => {
          setPassword(e.target.value);
          if (errors.password) setErrors((s) => ({ ...s, password: undefined }));
        }}
      />
      <PasswordField
        ref={confirmRef}
        label="Repeat new password"
        name="confirm-password"
        autoComplete="new-password"
        value={confirm}
        error={errors.confirm}
        onChange={(e) => {
          setConfirm(e.target.value);
          if (errors.confirm) setErrors((s) => ({ ...s, confirm: undefined }));
        }}
      />
      {problem && <FormMessage tone="error">{problem}</FormMessage>}
      <Button type="submit" variant="cta" tone="teal" size="md" fullWidth loading={pending} disabled={expired} className={styles.submit}>
        Save new password
      </Button>
      {expired && (
        <Button variant="plain" size="sm" onClick={onRequestNew}>
          Request a new link
        </Button>
      )}
    </form>
  );
}

function ExpiredLink({ onRequestNew }: { onRequestNew: () => void }) {
  return (
    <AuthLayout title="Link expired">
      <FormMessage tone="error">{EXPIRED_MESSAGE}</FormMessage>
      <Button variant="cta" tone="teal" size="md" fullWidth onClick={onRequestNew}>
        Request a new link
      </Button>
    </AuthLayout>
  );
}

/**
 * `/reset-password` (`auth.reset`, public).
 * - Signed out: ask for the e-mail and always answer the same way, registered or not.
 * - The link in that e-mail comes back here; the data layer's `passwordRecovery` event of this
 *   page load (`useSession().recovery`) — never the URL alone — opens "Choose a new password".
 *   Saving signs the player in at home with a toast.
 * - Any other signed-in visitor is sent home; a link that brought no recovery session is "expired".
 */
export default function ResetPasswordScreen({ query }: RouteComponentProps) {
  const { ready, session, recovery } = useSession();
  const [hint] = useState(() => recoveryHint(query));
  const [waited, setWaited] = useState(hint !== 'link');
  const [view, setView] = useState<'auto' | 'request' | 'sent'>('auto');
  const [sentTo, setSentTo] = useState('');
  const leaving = ready && !!session && !recovery && waited;

  useEffect(() => {
    if (waited) return;
    const id = setTimeout(() => setWaited(true), RECOVERY_WAIT_MS);
    return () => clearTimeout(id);
  }, [waited]);

  useEffect(() => {
    if (!leaving) return;
    if (hint !== 'none') toast({ message: EXPIRED_MESSAGE, tone: 'warning' });
    go(ROUTES.home, undefined, { replace: true });
  }, [leaving, hint]);

  const requestNew = () => {
    if (session) void getServices().auth.signOut();
    setView('request');
  };

  if (!ready) return <LoadingScreen overlay label="Opening your reset link…" />;

  if (recovery) {
    return (
      <AuthLayout title="Choose a new password">
        <NewPasswordStep
          onDone={() => {
            playUiSound(UI_SOUNDS.confirm);
            toast({ message: PASSWORD_SAVED_MESSAGE, tone: 'success' });
            go(ROUTES.home, undefined, { replace: true });
          }}
          onRequestNew={requestNew}
        />
      </AuthLayout>
    );
  }

  if (session || !waited) return <LoadingScreen overlay label="Opening your reset link…" />;

  if (view === 'auto' && hint !== 'none') return <ExpiredLink onRequestNew={() => setView('request')} />;

  if (view === 'sent') {
    return (
      <AuthLayout title="Check your inbox">
        <span className={styles.mailIcon} aria-hidden="true">
          <Icon name="success" />
        </span>
        <p className={styles.lead} role="status">
          If an account exists for <span className={styles.email}>{sentTo}</span>, we have sent it a link to choose a new password. Open the link on this device; it is valid for a limited time. Check the spam folder if nothing arrives within a few minutes.
        </p>
        <div className={styles.actions}>
          <Button variant="cta" tone="teal" size="md" fullWidth onClick={() => go(ROUTES.login, undefined, { replace: true })}>
            Back to log in
          </Button>
          <Button variant="plain" size="sm" onClick={() => setView('request')}>
            Use another e-mail address
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Reset your password">
      <RequestStep
        onSent={(email) => {
          setSentTo(email);
          setView('sent');
        }}
      />
    </AuthLayout>
  );
}
