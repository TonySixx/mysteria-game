import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { cardFromRow, createSupabaseServices } from './services';

function fakeClient(overrides: Record<string, unknown> = {}) {
  const session = { access_token: 'tok', user: { id: 'u1', user_metadata: { legal: { terms_version: '1.0' }, privacy_version_seen: '1.0' } } };
  const auth = {
    getSession: vi.fn(async () => ({ data: { session }, error: null })),
    signUp: vi.fn(async () => ({ data: { user: session.user, session }, error: null })),
    updateUser: vi.fn(async () => ({ data: { user: session.user }, error: null })),
    refreshSession: vi.fn(async () => ({ data: { user: session.user, session }, error: null })),
    ...overrides,
  };
  return { client: { auth } as unknown as SupabaseClient, auth };
}

describe('supabase data services', () => {
  it('maps card rows to camelCase domain cards', () => {
    expect(cardFromRow({ id: 7, name: 'Fireball', type: 'spell', rarity: 'Rare', mana_cost: 4, attack: null, health: null, effect: 'Deal 6', image: 'fireball' })).toEqual({
      id: 7,
      name: 'Fireball',
      type: 'spell',
      rarity: 'rare',
      manaCost: 4,
      attack: null,
      health: null,
      effect: 'Deal 6',
      image: 'fireball',
    });
  });

  it('records the registration consent in user metadata (registration-consent.md §5)', async () => {
    const { client, auth } = fakeClient();
    const services = createSupabaseServices(client);
    const session = await services.auth.signUp({ email: 'a@b.c', password: 'secret1', username: 'tester', consent: { termsVersion: '1.0', privacyVersion: '1.0', ageConfirmed: true } });
    const options = (auth.signUp.mock.calls[0] as unknown as [{ options: { data: { username: string; legal: Record<string, unknown>; privacy_version_seen: string } } }])[0].options;
    expect(options.data.username).toBe('tester');
    expect(options.data.legal).toMatchObject({ terms_version: '1.0', privacy_version: '1.0', age_confirmed: true, source: 'registration' });
    expect(typeof options.data.legal.accepted_at).toBe('string');
    expect(options.data.privacy_version_seen).toBe('1.0');
    expect(session).toEqual({ userId: 'u1', accessToken: 'tok', acceptedTermsVersion: '1.0', privacyVersionSeen: '1.0' });
  });

  it('accepting new terms updates metadata from the login prompt and refreshes the token', async () => {
    const { client, auth } = fakeClient();
    await createSupabaseServices(client).auth.acceptLegal({ termsVersion: '1.1', privacyVersion: '1.0', ageConfirmed: true });
    expect(auth.updateUser).toHaveBeenCalledWith({ data: expect.objectContaining({ legal: expect.objectContaining({ terms_version: '1.1', source: 'login_prompt' }) }) });
    expect(auth.refreshSession).toHaveBeenCalled();
  });

  it('surfaces Supabase errors as exceptions', async () => {
    const { client } = fakeClient({ signUp: vi.fn(async () => ({ data: { user: null, session: null }, error: { message: 'User already registered' } })) });
    await expect(
      createSupabaseServices(client).auth.signUp({ email: 'a@b.c', password: 'secret1', username: 'x', consent: { termsVersion: '1.0', privacyVersion: '1.0', ageConfirmed: true } }),
    ).rejects.toThrow('User already registered');
  });
});
