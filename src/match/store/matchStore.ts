import { createStore, type StoreApi } from 'zustand/vanilla';
import type { GameSnapshot } from '../../domain/snapshot';
import type { Side } from '../../domain/types';
import type { EmoteId } from '../../domain/intents';
import type { MatchRewards } from '../../net/GameConnection';
import type { DirectorStatus } from '../director/Director';
import { IDLE, type Feedback, type InteractionState } from '../interaction/machine';

export interface Notice {
  id: number;
  kind: 'info' | 'rejected' | 'connection';
  text: string;
  at: number;
}

export interface ChatLine {
  id: number;
  sender: string;
  text: string;
  own: boolean;
  at: number;
}

/**
 * Per-match UI state. Written ONLY by MatchController; read by the scene (presented snapshot,
 * interaction) and the HUD (status, notices, chat). The PRESENTED snapshot is what the
 * player sees — never the authoritative one, which may be ahead while animations play.
 */
export interface MatchState {
  presented: GameSnapshot;
  status: DirectorStatus;
  interaction: InteractionState;
  /** Last interaction feedback (bump `at` to retrigger the same animation). */
  feedback: (Feedback & { at: number }) | null;
  notices: Notice[];
  chat: ChatLine[];
  emote: { side: Side; emote: EmoteId; at: number } | null;
  rewards: MatchRewards | null;
  opponentConnection: { status: 'disconnected' | 'reconnected' | 'abandoned'; secondsLeft?: number; at: number } | null;
  connection: 'connected' | 'reconnecting' | 'lost' | 'reconnectFailed';
  /** Times the director had to snap to the server state (dev overlay, QA). */
  desyncs: number;
}

export type MatchStore = StoreApi<MatchState>;

export const MAX_NOTICES = 4;
export const MAX_CHAT = 100;

export function createMatchStore(initial: GameSnapshot, status: DirectorStatus): MatchStore {
  return createStore<MatchState>(() => ({
    presented: initial,
    status,
    interaction: IDLE,
    feedback: null,
    notices: [],
    chat: [],
    emote: null,
    rewards: null,
    opponentConnection: null,
    connection: 'connected',
    desyncs: 0,
  }));
}
