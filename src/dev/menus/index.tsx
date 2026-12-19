import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { BackdropHost } from '../../app/BackdropHost';
import type { RouteComponentProps } from '../../app/routeTypes';
import { setServices } from '../../data';
import LoginScreen from '../../screens/auth/LoginScreen';
import RegisterScreen from '../../screens/auth/RegisterScreen';
import ResetPasswordScreen from '../../screens/auth/ResetPasswordScreen';
import { createFakeServices, fakeDeck, FAKE_USER_ID, fakeProfile, type FakeWorld } from '../../screens/menu/fakeServices';
import HomeScreen from '../../screens/menu/HomeScreen';
import { useWelcomeNote } from '../../screens/menu/welcome';
import { createHero, createPlayer, createSnapshot } from '../../domain/snapshot';
import { MockGameConnection } from '../../net/MockGameConnection';
import { MockGameSession } from '../../net/mock/MockGameSession';
import type { SessionError } from '../../net/session';
import { createFakePlaySession, fakeGameStart, type FakePlaySession } from '../../screens/play/fakePlaySession';
import PlayAIScreen from '../../screens/play/PlayAIScreen';
import PlayOnlineScreen from '../../screens/play/PlayOnlineScreen';
import { VersusOverlay } from '../../screens/play/VersusOverlay';
import TutorialScreen from '../../screens/tutorial/TutorialScreen';
import { setGameSessionOverride } from '../../screens/play/gameSession';
import type { SessionStatus } from '../../screens/play/sessionTypes';
import { markTutorialDone, tutorialStorageKey } from '../../screens/tutorial/progress';
import { Select } from '../../ui/components/Select';
import { ToastHost } from '../../ui/components/Toast';
import styles from './MenusGallery.module.css';

/**
 * WP-MENUS-A state gallery (`?v2=1&dev=menus&state=<id>`, `&chrome=0` hides the picker for
 * screenshots): every menu screen against in-memory services and a scripted game session.
 */
interface StateDef {
  id: string;
  screen: ComponentType<RouteComponentProps>;
  query?: string;
  world?: Partial<FakeWorld>;
  extraAuth?: Record<string, unknown>;
  /** Game session status (no game session when omitted); WP-NET's MockGameSession plays it. */
  session?: Partial<SessionStatus>;
  /** Every request is refused like this (scripted session with a server-like sentence). */
  failure?: SessionError;
  players?: number;
  welcome?: boolean;
  note?: boolean;
}

const GUEST: Partial<FakeWorld> = { session: null };
const LONG = { profile: fakeProfile({ username: 'Wwwwwwwwwwwwwwwwwwww', rank: 12_345, heroId: 1 }), gold: 9_876_543, legal: null, created: false, usernameAdjusted: false };
const claimable = (id: number) => ({
  challenge: { id, name: `Challenge ${id}`, description: '', rewardGold: 50, conditionType: 'wins', conditionValue: 1, resetPeriod: 'daily' as const },
  progress: 1,
  completed: true,
  rewardClaimed: false,
  lastReset: null,
  resetsAt: null,
});

function VersusDemo() {
  const start = useMemo(() => fakeGameStart({ self: 'Lumen', opponent: 'Wwwwwwwwwwwwwwwwwwww', selfHero: 'seer', opponentHero: 'warrior' }), []);
  const [round, setRound] = useState(0);
  return <VersusOverlay key={round} start={start} onDone={() => setTimeout(() => setRound((r) => r + 1), 1500)} />;
}

const CONNECTED: Partial<SessionStatus> = { connection: 'connected' };
const IN_GAME: Partial<SessionStatus> = { connection: 'connected', activity: { kind: 'inGame', gameId: 'g1', isAIGame: false, attached: false, over: false } };

