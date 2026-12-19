import { useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import { emailProblem, getServices, passwordProblem, usernameProblem, USERNAME_MAX, USERNAME_MIN, USERNAME_PROBLEM_MESSAGES } from '../../data';
import { ConsentCheckbox, useConsentField } from '../../legal';
import { Button } from '../../ui/components/Button';
import { Icon } from '../../ui/components/Icon';
import { Spinner } from '../../ui/components/Spinner';
import { TextField } from '../../ui/components/TextField';
import { playUiSound, UI_SOUNDS } from '../../ui/sound';
import { go, ROUTES } from '../menu/nav';
import { RouteLink } from '../menu/RouteLink';
import { useWelcomeNote } from '../menu/welcome';
import { AuthLayout } from './AuthLayout';
import { keptNext } from './next';
import { authProblem, type AuthField } from './authErrors';
import { FormMessage } from './FormMessage';
import { PasswordField } from './PasswordField';
import { useUsernameCheck, type UsernameStatus } from './useUsernameCheck';
import styles from './Auth.module.css';

type Field = Exclude<AuthField, 'consent'>;
type FieldErrors = Partial<Record<Field, string>>;
const ORDER: readonly Field[] = ['username', 'email', 'password', 'confirm'];

interface Inbox {
  email: string;
  username: string;
  usernameAdjusted: boolean;
}

function usernameFeedback(status: UsernameStatus): { error?: string; hint: ReactNode } {
  switch (status.state) {
    case 'invalid':
    case 'unavailable':
      return { error: status.message, hint: null };
    case 'checking':
      return {
        hint: (
          <span className={styles.checking}>
            <Spinner size="sm" label={null} /> Checking availability…
          </span>
        ),
      };
    case 'available':
      return {
        hint: (
          <span className={styles.ok}>
            <Icon name="check" /> Available
          </span>
        ),
      };
    case 'unknown':
      return { hint: 'Availability could not be checked right now; it is checked again when you register.' };
    default:
      return { hint: `${USERNAME_MIN}–${USERNAME_MAX} characters: letters A–Z, digits, _ or -. Other players see it.` };
  }
}

/** Screen-reader text for the live check (the visible hint is not announced by itself). */
function usernameAnnouncement(status: UsernameStatus): string {
  if (status.state === 'available') return 'Username available.';
  if (status.state === 'invalid' || status.state === 'unavailable') return status.message;
  return '';
}

/**
 * `/register` (`auth.register`, guests only). Username rules live (src/data/rules.ts) plus a
 * debounced server check; the consent checkbox of WP-LEGAL with the submit button always
 * enabled (an unticked submit shows its accessible error). The server gives every new account
 * its gold, starter collection and an active Starter Deck; the home screen then welcomes the
 * player. With e-mail confirmation on, the account has no session yet: the panel says so.
 */
export default function RegisterScreen() {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const consent = useConsentField();
  const status = useUsernameCheck(username);
  const setNote = useWelcomeNote((s) => s.setNote);
  const usernameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  const focusField = (field: Field) => {
    const refs: Record<Field, RefObject<HTMLInputElement | null>> = { username: usernameRef, email: emailRef, password: passwordRef, confirm: confirmRef };
    refs[field].current?.focus();
  };

  const clear = (field: Field) => {
    if (errors[field]) setErrors((s) => ({ ...s, [field]: undefined }));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const name = username.trim();
    const next: FieldErrors = {};
    const local = usernameProblem(name);
    if (local) next.username = USERNAME_PROBLEM_MESSAGES[local];
    else if (status.state === 'unavailable') next.username = status.message;
    if (!email.trim()) next.email = 'Please enter your e-mail address.';
    else next.email = emailProblem(email) ?? undefined;
    if (!password) next.password = 'Please choose a password.';
    else next.password = passwordProblem(password) ?? undefined;
    if (!confirm) next.confirm = 'Please enter the password again.';
    else if (confirm !== password) next.confirm = 'Passwords do not match.';
    setErrors(next);
    setProblem(null);
    // Consent first: it moves focus to the checkbox; a field error above it takes focus back.
    const record = consent.validate();
    const first = ORDER.find((f) => next[f]);
    if (first) focusField(first);
    if (first || !record) {
      playUiSound(UI_SOUNDS.invalid);
      return;
    }

    setPending(true);
    try {
      const result = await getServices().auth.signUp({ email: email.trim(), password, username: name, consent: record });
      if (result.session) {
        // The router leaves this screen as soon as the session arrives; home shows the welcome.
        setNote({ userId: result.session.userId, username: result.username, usernameAdjusted: result.usernameAdjusted, requested: name });
      } else {
        setInbox({ email: email.trim(), username: result.username, usernameAdjusted: result.usernameAdjusted });
      }
      playUiSound(UI_SOUNDS.confirm);
    } catch (error) {
      const p = authProblem(error, 'register');
      if (p.field && p.field !== 'consent') {
        setErrors({ [p.field]: p.message });
        focusField(p.field);
      } else setProblem(p.message);
      playUiSound(UI_SOUNDS.invalid);
    } finally {
      setPending(false);
    }
  };

  if (inbox) {
    return (
      <AuthLayout title="Confirm your e-mail">
        <span className={styles.mailIcon} aria-hidden="true">
          <Icon name="success" />
        </span>
        <p className={styles.lead} role="status">
          Your account is almost ready. We sent a confirmation link to <span className={styles.email}>{inbox.email}</span>. Open it, then log in — check the spam folder if it does not arrive within a few minutes.
        </p>
        {inbox.usernameAdjusted && (
          <FormMessage tone="info">
            The username you chose was taken in the meantime, so your account is called <strong>{inbox.username}</strong>.
          </FormMessage>
        )}
        <div className={styles.actions}>
          <Button variant="cta" tone="teal" size="md" fullWidth onClick={() => go(ROUTES.login, undefined, { replace: true, query: keptNext() })}>
            Back to log in
          </Button>
        </div>
      </AuthLayout>
    );
  }

  const feedback = usernameFeedback(status);
  const usernameError = errors.username ?? feedback.error;

  return (
    <AuthLayout title="Create your account" tab="register">
      <form className={styles.form} noValidate onSubmit={submit} aria-busy={pending || undefined}>
        <span className="v2-visually-hidden" aria-live="polite">
          {errors.username ? '' : usernameAnnouncement(status)}
        </span>
        <div className={styles.pair}>
          <TextField
            ref={usernameRef}
            label="Username"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={USERNAME_MAX + 10}
            value={username}
            error={usernameError}
            hint={usernameError ? undefined : feedback.hint}
            onChange={(e) => {
              setUsername(e.target.value);
              clear('username');
            }}
          />
          <TextField
            ref={emailRef}
            label="E-mail"
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            error={errors.email}
            onChange={(e) => {
              setEmail(e.target.value);
              clear('email');
            }}
          />
        </div>
        <div className={styles.pair}>
          <PasswordField
            ref={passwordRef}
            label="Password"
            name="new-password"
            autoComplete="new-password"
            value={password}
            error={errors.password}
            hint={errors.password ? undefined : 'At least 6 characters.'}
            onChange={(e) => {
              setPassword(e.target.value);
              clear('password');
            }}
          />
          <PasswordField
            ref={confirmRef}
            label="Repeat password"
            name="confirm-password"
            autoComplete="new-password"
            value={confirm}
            error={errors.confirm}
            onChange={(e) => {
              setConfirm(e.target.value);
              clear('confirm');
            }}
          />
        </div>
        <ConsentCheckbox {...consent.props} disabled={pending} className={styles.consent} />
        {problem && <FormMessage tone="error">{problem}</FormMessage>}
        <Button type="submit" variant="cta" tone="teal" size="md" fullWidth loading={pending} className={styles.submit}>
          Create account
        </Button>
      </form>
      <p className={styles.switch}>
        Already have an account?{' '}
        <RouteLink to={ROUTES.login} replace query={keptNext()} className={styles.link}>
          Log in
        </RouteLink>
      </p>
    </AuthLayout>
  );
}
