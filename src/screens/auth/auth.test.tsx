import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { navigate, useLocation } from '../../app/router';
import { DataError, setServices, USERNAME_PROBLEM_MESSAGES } from '../../data';
import { CONSENT_ERROR } from '../../legal/copy';
import { useToasts } from '../../ui/components/toastStore';
import { createFakeServices, fakeSession, type FakeWorld } from '../menu/fakeServices';
import { useWelcomeNote } from '../menu/welcome';
import LoginScreen from './LoginScreen';
import RegisterScreen from './RegisterScreen';
import ResetPasswordScreen from './ResetPasswordScreen';
import { EXPIRED_LINK_MESSAGE, PASSWORD_SAVED_MESSAGE, RECOVERY_WAIT_MS, recoveryHint } from './recovery';
import { USERNAME_CHECK_DELAY_MS } from './useUsernameCheck';

function install(world: Partial<FakeWorld> = {}, extraAuth: Record<string, unknown> = {}) {
  const fake = createFakeServices({ session: null, ...world }, extraAuth);
  setServices(fake.services, { cached: true });
  return fake;
}

afterEach(() => {
  setServices(null);
  useWelcomeNote.getState().setNote(null);
  vi.useRealTimers();
});

const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('LoginScreen', () => {
  it('checks the fields locally before asking the server', async () => {
    const fake = install();
    render(<LoginScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('Please enter your e-mail address.')).toBeInTheDocument();
    expect(screen.getByText('Please enter your password.')).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail')).toHaveFocus();
    expect(fake.calls).not.toContain('auth.signIn');
  });

  it('signs in with the trimmed e-mail', async () => {
    const fake = install();
    render(<LoginScreen />);
    type('E-mail', '  player@example.test ');
    type(/^Password/, 'secret1');
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
    await waitFor(() => expect(fake.calls).toContain('auth.signIn'));
    expect(fake.args['auth.signIn']).toEqual(['player@example.test', 'secret1']);
  });

  it('shows wrong credentials as one message without blaming a field', async () => {
    install({ failures: { 'auth.signIn': 'invalidCredentials' } });
    render(<LoginScreen />);
    type('E-mail', 'player@example.test');
    type(/^Password/, 'wrong-password');
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/e-mail or password/i);
    expect(screen.getByLabelText('E-mail')).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('explains an unconfirmed e-mail', async () => {
    install({ failures: { 'auth.signIn': 'emailNotConfirmed' } });
    render(<LoginScreen />);
    type('E-mail', 'player@example.test');
    type(/^Password/, 'secret1');
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/confirm/i);
  });

  it('says the server may be waking up when sign-in takes long', async () => {
    vi.useFakeTimers();
    install({ hang: ['auth.signIn'] });
    render(<LoginScreen />);
    type('E-mail', 'player@example.test');
    type(/^Password/, 'secret1');
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_500);
    });
    expect(screen.getByText(/waking up/i)).toBeInTheDocument();
  });

  it('links to the reset and register screens', () => {
    install();
    render(<LoginScreen />);
    expect(screen.getByRole('link', { name: 'Forgot your password?' })).toHaveAttribute('href', '/reset-password');
    expect(screen.getByRole('link', { name: 'Create an account' })).toHaveAttribute('href', '/register');
  });
});

