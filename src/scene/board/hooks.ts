import { useStore } from 'zustand';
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
