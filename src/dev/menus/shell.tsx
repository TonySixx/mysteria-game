/**
 * The real AppShell (router, access rules, legal footer and gate, session problems) on WP-MENUS-A's
 * in-memory fakes, after the independent review's harness. Every look check of the menus runs
 * here, never in the bare gallery.
 *
 * URL: /<path>?v2=1&dev=menus&shell=1&mock=1 plus any of
 *   start=guest | recovery (a password-reset link: signed in + `passwordRecovery` event)
 *   fail=auth.signIn:invalidCredentials,…  hang=auth.signIn,…  delay=<ms>  nodeck=1  legal=none
 *   players=<n>  longnames=1  ingame=1  failWith=<SessionErrorCode>  welcome=1
 * `window.__fake` exposes the fake services (calls, args, emit, world).
 */
import { lazy, Suspense } from 'react';
import { getGameSession } from '../../app/gameSession';
import { setServices, type DataErrorCode } from '../../data';
import { createFakeServices, fakeDeck, fakeSession, FAKE_USER_ID } from '../../screens/menu/fakeServices';
import { forgetTutorialDone, markTutorialDone } from '../../screens/tutorial/progress';

const q = new URLSearchParams(window.location.search);
const legal = q.get('legal') === 'none' ? {} : { acceptedTermsVersion: '1.0', privacyVersionSeen: '1.0' };
const failures: Record<string, DataErrorCode> = {};
for (const pair of (q.get('fail') ?? '').split(',').filter(Boolean)) {
  const [method, code] = pair.split(':');
  failures[method] = code as DataErrorCode;
}
const start = q.get('start');

const fake = createFakeServices({
  session: start === 'guest' ? null : fakeSession(legal),
  failures,
  hang: (q.get('hang') ?? '').split(',').filter(Boolean),
  delayMs: Number(q.get('delay') ?? 0),
  decks: q.get('nodeck') === '1' ? [fakeDeck({ isActive: false })] : [fakeDeck()],
});
// Sessions from sign-in carry the accepted legal versions, like the real data layer's.
const signIn = fake.services.auth.signIn;
fake.services.auth.signIn = (email, password) => signIn(email, password).then((session) => ({ ...session, ...legal }));
setServices(fake.services, { cached: true });
if (q.get('welcome') === '1') forgetTutorialDone(FAKE_USER_ID);
else markTutorialDone(FAKE_USER_ID);
if (start === 'recovery') setTimeout(() => fake.emit(fake.world.session, 'passwordRecovery'), 300);
(window as unknown as { __fake: unknown }).__fake = fake;

// Once the holder created the mock session (`mock=1`): presence and refusals.
const players = Number(q.get('players') ?? -1);
const failWith = q.get('failWith');
const tweak = setInterval(() => {
  const session = getGameSession() as unknown as { setPlayers?: (p: unknown[]) => void; failWith?: string | null; setStatus?: (p: unknown) => void } | null;
  if (!session?.setPlayers) return;
  clearInterval(tweak);
  if (players >= 0) {
    session.setPlayers(
      Array.from({ length: players }, (_, i) => ({
        userId: i === 0 ? FAKE_USER_ID : `u${i}`,
        username: i === 0 ? 'Lumen' : q.get('longnames') === '1' ? `W${'w'.repeat(18)}${i % 10}` : `Player${i}`,
        rank: 1000 + ((i * 37) % 900),
        status: (['online', 'searching', 'inGame'] as const)[i % 3],
        isSelf: i === 0,
      })),
    );
  }
  if (failWith) session.failWith = failWith;
  if (q.get('ingame') === '1') session.setStatus?.({ activity: { kind: 'inGame', gameId: 'g-resume', isAIGame: false, attached: false, over: false } });
}, 50);

const AppShell = lazy(() => import('../../app/AppShell'));

export default function ShellHarness() {
  return (
    <Suspense fallback={null}>
      <AppShell />
    </Suspense>
  );
}