describe('RegisterScreen', () => {
  const fill = (username = 'Lumen') => {
    type('Username', username);
    type('E-mail', 'new@example.test');
    type(/^Password/, 'secret1');
    type(/^Repeat password/, 'secret1');
  };

  it('keeps the submit enabled and shows the consent error when the box is unticked', async () => {
    const fake = install();
    render(<RegisterScreen />);
    fill();
    const submit = screen.getByRole('button', { name: 'Create account' });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    expect(await screen.findByText(CONSENT_ERROR)).toBeInTheDocument();
    expect(screen.getByRole('checkbox')).toHaveFocus();
    expect(fake.calls).not.toContain('auth.signUp');
  });

  it('refuses non-ASCII and reserved usernames inline with the shared messages', async () => {
    vi.useFakeTimers();
    const fake = install();
    render(<RegisterScreen />);
    type('Username', 'Lümen');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(USERNAME_CHECK_DELAY_MS + 50);
    });
    expect(screen.getAllByText(USERNAME_PROBLEM_MESSAGES.invalid_characters).length).toBeGreaterThan(0);
    type('Username', 'Admin');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(USERNAME_CHECK_DELAY_MS + 50);
    });
    expect(screen.getAllByText(USERNAME_PROBLEM_MESSAGES.reserved).length).toBeGreaterThan(0);
    expect(fake.calls).not.toContain('auth.checkUsername');
  });

  it('checks the username live after a pause in typing: rules, then availability', async () => {
    vi.useFakeTimers();
    install();
    render(<RegisterScreen />);
    type('Username', 'ab');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(USERNAME_CHECK_DELAY_MS + 50);
    });
    expect(screen.getByLabelText('Username')).toHaveAttribute('aria-invalid', 'true');
    type('Username', 'taken');
    expect(screen.getByText(/Checking availability/)).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(USERNAME_CHECK_DELAY_MS + 50);
    });
    expect(screen.getByLabelText('Username')).toHaveAttribute('aria-invalid', 'true');
    type('Username', 'Lumen');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(USERNAME_CHECK_DELAY_MS + 50);
    });
    expect(screen.getByText('Available')).toBeInTheDocument();
  });

  it('refuses mismatched passwords', async () => {
    install();
    render(<RegisterScreen />);
    fill();
    type(/^Repeat password/, 'secret2');
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Passwords do not match.')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Repeat password/)).toHaveFocus();
  });

  it('signs up with the consent record and leaves a note for the welcome', async () => {
    const fake = install({ adjustUsername: 'Lumen2' });
    render(<RegisterScreen />);
    fill();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(useWelcomeNote.getState().note).not.toBeNull());
    const [input] = fake.args['auth.signUp'] as [{ username: string; consent: { ageConfirmed: boolean } }];
    expect(input.username).toBe('Lumen');
    expect(input.consent.ageConfirmed).toBe(true);
    expect(useWelcomeNote.getState().note).toMatchObject({ username: 'Lumen2', usernameAdjusted: true, requested: 'Lumen' });
  });

  it('asks to confirm the e-mail when sign-up returns no session', async () => {
    install({ confirmEmail: true });
    render(<RegisterScreen />);
    fill();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('heading', { name: 'Confirm your e-mail' })).toBeInTheDocument();
    expect(screen.getByText('new@example.test')).toBeInTheDocument();
  });

  it('puts a server error on its field (e-mail taken)', async () => {
    install({ failures: { 'auth.signUp': 'emailTaken' } });
    render(<RegisterScreen />);
    fill();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(screen.getByLabelText('E-mail')).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByLabelText('E-mail')).toHaveFocus();
  });

  it('shows a general error above the button (rate limited)', async () => {
    install({ failures: { 'auth.signUp': 'rateLimited' } });
    render(<RegisterScreen />);
    fill();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/.+/);
    expect(screen.getByRole('button', { name: 'Create account' })).toBeEnabled();
  });
});

