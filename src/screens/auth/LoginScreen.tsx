import { useRef, useState, type FormEvent } from 'react';
import { emailProblem, getServices } from '../../data';
import { Button } from '../../ui/components/Button';
import { TextField } from '../../ui/components/TextField';
import { playUiSound, UI_SOUNDS } from '../../ui/sound';
import { ROUTES } from '../menu/nav';
import { RouteLink } from '../menu/RouteLink';
import { AuthLayout } from './AuthLayout';
import { keptNext } from './next';
import { authProblem, SLOW_LOGIN_MS, SLOW_SERVER_MESSAGE } from './authErrors';
import { FormMessage } from './FormMessage';
import { PasswordField } from './PasswordField';
import styles from './Auth.module.css';

interface FieldErrors {
  email?: string;
  password?: string;
}

/**
 * `/login` (`auth.login`, guests only). A successful sign-in changes the session, and the
 * router then takes the player to the home menu (guest routes redirect signed-in players).
 */
export default function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [slow, setSlow] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const next: FieldErrors = {};
    if (!email.trim()) next.email = 'Please enter your e-mail address.';
    else {
      const bad = emailProblem(email);
      if (bad) next.email = bad;
    }
    if (!password) next.password = 'Please enter your password.';
    setErrors(next);
    setProblem(null);
    if (next.email || next.password) {
      playUiSound(UI_SOUNDS.invalid);
      (next.email ? emailRef : passwordRef).current?.focus();
      return;
    }
    setPending(true);
    const timer = setTimeout(() => setSlow(true), SLOW_LOGIN_MS);
    try {
      await getServices().auth.signIn(email, password);
    } catch (error) {
      setProblem(authProblem(error, 'login').message);
      playUiSound(UI_SOUNDS.invalid);
    } finally {
      clearTimeout(timer);
      setSlow(false);
      setPending(false);
    }
  };

  return (
    <AuthLayout title="Log in" tab="login">
      <form className={styles.form} noValidate onSubmit={submit} aria-busy={pending || undefined}>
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
            if (errors.email) setErrors((s) => ({ ...s, email: undefined }));
          }}
        />
        <PasswordField
          ref={passwordRef}
          label="Password"
          name="password"
          autoComplete="current-password"
          value={password}
          error={errors.password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (errors.password) setErrors((s) => ({ ...s, password: undefined }));
          }}
        />
        <div className={styles.row}>
          <RouteLink to={ROUTES.reset} className={styles.link}>
            Forgot your password?
          </RouteLink>
        </div>
        {problem && <FormMessage tone="error">{problem}</FormMessage>}
        {slow && !problem && <FormMessage tone="info">{SLOW_SERVER_MESSAGE}</FormMessage>}
        <Button type="submit" variant="cta" tone="teal" size="md" fullWidth loading={pending} className={styles.submit}>
          Log in
        </Button>
      </form>
      <p className={styles.switch}>
        New to Mysteria?{' '}
        <RouteLink to={ROUTES.register} replace query={keptNext()} className={styles.link}>
          Create an account
        </RouteLink>
      </p>
    </AuthLayout>
  );
}
