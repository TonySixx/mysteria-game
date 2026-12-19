import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { RouteComponentProps } from '../../app/routeTypes';
import { emailProblem, getServices, isDataError, passwordProblem, type AuthService } from '../../data';
import { useSession } from '../../data/react/hooks';
import { CONTACT_EMAIL } from '../../legal';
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
import { isRecoveryLink } from './recovery';
import styles from './Auth.module.css';

/**
 * Self-service reset (WP-DATA adds these to AuthService; until they exist the screen offers the
 * e-mail path). Typed as optional so the screen compiles before and after that delivery.
 */
type ResetCapableAuth = AuthService & {
  requestPasswordReset?: (email: string) => Promise<unknown>;
  updatePassword?: (password: string) => Promise<unknown>;
};

type Step = 'request' | 'sent' | 'fallback' | 'newPassword' | 'done';

const auth = () => getServices().auth as ResetCapableAuth;

const MAILTO = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Mysteria – password reset')}&body=${encodeURIComponent(
  'Hello,\n\nI cannot log in to Mysteria. Please help me reset the password of the account that uses this e-mail address.\n\nUsername (if you remember it): \n',
)}`;

function RequestStep({ onSent, onFallback }: { onSent: (email: string) => void; onFallback: () => void }) {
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
    const request = auth().requestPasswordReset;
    if (!request) return onFallback();
    setPending(true);
    try {
      await request.call(auth(), email.trim());
      onSent(email.trim());
    } catch (err) {
      // Never reveal whether an address is registered: "not found" reads like success.
      if (isDataError(err, 'notFound')) onSent(email.trim());
      else if (isDataError(err, 'unavailable')) onFallback();
      else {
        const p = authProblem(err, 'reset');
        if (p.field === 'email') {
          setError(p.message);
          ref.current?.focus();
        } else setProblem(p.message);
        playUiSound(UI_SOUNDS.invalid);
      }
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

function NewPasswordStep({ onDone, onExpired }: { onDone: () => void; onExpired: () => void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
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
    const update = auth().updatePassword;
    if (!update) {
      setProblem('Changing the password is not available yet. Please contact us by e-mail.');
      return;
    }
    setPending(true);
    try {
      await update.call(auth(), password);
      onDone();
    } catch (err) {
      if (isDataError(err, 'unauthenticated')) return onExpired();
      const p = authProblem(err, 'newPassword');
      if (p.field === 'password') {
        setErrors({ password: p.message });
        passwordRef.current?.focus();
      } else setProblem(p.message);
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
      <Button type="submit" variant="cta" tone="teal" size="md" fullWidth loading={pending} className={styles.submit}>
        Save new password
      </Button>
    </form>
  );
}

/**
 * `/reset-password` (`auth.reset`, public). Step 1 asks for the e-mail and always answers the
 * same way, whether or not the address is registered. The link in that e-mail opens step 2
 * (choose a new password) with a recovery session. Without the reset API, or when the server
 * says it is unavailable, the player is told how to get help by e-mail.
 */
export default function ResetPasswordScreen({ query }: RouteComponentProps) {
  const { ready, session } = useSession();
  const [step, setStep] = useState<Step>(() => (isRecoveryLink(query) ? 'newPassword' : 'request'));
  const [sentTo, setSentTo] = useState('');

  useEffect(
    () =>
      getServices().auth.onSessionChange((_session, event) => {
        if ((event as string) === 'passwordRecovery') setStep('newPassword');
      }),
    [],
  );

  if (step === 'newPassword') {
    if (!ready) return <LoadingScreen overlay label="Opening your reset link…" />;
    if (!session) {
      return (
        <AuthLayout title="Link expired">
          <FormMessage tone="error">This reset link has expired or was already used. Please request a new one.</FormMessage>
          <Button variant="cta" tone="teal" size="md" fullWidth onClick={() => setStep('request')}>
            Request a new link
          </Button>
        </AuthLayout>
      );
    }
    return (
      <AuthLayout title="Choose a new password">
        <NewPasswordStep
          onDone={() => {
            playUiSound(UI_SOUNDS.confirm);
            setStep('done');
          }}
          onExpired={() => setStep('request')}
        />
      </AuthLayout>
    );
  }

  if (step === 'done') {
    return (
      <AuthLayout title="Password changed">
        <span className={styles.mailIcon} aria-hidden="true">
          <Icon name="success" />
        </span>
        <p className={styles.lead} role="status">
          Your new password is saved. Use it the next time you log in.
        </p>
        <Button
          variant="cta"
          tone="teal"
          size="md"
          fullWidth
          onClick={() => {
            toast({ message: 'Password changed.', tone: 'success' });
            go(session ? ROUTES.home : ROUTES.login, undefined, { replace: true });
          }}
        >
          Continue
        </Button>
      </AuthLayout>
    );
  }

  if (step === 'sent') {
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
          <Button variant="plain" size="sm" onClick={() => setStep('request')}>
            Use another e-mail address
          </Button>
        </div>
      </AuthLayout>
    );
  }

  if (step === 'fallback') {
    return (
      <AuthLayout title="Reset your password">
        <p className={styles.lead}>
          Write to us from the e-mail address of your account and we will help you set a new password: <span className={styles.email}>{CONTACT_EMAIL}</span>
        </p>
        <div className={styles.actions}>
          <Button variant="cta" tone="teal" size="md" fullWidth onClick={() => window.location.assign(MAILTO)}>
            Write an e-mail
          </Button>
        </div>
        <p className={styles.switch}>
          <RouteLink to={ROUTES.login} replace className={styles.link}>
            Back to log in
          </RouteLink>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Reset your password">
      <RequestStep
        onSent={(email) => {
          setSentTo(email);
          setStep('sent');
        }}
        onFallback={() => setStep('fallback')}
      />
    </AuthLayout>
  );
}
