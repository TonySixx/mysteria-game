/**
 * The password-recovery link brings the player back to `/reset-password`. WP-DATA sends it with
 * `redirectTo = <origin>/reset-password?step=new`; Supabase's own marker (`type=recovery` in the
 * hash, before supabase-js consumes it, or in the query) is accepted too.
 */
export function isRecoveryLink(query: URLSearchParams, hash = typeof window !== 'undefined' ? window.location.hash : ''): boolean {
  return query.get('step') === 'new' || query.get('type') === 'recovery' || /(^#|&)type=recovery(&|$)/.test(hash);
}
