/**
 * Typed hooks over `useResource` for screens. Data is shared and cached app-wide; mutations
 * through `getServices()` refresh the affected hooks automatically.
 */
import { useSyncExternalStore } from 'react';
import { getServices, getSessionStore } from '../index';
import { resources } from '../resources';
import type { SessionState } from '../session';
import type { LeaderboardQuery } from '../types';
import { useResource, type ResourceState } from './useResource';

const r = () => resources(getServices());

/** The current session; `ready` is false until the stored session was restored. Not validated: UI only. */
export function useSession(): SessionState {
  const store = getSessionStore();
  return useSyncExternalStore(
    (listener) => store.subscribe(listener),
    () => store.get(),
    () => store.get(),
  );
}

/** Profile + gold + legal status (`ensure_my_profile`). Pass `false` to wait (e.g. signed out). */
export const useMyAccount = (enabled = true) => useResource(enabled ? r().account() : null);
export const useMyProfile = (enabled = true) => useResource(enabled ? r().profile() : null);
export const useMyGold = (enabled = true) => useResource(enabled ? r().gold() : null);
export const useMyCards = (enabled = true) => useResource(enabled ? r().cards() : null);
export const useMyDecks = (enabled = true) => useResource(enabled ? r().decks() : null);
export const useChallengeBoard = (enabled = true) => useResource(enabled ? r().challengeBoard() : null);
export const useMyCardBacks = (enabled = true) => useResource(enabled ? r().cardBacks() : null);
export const useCatalogCards = () => useResource(r().catalogCards());
export const useHeroes = () => useResource(r().heroes());
export const usePacks = () => useResource(r().packs());
export const useChallengeCatalog = () => useResource(r().challenges());
export const useLeaderboard = (query: LeaderboardQuery) => useResource(r().leaderboard(query));
export const useMatchHistory = (page: number, pageSize: number, enabled = true) => useResource(enabled ? r().matchHistory(page, pageSize) : null);
/** What the backend offers (disable buttons up front). Signed in only. */
export const useFeatures = (enabled = true) => useResource(enabled ? r().features() : null);

export type { ResourceState };
export { useResource };
