/**
 * Where the match screen gets its game (orchestrator decision): the app-wide holder
 * `src/app/gameSession.ts` captures every game start (`takeStartedGame()`); when there is none
 * (reload, direct link) the session is asked to resume or rejoin the running game; with no
 * running game the screen goes back to the menu.
 *
 * Dev tools (the match lab) may hand in their own holder with `provideGameSessionModule`.
 */
import * as appGameSession from '../../app/gameSession';
import type { AIDifficulty, GameSession, GameStart } from '../../net/session';

export type { AIDifficulty };
export type StartedGame = GameStart;
/** What the match screen uses of the session (tests pass partial fakes). */
export type SessionLike = Pick<GameSession, 'resumeGame' | 'attemptReconnect'> & Partial<Pick<GameSession, 'startAIGame' | 'onlinePlayers$'>>;

export interface GameSessionModule {
  getGameSession(): SessionLike | null;
  takeStartedGame(): StartedGame | null;
}

const appHolder: GameSessionModule = {
  getGameSession: () => appGameSession.getGameSession(),
  takeStartedGame: () => appGameSession.takeStartedGame(),
};
let provided: GameSessionModule | null = null;

/** Dev tools (the match lab) hand in their own holder, e.g. over a mock session; null restores the app's. */
export function provideGameSessionModule(mod: GameSessionModule | null): void {
  provided = mod;
}

export function gameSessionModule(): GameSessionModule {
  return provided ?? appHolder;
}

export type ClaimResult = { kind: 'game'; start: StartedGame; how: 'started' | 'resumed' | 'rejoined' } | { kind: 'none' };

export interface ClaimOptions {
  /** Called once when the screen has to ask the server (show "Rejoining your game…"). */
  onRejoining?: () => void;
  /** Give the session this long to appear after sign-in (it is created asynchronously). */
  sessionWaitMs?: number;
  /** Give the server this long to return us to a running game. */
  rejoinTimeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T, sleep: (ms: number) => Promise<void>): Promise<T> {
  return Promise.race([promise.catch(() => fallback), sleep(ms).then(() => fallback)]);
}

/** Finds the game this screen should show (see the module comment for the order). */
export async function claimGame(mod: GameSessionModule | null, opts: ClaimOptions = {}): Promise<ClaimResult> {
  if (!mod) return { kind: 'none' };
  const sleep = opts.sleep ?? defaultSleep;
  const started = mod.takeStartedGame();
  if (started) return { kind: 'game', start: started, how: 'started' };

  let session = mod.getGameSession();
  const waitUntil = Date.now() + (opts.sessionWaitMs ?? 3000);
  while (!session && Date.now() < waitUntil) {
    await sleep(100);
    session = mod.getGameSession();
  }
  if (!session) return { kind: 'none' };

  const resumed = session.resumeGame();
  if (resumed) return { kind: 'game', start: resumed, how: 'resumed' };

  opts.onRejoining?.();
  const rejoined = await withTimeout(session.attemptReconnect(), opts.rejoinTimeoutMs ?? 15_000, null, sleep);
  // The session also announced this start to the holder: claim it there so it is not handed out twice.
  const announced = mod.takeStartedGame();
  if (announced && rejoined && announced.connection !== rejoined.connection) announced.connection.close();
  const game = rejoined ?? announced;
  return game ? { kind: 'game', start: game, how: 'rejoined' } : { kind: 'none' };
}
