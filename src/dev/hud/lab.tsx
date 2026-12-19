import { useEffect, useState } from 'react';
import AppShell from '../../app/AppShell';
import { navigate, useRoute } from '../../app/router';
import { setServices } from '../../data';
import { createSupabaseServices } from '../../data/supabase/services';
import { FakeSupabase } from '../../data/supabase/fakeSupabase';
import type { Session } from '../../data/types';
import { PRIVACY_VERSION, TERMS_VERSION } from '../../legal/versions';
import { MockGameSession } from '../../net/mock/MockGameSession';
import { createGameSession, type GameSession, type GameStart } from '../../net/session';
import { FakeSocket } from '../../net/testing/fakes';
import { provideGameSessionModule, type GameSessionModule } from '../../screens/match/gameSource';
import { BOARD_SCENARIOS } from '../playground/scenarios';
import { GalleryConnection } from './galleryConnection';
import { answerIntents, findState, GALLERY_STATES, Story } from './galleryStates';
import styles from './HudGallery.module.css';

/**
 * Match lab (`/match?v2=1&dev=hud&mock=1&lab=<id>`): the real app shell and the real `match.game` route
 * (MatchScreen: claim, scene, HUD, audio) over fake data services and a game session without a
 * server.
 *
 *  - `lab=<gallery state id>`: a `MockGameSession` whose game is a gallery story (opening,
 *    disconnect countdown, reconnect, endings, late rewards…); surrender/chat/emotes answered.
 *  - `lab=golden-<name>[&viewer=1][&pace=ms]`: a golden wire log of the real server played
 *    through the real session and socket connection (FakeSocket), paced; `reload` marks remount
 *    the shell like a page reload, `drop` marks lose the socket for a moment.
 *
 * `&panel=0` hides the lab panel (screenshots).
 */

type Recorded =
  | { event: string; data: unknown }
  | { mark: 'reload' | 'lost' | 'gone' }
  | { mark: 'drop' | 'resync'; lastSeq: number | null }
  | { mark: 'intent'; name: string; payload: unknown };

interface GoldenLog {
  meta: { name: string; kind: 'ai' | 'pvp'; difficulty: string | null };
  viewers: Array<{ viewer: number; messages: Recorded[] }>;
}

const goldenLogs = import.meta.glob<{ default: GoldenLog }>('../../net/protocol/__fixtures__/golden-*.json');
const GOLDEN_NAMES = Object.keys(goldenLogs).map((path) => /golden-(.+)\.json$/.exec(path)?.[1] ?? path);

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The app holder's contract over one session: every announced start waits to be claimed. */
function holderFor(session: GameSession, onStart?: (start: GameStart) => void): GameSessionModule {
  let pending: GameStart | null = null;
  session.onGameStart((connection, snapshot, info) => {
    pending = { connection, snapshot, info };
    onStart?.(pending);
  });
  return {
    getGameSession: () => session,
    takeStartedGame: () => {
      const start = pending;
      pending = null;
      return start;
    },
  };
}

interface LabControl {
  /** Remount the shell (page reload). */
  generation: number;
  ready: boolean;
  step: string;
}

type Publish = (patch: Partial<LabControl>) => void;

async function runStory(stateId: string, publish: Publish): Promise<() => void> {
  const state = findState(stateId);
  const base = BOARD_SCENARIOS.find((s) => s.id === 'board-reference')?.initial ?? BOARD_SCENARIOS[0].initial;
  const session = new MockGameSession({
    userId: 'lab-user',
    matchDelayMs: 0,
    aiDelayMs: 0,
    players: [
      { userId: 'lab-user', username: base.players.self.username, rank: 1225, status: 'inGame', isSelf: true },
      { userId: 'lab-opponent', username: base.players.opponent.username, rank: 1310, status: 'inGame', isSelf: false },
    ],
    createGame: () => {
      const conn = new GalleryConnection();
      const story = new Story(conn, base);
      answerIntents(story);
      conn.onFirstSubscribe = () => state.run(story);
      return { connection: conn, snapshot: base };
    },
  });
  provideGameSessionModule(holderFor(session));
  const result = await (state.ai ? session.startAIGame('hard') : session.findGame());
  publish({ ready: result.ok, step: result.ok ? state.title : `start failed: ${result.error.message}` });
  return () => session.close();
}

