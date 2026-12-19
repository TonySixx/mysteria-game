/**
 * The app shell's legal gate (mounted only while a session exists; no props). It connects
 * `LegalGateView` from `src/legal` to the data layer. It lives in `screens/` because the layer
 * rule does not let `src/legal` import `src/data` yet (ARCHITECTURE §2.1 allows it); it moves to
 * `src/legal/LegalGate.tsx` once eslint.config.js does.
 *
 * Gating record (review finding D3): with the 2.0 backend the server's `legal_acceptances`
 * (via `ensure_my_profile`) decides; the user-editable metadata copy only before that.
 */
import { useCallback } from 'react';
import { getServices, legalGateInfo } from '../../data';
import { useMyAccount, useSession } from '../../data/react/hooks';
import { LegalGateView, type LegalConsentRecord } from '../../legal';

export function LegalGate() {
  const { session } = useSession();
  const account = useMyAccount(session !== null);
  const info = legalGateInfo(session, account.data, account.status === 'error');

  const accept = useCallback((consent: LegalConsentRecord) => getServices().auth.acceptLegal(consent), []);
  const privacySeen = useCallback((version: string) => getServices().auth.markPrivacySeen(version).catch(() => undefined), []);
  const signOut = useCallback(() => getServices().auth.signOut(), []);

  if (!session || !info) return null;
  // Keyed by user: a different account starts with a fresh prompt state.
  return <LegalGateView key={session.userId} session={info} onAccept={accept} onPrivacySeen={privacySeen} onSignOut={signOut} />;
}
