import { useSyncExternalStore } from 'react';
import type { OnlinePlayer, PlaySession, SessionStatus, ValueStream } from './sessionTypes';

export type * from './sessionTypes';

/**
 * The one import through which the menus reach the game session.
 *
 * The app-wide holder (`src/app/gameSession.ts`, WP-UI: created on sign-in, closed on sign-out,
 * `takeStartedGame()` for the match screen) is discovered at build time, so this file needs no
 * edit when it lands; until then only the override exists (tests and the `?v2=1&dev=menus`
 * gallery set it). An override always wins. Screens never create sessions.
 */
interface HolderModule {
  getGameSession?: () => PlaySession | null;
  useGameSession?: () => PlaySession | null;
}

const holder: HolderModule | null = Object.values(import.meta.glob<HolderModule>('../../app/gameSession.ts', { eager: true }))[0] ?? null;

/** Whether the app provides a game session at all (false until WP-UI's holder is merged). */
export const HAS_SESSION_HOLDER = typeof holder?.useGameSession === 'function';

let override: PlaySession | null = null;
const listeners = new Set<() => void>();

/** Tests and the dev gallery: use this session instead of the app's (`null` restores it). */
export function setGameSessionOverride(session: PlaySession | null): void {
  override = session;
  for (const listener of [...listeners]) listener();
}

export function getGameSession(): PlaySession | null {
  return override ?? holder?.getGameSession?.() ?? null;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getOverride = () => override;
const useNoHolder = (): PlaySession | null => null;
const useHolderSession: () => PlaySession | null = holder?.useGameSession ?? useNoHolder;

/** The signed-in player's game session, or `null` while there is none. */
export function useGameSession(): PlaySession | null {
  const fromHolder = useHolderSession();
  const forced = useSyncExternalStore(subscribe, getOverride, getOverride);
  return forced ?? fromHolder;
}

const noop = () => () => undefined;

/** Current value of a session stream (re-renders on change); `fallback` without a session. */
export function useStream<T>(stream: ValueStream<T> | null | undefined, fallback: T): T {
  return useSyncExternalStore(stream ? stream.subscribe : noop, stream ? stream.get : () => fallback, stream ? stream.get : () => fallback);
}

export const IDLE_STATUS: SessionStatus = Object.freeze({ connection: 'idle', activity: Object.freeze({ kind: 'idle' }), problem: null, attempts: 0, userId: null }) as SessionStatus;
const NO_PLAYERS: readonly OnlinePlayer[] = Object.freeze([]);

export function useSessionStatus(session: PlaySession | null): SessionStatus {
  return useStream(session?.status$, IDLE_STATUS);
}

export function useOnlinePlayers(session: PlaySession | null): readonly OnlinePlayer[] {
  return useStream(session?.onlinePlayers$, NO_PLAYERS);
}