describe('ResetPasswordScreen', () => {
  const query = (search = '') => new URLSearchParams(search);
  const later = { timeout: RECOVERY_WAIT_MS + 2000 };

  beforeEach(() => {
    window.location.hash = '';
    navigate('/reset-password');
  });
  afterEach(() => {
    window.location.hash = '';
    useToasts.getState().clear();
  });

  async function openRecovery(extraAuth: Record<string, unknown> = {}) {
    const fake = install({ session: fakeSession() }, extraAuth);
    render(<ResetPasswordScreen params={{}} query={query('code=abc')} />);
    await act(async () => {
      fake.emit(fake.world.session, 'passwordRecovery');
    });
    expect(await screen.findByRole('heading', { name: 'Choose a new password' })).toBeInTheDocument();
    return fake;
  }

  it('asks for the e-mail and never reveals whether the address is registered', async () => {
    const fake = install();
    render(<ResetPasswordScreen params={{}} query={query()} />);
    await screen.findByLabelText('E-mail');
    type('E-mail', ' someone@example.test ');
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByText(/If an account exists for/)).toBeInTheDocument();
    expect(fake.args['auth.requestPasswordReset']).toEqual(['someone@example.test']);
  });

  it('shows a refusal the player can act on', async () => {
    install({ failures: { 'auth.requestPasswordReset': 'rateLimited' } });
    render(<ResetPasswordScreen params={{}} query={query()} />);
    await screen.findByLabelText('E-mail');
    type('E-mail', 'someone@example.test');
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/.+/);
    expect(screen.queryByText(/If an account exists for/)).toBeNull();
  });

  it('never opens the new-password step from the URL alone', async () => {
    install({ session: fakeSession() });
    render(<ResetPasswordScreen params={{}} query={query('step=new&type=recovery')} />);
    await waitFor(() => expect(useLocation.getState().pathname).toBe('/'), later);
    expect(screen.queryByRole('heading', { name: 'Choose a new password' })).toBeNull();
  });

  it('sends any other signed-in visitor home', async () => {
    install({ session: fakeSession() });
    render(<ResetPasswordScreen params={{}} query={query()} />);
    await waitFor(() => expect(useLocation.getState().pathname).toBe('/'));
    expect(screen.queryByRole('textbox', { name: 'E-mail' })).toBeNull();
  });

  it('opens the step on the recovery event; saving signs the player in at home with a toast', async () => {
    const fake = await openRecovery();
    type(/^New password/, 'better1');
    type(/^Repeat new password/, 'better1');
    fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));
    await waitFor(() => expect(useLocation.getState().pathname).toBe('/'));
    expect(useToasts.getState().items.map((t) => t.message)).toContain(PASSWORD_SAVED_MESSAGE);
    expect(fake.calls).toContain('auth.updatePassword');
  });

  it('shows weak, same and expired refusals on the password field', async () => {
    const update = vi
      .fn()
      .mockRejectedValueOnce(new DataError('weakPassword', { message: 'Password should be at least 8 characters.', details: { field: 'password' } }))
      .mockRejectedValueOnce(new DataError('validation', { message: 'Choose a password that is different from your current one.' }))
      .mockRejectedValueOnce(new DataError('unauthenticated', { message: 'This password-reset link has expired. Please request a new one.' }));
    await openRecovery({ updatePassword: update });
    type(/^New password/, 'better1');
    type(/^Repeat new password/, 'better1');
    const save = screen.getByRole('button', { name: 'Save new password' });
    const field = () => screen.getByLabelText(/^New password/);
    fireEvent.click(save);
    expect(await screen.findByText('Password should be at least 8 characters.')).toBeInTheDocument();
    expect(field()).toHaveAttribute('aria-invalid', 'true');
    fireEvent.click(save);
    expect(await screen.findByText('Choose a password that is different from your current one.')).toBeInTheDocument();
    fireEvent.click(save);
    expect(await screen.findByText(EXPIRED_LINK_MESSAGE)).toBeInTheDocument();
    expect(field()).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Request a new link' })).toBeInTheDocument();
  });

  it('says a link that brought no recovery session has expired', async () => {
    install({ session: null });
    render(<ResetPasswordScreen params={{}} query={query('step=new')} />);
    expect(await screen.findByRole('heading', { name: 'Link expired' }, later)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Request a new link' }));
    expect(screen.getByRole('button', { name: 'Send reset link' })).toBeInTheDocument();
  });

  it('says a link the server refused has expired at once', async () => {
    window.location.hash = '#error=access_denied&error_code=otp_expired';
    install({ session: null });
    render(<ResetPasswordScreen params={{}} query={query()} />);
    expect(await screen.findByRole('heading', { name: 'Link expired' })).toBeInTheDocument();
  });

  it('reads recovery hints from the URL', () => {
    expect(recoveryHint(query('step=new'), '')).toBe('link');
    expect(recoveryHint(query('code=abc'), '')).toBe('link');
    expect(recoveryHint(query(''), '#access_token=x&type=recovery')).toBe('link');
    expect(recoveryHint(query(''), '#error=access_denied&error_code=otp_expired')).toBe('failed');
    expect(recoveryHint(query(''), '')).toBe('none');
  });
});