/** A mock session whose games show real names and heroes in the VS moment. */
function mockSession(def: StateDef): MockGameSession {
  const session = new MockGameSession({
    userId: FAKE_USER_ID,
    players: players(def.players ?? 0),
    matchDelayMs: 4000,
    aiDelayMs: 1500,
    createGame: (info) => {
      const snapshot = createSnapshot({
        gameId: info.gameId,
        isAIGame: info.isAIGame ?? false,
        aiDifficulty: info.difficulty,
        players: {
          self: createPlayer('self', { username: 'Lumen', hero: createHero({ image: 'seer' }) }),
          opponent: createPlayer('opponent', { username: info.isAIGame ? 'Ignis (AI)' : 'Morrow', hero: createHero({ image: info.isAIGame ? 'mage' : 'warrior' }) }),
        },
      });
      const connection = new MockGameConnection({ id: info.gameId, title: 'menus gallery', description: '', initial: snapshot, batches: [] });
      return { connection, snapshot };
    },
  });
  if (def.session) session.setStatus(def.session);
  return session;
}
const SEARCH_SINCE = Date.now() - 42_000;

const STATES: readonly StateDef[] = [
  { id: 'home', screen: HomeScreen, session: { connection: 'connected' }, players: 12 },
  { id: 'home-welcome', screen: HomeScreen, welcome: true, note: true, session: { connection: 'connected' }, players: 3 },
  { id: 'home-loading', screen: HomeScreen, world: { hang: ['profile.getMyAccount', 'catalog.getHeroes'] } },
  { id: 'home-error', screen: HomeScreen, world: { failures: { 'profile.getMyAccount': 'network' } } },
  { id: 'home-long', screen: HomeScreen, world: { account: LONG, board: { active: [claimable(1), claimable(2), claimable(3)], available: [] } }, session: { connection: 'connected' }, players: 187 },
  { id: 'home-asleep', screen: HomeScreen, session: { connection: 'reconnecting', problem: 'serverUnavailable' } },
  { id: 'home-outdated', screen: HomeScreen, session: { connection: 'closed', problem: 'versionRejected' } },
  { id: 'home-ingame', screen: HomeScreen, session: IN_GAME },
  { id: 'tutorial', screen: TutorialScreen },
  { id: 'ai', screen: PlayAIScreen, session: CONNECTED },
  { id: 'ai-nodeck', screen: PlayAIScreen, session: CONNECTED, world: { decks: [fakeDeck({ isActive: false })] } },
  { id: 'ai-incomplete', screen: PlayAIScreen, session: CONNECTED, world: { decks: [fakeDeck({ name: 'Frost Tempo', cards: [{ cardId: 1, quantity: 17 }] })] } },
  { id: 'ai-connecting', screen: PlayAIScreen, session: { connection: 'connecting' } },
  { id: 'ai-loading', screen: PlayAIScreen, session: CONNECTED, world: { hang: ['decks.getMyDecks'] } },
  { id: 'ai-terms', screen: PlayAIScreen, session: CONNECTED, failure: { code: 'legalAcceptanceRequired', message: 'Please accept the current Terms of Service to play.' } },
  { id: 'ai-timeout', screen: PlayAIScreen, session: CONNECTED, failure: { code: 'timeout', message: 'The request took too long.' } },
  { id: 'ai-searching', screen: PlayAIScreen, session: { connection: 'connected', activity: { kind: 'searching', since: SEARCH_SINCE } } },
  { id: 'online', screen: PlayOnlineScreen, session: CONNECTED, players: 12 },
  { id: 'online-many', screen: PlayOnlineScreen, session: CONNECTED, players: 180 },
  { id: 'online-alone', screen: PlayOnlineScreen, session: CONNECTED, players: 1 },
  { id: 'online-searching', screen: PlayOnlineScreen, session: { connection: 'connected', activity: { kind: 'searching', since: SEARCH_SINCE } }, players: 12 },
  { id: 'online-asleep', screen: PlayOnlineScreen, session: { connection: 'reconnecting', problem: 'serverUnavailable' } },
  { id: 'online-replaced', screen: PlayOnlineScreen, session: { connection: 'closed', problem: 'sessionReplaced' } },
  { id: 'online-outdated', screen: PlayOnlineScreen, session: { connection: 'closed', problem: 'versionRejected' } },
  { id: 'online-offline', screen: PlayOnlineScreen, session: { connection: 'reconnecting', problem: 'offline' } },
  { id: 'online-rate', screen: PlayOnlineScreen, session: CONNECTED, players: 12, failure: { code: 'rateLimited', message: 'Too many requests. Please wait a moment and try again.' } },
  { id: 'online-ingame', screen: PlayOnlineScreen, session: CONNECTED, players: 12, failure: { code: 'alreadyInGame', message: 'You are already in a game.' } },
  { id: 'versus', screen: VersusDemo },
  { id: 'login', screen: LoginScreen, world: GUEST },
  { id: 'login-slow', screen: LoginScreen, world: { ...GUEST, hang: ['auth.signIn'] } },
  { id: 'login-wrong', screen: LoginScreen, world: { ...GUEST, failures: { 'auth.signIn': 'invalidCredentials' } } },
  { id: 'register', screen: RegisterScreen, world: GUEST },
  { id: 'register-confirm', screen: RegisterScreen, world: { ...GUEST, confirmEmail: true } },
  { id: 'register-taken', screen: RegisterScreen, world: { ...GUEST, failures: { 'auth.signUp': 'emailTaken' } } },
  { id: 'reset', screen: ResetPasswordScreen, world: GUEST, extraAuth: { requestPasswordReset: () => new Promise((r) => setTimeout(r, 600)) } },
  { id: 'reset-fallback', screen: ResetPasswordScreen, world: GUEST },
  { id: 'reset-new', screen: ResetPasswordScreen, query: 'step=new', extraAuth: { updatePassword: () => new Promise((r) => setTimeout(r, 600)) } },
];

