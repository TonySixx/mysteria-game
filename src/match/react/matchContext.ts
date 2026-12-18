import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import type { MatchController } from '../MatchController';
import type { MatchState } from '../store/matchStore';

/** The running match for everything under the game screen (scene and HUD). */
export const MatchContext = createContext<MatchController | null>(null);

export function useMatch(): MatchController {
  const controller = useContext(MatchContext);
  if (!controller) throw new Error('useMatch() outside <MatchContext.Provider>');
  return controller;
}

export function useMatchState<T>(selector: (state: MatchState) => T): T {
  return useStore(useMatch().store, selector);
}
