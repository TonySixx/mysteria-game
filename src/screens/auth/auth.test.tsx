import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setServices, USERNAME_PROBLEM_MESSAGES } from '../../data';
import { CONSENT_ERROR } from '../../legal/copy';
import { createFakeServices, type FakeWorld } from '../menu/fakeServices';
import { useWelcomeNote } from '../menu/welcome';
import LoginScreen from './LoginScreen';
import RegisterScreen from './RegisterScreen';
import ResetPasswordScreen from './ResetPasswordScreen';
import { isRecoveryLink } from './recovery';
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

  it('never reveals whether the address is registered', async () => {
    const request = vi.fn().mockResolvedValue(undefined);
    install({}, { requestPasswordReset: request });
    render(<ResetPasswordScreen params={{}} query={query()} />);
    type('E-mail', 'someone@example.test');
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByText(/If an account exists for/)).toBeInTheDocument();
    expect(request).toHaveBeenCalledWith('someone@example.test');
  });

  it('offers the e-mail path while the reset API is missing', async () => {
    install();
    render(<ResetPasswordScreen params={{}} query={query()} />);
    type('E-mail', 'someone@example.test');
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByRole('button', { name: 'Write an e-mail' })).toBeInTheDocument();
  });

  it('opens the new-password step from the recovery link', async () => {
    const update = vi.fn().mockResolvedValue(undefined);
    install({ session: createFakeServices().world.session }, { updatePassword: update });
    render(<ResetPasswordScreen params={{}} query={query('step=new')} />);
    expect(await screen.findByRole('heading', { name: 'Choose a new password' })).toBeInTheDocument();
    type(/^New password/, 'better1');
    type(/^Repeat new password/, 'better1');
    fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(await screen.findByRole('heading', { name: 'Password changed' })).toBeInTheDocument();
    expect(update).toHaveBeenCalledWith('better1');
  });

  it('says an expired link has expired', async () => {
    install({ session: null });
    render(<ResetPasswordScreen params={{}} query={query('step=new')} />);
    expect(await screen.findByRole('heading', { name: 'Link expired' })).toBeInTheDocument();
  });

  it('recognises recovery links', () => {
    expect(isRecoveryLink(query('step=new'), '')).toBe(true);
    expect(isRecoveryLink(query(''), '#access_token=x&type=recovery')).toBe(true);
    expect(isRecoveryLink(query(''), '')).toBe(false);
  });
});
