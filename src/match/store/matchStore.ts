import { createStore, type StoreApi } from 'zustand/vanilla';
import type { EmoteId, RejectionCode } from '../../domain/intents';
import type { GameSnapshot } from '../../domain/snapshot';
import type { Side } from '../../domain/types';
import type { MatchRewards, RejectionReason } from '../../net/GameConnection';
import type { FinalBlow } from '../cues';
import type { DirectorStatus } from '../director/Director';
import { IDLE, type Feedback, type InspectTarget, type InteractionState } from '../interaction/machine';
import type { LogEntry } from '../log/combatLog';

export interface Notice {
  id: number;
  kind: 'info' | 'rejected' | 'connection';
  text: string;
  /** Server code (rejections, coded notifications): lets the HUD place it (NOT_ENOUGH_MANA by the mana bar…). */
  code?: RejectionCode;
  /**
   * The connection's reason for a refusal (`unconfirmed`, `offline`, `notEnoughMana`…), when it
   * gave one. `unconfirmed` comes as kind `connection`: a move in flight when the link dropped.
   */
  reason?: RejectionReason;
  at: number;
}

/** A chat line or emote the server refused (EMOTE_UNKNOWN, RATE_LIMITED…). */
export interface SocialFeedback {
  intent: 'chat' | 'emote';
  intentId: string;
  code: RejectionCode;
  message: string | null;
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
 * Per-match UI state. Written ONLY by MatchController; read by the scene and the HUD.
 *
 * - `presented`: what the board SHOWS now (advances with the animations). Render from it.
 * - `authoritative`: the latest server state (may be ahead while animations play). What the
 *   player may DO is decided from it — use the selectors in `src/match/selectors.ts` for glows,
 *   valid targets and the End Turn hint; they cannot go stale during beat tails.
 */
export interface MatchState {
  presented: GameSnapshot;
  authoritative: GameSnapshot;
  status: DirectorStatus;
  interaction: InteractionState;
  /** Last interaction feedback (`at` changes to retrigger the same animation). */
  feedback: (Feedback & { at: number }) | null;
  /** Large card / tooltip shown by the HUD (hover, long-press, right click). */
  inspect: InspectTarget | null;
  notices: Notice[];
  chat: ChatLine[];
  /** Combat log lines, oldest first (structured, see src/match/log/combatLog.ts). */
  log: LogEntry[];
  /** What dealt the lethal blow, once it has been shown (game-over screen, B15). */
  finalBlow: FinalBlow | null;
  emote: { side: Side; emote: EmoteId; at: number } | null;
  /** Last refused chat line / emote (HUD feedback). */
  socialFeedback: SocialFeedback | null;
  /** The opponent's chat and emotes are hidden (HUD toggle, `controller.setOpponentMuted`). */
  opponentMuted: boolean;
  /** Animation speed setting (1 = normal; `controller.setAnimationSpeed`). */
  animationSpeed: number;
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
    authoritative: initial,
    status,
    interaction: IDLE,
    feedback: null,
    inspect: null,
    notices: [],
    chat: [],
    log: [],
    finalBlow: null,
    emote: null,
    socialFeedback: null,
    opponentMuted: false,
    animationSpeed: 1,
    rewards: null,
    opponentConnection: null,
    connection: 'connected',
    desyncs: 0,
  }));
}
