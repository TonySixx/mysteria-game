import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setServices } from '../data';
import { Capabilities } from '../data/supabase/capabilities';
import { FakeSupabase, type FakeRoute, type FakeUser } from '../data/supabase/fakeSupabase';
import { createSupabaseServices } from '../data/supabase/services';
import { CHECK_FAILED_TITLE, PROMPT_TITLE } from './copy';
import { LEGAL_CHECK_TIMEOUT_MS, LegalGate } from './LegalGate';
import { PRIVACY_VERSION, TERMS_VERSION } from './versions';

const profile = { id: 'user-1', username: 'Merlin', rank: 1000, wins: 0, losses: 0, total_games: 0, hero_id: 1 };

function mount(routes: Record<string, FakeRoute>, user: FakeUser) {
  const fake = new FakeSupabase({ 'select:profiles': { data: [profile] }, 'select:player_currency': { data: [{ gold_amount: 1 }] }, ...routes }, { user });
  setServices(createSupabaseServices(fake.client, new Capabilities()), { cached: true });
  return render(<LegalGate />);
}

const legal = (accepted: boolean) => ({
  accepted,
  termsVersion: accepted ? TERMS_VERSION : null,
  privacyVersion: accepted ? PRIVACY_VERSION : null,
  acceptedAt: null,
  currentTermsVersion: TERMS_VERSION,
  currentPrivacyVersion: PRIVACY_VERSION,
  needsAcceptance: !accepted,
});

const account = (accepted: boolean) => ({ data: { profile: { id: 'user-1', username: 'Merlin' }, gold: 0, legal: legal(accepted), created: false, usernameAdjusted: false } });

afterEach(() => setServices(null));

describe('LegalGate (connected)', () => {
  it('before 2.0: prompts when the session metadata has no acceptance', async () => {
    mount({}, { id: 'user-1', user_metadata: {} });
    expect(await screen.findByRole('dialog', { name: PROMPT_TITLE })).toBeInTheDocument();
  });

  it('before 2.0: no prompt when the metadata records the current version', async () => {
    const view = mount({}, { id: 'user-1', user_metadata: { legal: { terms_version: TERMS_VERSION }, privacy_version_seen: PRIVACY_VERSION } });
    await waitFor(() => expect(view.container).toBeEmptyDOMElement());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('2.0: the server record decides, even if the metadata claims acceptance (D3)', async () => {
    mount({ 'rpc:ensure_my_profile': account(false) }, { id: 'user-1', user_metadata: { legal: { terms_version: TERMS_VERSION }, privacy_version_seen: PRIVACY_VERSION } });
    expect(await screen.findByRole('dialog', { name: PROMPT_TITLE })).toBeInTheDocument();
  });

  it('2.0: accepted on the server → no prompt without metadata', async () => {
    mount({ 'rpc:ensure_my_profile': account(true) }, { id: 'user-1', user_metadata: { privacy_version_seen: PRIVACY_VERSION } });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('2.0: an account load that never answers blocks after the timeout instead of letting the player in (I10)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      mount({ 'rpc:ensure_my_profile': () => new Promise(() => undefined) }, { id: 'user-1', user_metadata: { legal: { terms_version: TERMS_VERSION } } });
      for (let i = 0; i < 5; i += 1) await act(async () => Promise.resolve());
      expect(screen.queryByRole('alertdialog')).toBeNull();
      act(() => vi.advanceTimersByTime(LEGAL_CHECK_TIMEOUT_MS));
      expect(screen.getByRole('alertdialog', { name: CHECK_FAILED_TITLE })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows nothing during a password-recovery session', async () => {
    const fake = new FakeSupabase({ 'rpc:ensure_my_profile': account(false) }, { user: { id: 'user-1', user_metadata: {} } });
    setServices(createSupabaseServices(fake.client, new Capabilities()), { cached: true });
    render(<LegalGate />);
    expect(await screen.findByRole('dialog', { name: PROMPT_TITLE })).toBeInTheDocument();
    act(() => fake.emit('PASSWORD_RECOVERY'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
