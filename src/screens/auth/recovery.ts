/**
 * Hints in the URL that a password-reset link was just opened. They never open the
 * new-password step by themselves (any signed-in player could type them): only the data layer's
 * `passwordRecovery` event of this page load does (`useSession().recovery`). The hints only make
 * the screen wait a moment for that event before it decides what to show.
 */
export type RecoveryHint = 'none' | 'link' | 'failed';

/** Toast after a new password was saved (the player is then signed in at home). */
export const PASSWORD_SAVED_MESSAGE = 'Your new password is saved.';
export const EXPIRED_LINK_MESSAGE = 'This reset link has expired or was already used. Please request a new one.';

/** How long the reset screen waits for the `passwordRecovery` event when the URL carries a hint. */
export const RECOVERY_WAIT_MS = 2500;

export function recoveryHint(query: URLSearchParams, hash = typeof window !== 'undefined' ? window.location.hash : ''): RecoveryHint {
  const fragment = new URLSearchParams(hash.replace(/^#/, ''));
  // Supabase sends an expired or used link back with the error in the fragment (or query).
  if (fragment.has('error_code') || fragment.has('error') || query.has('error_code')) return 'failed';
  const inQuery = query.get('step') === 'new' || query.get('type') === 'recovery' || query.has('code');
  const inFragment = fragment.get('type') === 'recovery' || fragment.has('access_token');
  return inQuery || inFragment ? 'link' : 'none';
}
