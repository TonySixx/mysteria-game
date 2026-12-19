import { useThree } from '@react-three/fiber';
import { useStore } from 'zustand';
import { PORTRAIT_BELOW } from '../camera/framing';
import type { LayoutProfile } from '../layout/boardLayout';
import { useMatch } from '../../match/react/matchContext';
import { boardUiFor, type BoardUi, type BoardUiState } from './boardUi';
import { proxyRegistryFor, type ProxyRegistry } from './input/proxies';

export function useBoardUi(): BoardUi {
  return boardUiFor(useMatch());
}

export function useProxies(): ProxyRegistry {
  return proxyRegistryFor(useMatch());
}

export function useBoardUiState<T>(selector: (state: BoardUiState) => T): T {
  return useStore(useBoardUi().store, selector);
}

/** Layout profile of the canvas (portrait phones move End Turn and the decks; framing.ts). */
export function useLayoutProfile(): LayoutProfile {
  return useThree((s) => (s.size.width / Math.max(1, s.size.height) < PORTRAIT_BELOW ? 'portrait' : 'landscape'));
}