function readParam(name: string): string | null {
  return new URLSearchParams(window.location.search).get(name);
}

function players(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    userId: i === 0 ? FAKE_USER_ID : `u${i}`,
    username: i === 0 ? 'Lumen' : `Player${i}`,
    rank: 1000 + ((i * 37) % 400),
    status: (['online', 'searching', 'inGame'] as const)[i % 3],
    isSelf: i === 0,
  }));
}

function Stage({ def }: { def: StateDef }) {
  const [ready, setReady] = useState(false);
  const query = useMemo(() => new URLSearchParams(def.query ?? ''), [def.query]);

  useEffect(() => {
    const fake = createFakeServices(def.world ?? {}, def.extraAuth ?? {});
    setServices(fake.services, { cached: true });
    if (def.welcome) localStorage.removeItem(tutorialStorageKey(FAKE_USER_ID));
    else markTutorialDone(FAKE_USER_ID);
    useWelcomeNote.getState().setNote(def.note ? { userId: FAKE_USER_ID, username: 'Lumen', usernameAdjusted: true, requested: 'Lumen!' } : null);
    let session: MockGameSession | FakePlaySession | null = null;
    if (def.failure) {
      const fake = createFakePlaySession(def.session);
      fake.setPlayers(players(def.players ?? 0));
      fake.autoResult = { ok: false, error: def.failure };
      session = fake;
    } else if (def.session) session = mockSession(def);
    setGameSessionOverride(session);
    const id = setTimeout(() => setReady(true), 0);
    return () => {
      clearTimeout(id);
      setReady(false);
      setGameSessionOverride(null);
      if (session instanceof MockGameSession) session.close();
      setServices(null);
    };
  }, [def]);

  if (!ready) return null;
  const Screen = def.screen;
  return <Screen params={{}} query={query} />;
}

export default function MenusGallery() {
  const [stateId, setStateId] = useState(() => readParam('state') ?? 'home');
  const def = STATES.find((s) => s.id === stateId) ?? STATES[0];
  const chrome = readParam('chrome') !== '0';
  const backdrop = 'menu';

  const pick = (next: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set('state', next);
    window.history.replaceState(null, '', url);
    setStateId(next);
  };

  return (
    <div className={styles.root}>
      <BackdropHost kind={backdrop} />
      <div className={styles.screen}>
        <Stage key={def.id} def={def} />
      </div>
      {chrome && (
        <div className={styles.picker}>
          <Select label="State" hideLabel value={def.id} options={STATES.map((s) => ({ value: s.id, label: s.id }))} onChange={pick} />
        </div>
      )}
      <ToastHost />
    </div>
  );
}
