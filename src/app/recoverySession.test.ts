import { describe, expect, it } from 'vitest';
import { signedInPlayer } from './gameSession';

const session = { userId: 'u1', email: 'a@example.test', username: null, accessToken: 't', expiresAt: null, acceptedTermsVersion: null, privacyVersionSeen: null };

describe('a password-reset (recovery) session in the shell', () => {
  it('is not a signed-in player: no game session, legal gate or session problems until the password is set', () => {
    expect(signedInPlayer({ session, recovery: true })).toBeNull();
    expect(signedInPlayer({ session, recovery: false })).toBe(session);
    expect(signedInPlayer({ session: null, recovery: false })).toBeNull();
  });
});