async function runGolden(name: string, viewerIndex: number, paceMs: number, publish: Publish): Promise<() => void> {
  const load = Object.entries(goldenLogs).find(([path]) => path.endsWith(`golden-${name}.json`))?.[1];
  if (!load) {
    publish({ step: `no golden log ${name}` });
    return () => undefined;
  }
  const log = (await load()).default;
  const viewer = log.viewers.find((v) => v.viewer === viewerIndex) ?? log.viewers[0];
  const userId = log.meta.kind === 'ai' ? 'human' : viewer.viewer === 0 ? 'alice' : 'bob';
  let stopped = false;
  const io: { socket: FakeSocket | null } = { socket: null };
  let session: GameSession | null = null;
  // The game's connection, for the log's 'resync' marks (the client asked for a full state there).
  const live: { game: GameStart | null } = { game: null };

  const open = () => {
    session?.close();
    session = createGameSession(
      {
        getSession: () => Promise.resolve({ userId, accessToken: `token-${userId}`, username: userId } as Session),
        onSessionChange: () => () => undefined,
      },
      {
        serverUrl: 'http://golden',
        environment: null,
        getUsername: () => Promise.resolve(userId),
        socketFactory: (_url, options) => {
          io.socket = new FakeSocket(options);
          return io.socket;
        },
      },
    );
    provideGameSessionModule(
      holderFor(session, (start) => {
        live.game = start;
      }),
    );
    return session;
  };

  let current = open();
  await sleep(50);
  const request = log.meta.kind === 'ai' ? current.startAIGame((log.meta.difficulty ?? 'medium') as 'easy') : current.findGame();
  let started = false;
  void request.then((result) => {
    started = result.ok;
    publish({ ready: result.ok });
  });

  void (async () => {
    let skipNextState = false;
    let generation = 0;
    for (let i = 0; i < viewer.messages.length && !stopped; i++) {
      const entry = viewer.messages[i];
      publish({ step: `${name} · ${i + 1}/${viewer.messages.length}${'mark' in entry ? ` · ${entry.mark}` : ` · ${entry.event}`}` });
      if ('mark' in entry) {
        if (entry.mark === 'drop') {
          io.socket?.drop();
          await sleep(2500);
          io.socket?.acceptConnect();
        } else if (entry.mark === 'reload') {
          await sleep(paceMs);
          current = open();
          generation += 1;
          publish({ generation });
          await sleep(300);
        } else if (entry.mark === 'gone') {
          io.socket?.drop();
          break;
        } else if (entry.mark === 'lost') {
          skipNextState = true;
        } else if (entry.mark === 'resync') {
          // The next state is the answer to a resync the client asked for (e.g. a prepared scenario).
          live.game?.connection.requestResync(entry.lastSeq ?? 0);
        }
        continue;
      }
      if (entry.event === 'gameState' && skipNextState) {
        skipNextState = false;
        continue;
      }
      // Until the game is on screen, replay at once; then one state per `paceMs`.
      if (started && entry.event === 'gameState') await sleep(paceMs);
      else if (started) await sleep(120);
      io.socket?.serverEmit(entry.event, entry.data);
    }
    if (!stopped) publish({ step: `${name} · end of log` });
  })();

  return () => {
    stopped = true;
    current.close();
  };
}

export default function MatchLab({ lab }: { lab: string }) {
  const [control, setControl] = useState<LabControl>({ generation: 0, ready: false, step: 'starting…' });
  const params = new URLSearchParams(window.location.search);
  const showPanel = params.get('panel') !== '0';
  const { route } = useRoute();

  useEffect(() => {
    // The shell's own session holder must not reach for a real server: mock=1 gives it the
    // mock session (idle here; the match screen uses the lab's holder).
    const url = new URL(window.location.href);
    if (url.searchParams.get('mock') !== '1') {
      url.searchParams.set('mock', '1');
      window.history.replaceState(window.history.state, '', url);
    }
    // Signed in (fake user who accepted the current terms), no live database.
    const user = { id: 'lab-user', email: 'lab@example.invalid', user_metadata: { username: 'Ignis', legal: { terms_version: TERMS_VERSION, privacy_version: PRIVACY_VERSION }, privacy_version_seen: PRIVACY_VERSION } };
    setServices(createSupabaseServices(new FakeSupabase({}, { user }).client), { cached: true });
    const publish: Publish = (patch) => setControl((c) => ({ ...c, ...patch }));
    const search = new URLSearchParams(window.location.search);
    const pace = Number(search.get('pace') ?? 1400);
    const run = lab.startsWith('golden-') ? runGolden(lab.slice('golden-'.length), Number(search.get('viewer') ?? 0), pace, publish) : runStory(lab, publish);
    let stop: (() => void) | null = null;
    void run.then((s) => {
      stop = s;
    });
    return () => {
      stop?.();
      provideGameSessionModule(null);
    };
  }, [lab]);

  useEffect(() => {
    if (control.ready && route?.id !== 'match.game') navigate('match.game', undefined, { replace: true });
    // Only when the game becomes ready (later navigation, e.g. back to the menu, is the screen's).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [control.ready, control.generation]);

  return (
    <>
      {control.ready && <AppShell key={control.generation} />}
      {showPanel && (
        <nav className={styles.picker} aria-label="Match lab">
          <strong>{control.step}</strong>
          {GALLERY_STATES.map((s) => (
            <a key={s.id} href={`/match?v2=1&dev=hud&mock=1&lab=${s.id}`} aria-current={s.id === lab ? 'page' : undefined}>
              {s.title}
            </a>
          ))}
          {GOLDEN_NAMES.map((n) => (
            <a key={n} href={`/match?v2=1&dev=hud&mock=1&lab=golden-${n}`} aria-current={`golden-${n}` === lab ? 'page' : undefined}>
              Golden: {n}
            </a>
          ))}
        </nav>
      )}
    </>
  );
}
