/**
 * The app shell's legal gate (mounted only while a session exists; no props). It connects
 * `LegalGateView` to the data layer (ARCHITECTURE §2.1: legal may use `data` via `getServices`).
 *
 * Decision (`legalGateDecision`, review D3/M2/M3): with the 2.0 backend the server's record
 * (`ensure_my_profile` → `legal`) decides and its current versions are shown and accepted; the
 * user-editable metadata only while that record is known not to exist. When the account cannot
 * be read, the gate blocks with "try again / log out" and retries by itself.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { log } from '../core/log';
import { getServices, legalGateDecision, type Session } from '../data';
import { useMyAccount, useSession } from '../data/react/hooks';
import { LegalCheckFailed } from './LegalCheckFailed';
import { LegalGateView } from './LegalGateView';
import { PRIVACY_VERSION, TERMS_VERSION, type LegalConsentRecord } from './versions';

/** The account load counts as failed after this long without an answer (review I10). */
export const LEGAL_CHECK_TIMEOUT_MS = 15_000;
const RETRY_FIRST_MS = 2_000;
const RETRY_MAX_MS = 30_000;

export function LegalGate() {
  const { session, recovery } = useSession();
  if (!session || recovery) return null;
  // Keyed by user: a different account starts with a fresh state.
  return <ConnectedGate key={session.userId} session={session} />;
}

function ConnectedGate({ session }: { session: Session }) {
  const account = useMyAccount(true);
  const [slow, setSlow] = useState(false);
  const attempts = useRef(0);

  const waiting = account.data === undefined && account.error === null;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setSlow(true), LEGAL_CHECK_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  const decision = legalGateDecision({
    session,
    account: account.data,
    accountFailed: account.data === undefined && (account.error !== null || slow),
    source: getServices().features?.legalRecord() ?? 'unknown',
  });

  // Unverified: try again with growing pauses (2 s, 4 s, … 30 s) until the record can be read.
  const { reload } = account;
  const unverified = decision.state === 'unverified';
  useEffect(() => {
    if (!unverified) {
      attempts.current = 0;
      return;
    }
    if (account.fetching) return;
    const delay = Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** attempts.current);
    const timer = setTimeout(() => {
      attempts.current += 1;
      void reload();
    }, delay);
    return () => clearTimeout(timer);
  }, [unverified, account.fetching, reload]);

  const server = decision.state === 'known' ? decision.info.server : undefined;
  useEffect(() => {
    if (server && (server.termsVersion !== TERMS_VERSION || server.privacyVersion !== PRIVACY_VERSION)) {
      log.warnOnce('legal', `${server.termsVersion}/${server.privacyVersion}`, `server documents ${server.termsVersion}/${server.privacyVersion} differ from this build's ${TERMS_VERSION}/${PRIVACY_VERSION}`);
    }
  }, [server]);

  const accept = useCallback((consent: LegalConsentRecord) => getServices().auth.acceptLegal(consent), []);
  const privacySeen = useCallback((version: string) => getServices().auth.markPrivacySeen(version).catch(() => undefined), []);
  const signOut = useCallback(() => getServices().auth.signOut(), []);
  const retry = useCallback(() => {
    attempts.current = 0;
    return reload();
  }, [reload]);

  if (decision.state === 'unverified') return <LegalCheckFailed checking={account.fetching} onRetry={retry} onSignOut={signOut} />;
  if (decision.state !== 'known') return null;
  return <LegalGateView session={decision.info} onAccept={accept} onPrivacySeen={privacySeen} onSignOut={signOut} />;
}
