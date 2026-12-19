import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from 'react';
import type { AnchorTracker, Tracked } from './projection/tracker';

/**
 * What the HUD needs from outside the match layer. The match screen builds it (it may import
 * net, data, audio and the scene; the HUD may not) — tests and the dev gallery pass fakes.
 */
export interface HudActions {
  /** Leave the match screen for the main menu (refreshes gold/stats/challenges). */
  leave(): void;
  /** Start the same kind of game again; absent when not possible. */
  playAgain?: () => void;
  /** Open the challenges screen (rewards panel link); absent when the route does not exist. */
  openChallenges?: () => void;
  /** Plays a sample for a volume slider (settings). */
  previewVolume?: (bus: 'master' | 'music' | 'sfx' | 'voice' | 'ui' | 'ambience') => void;
}

/**
 * Everything the game itself does (surrender, chat, emotes, mute, inspect) goes through the
 * MatchController; HudActions are only what leaves the match.
 */
export interface HudInfo {
  /** Opponent is the AI (null = unknown, e.g. returned to the game after a reload). */
  isAIGame: boolean | null;
  aiDifficulty?: string | null;
  /** Ranks when known (lobby list). */
  selfRank?: number | null;
  opponentRank?: number | null;
  /** Seconds the intro voice line of a hero image lasts (bubble timing); undefined = 3 s. */
  voiceSeconds?: (heroImage: string) => number | undefined;
  /** Portrait / card art URLs for DOM images (lib/cardAssets), undefined when unknown. */
  artUrl?: (image: string) => string | undefined;
  /** Graphics tier the device was detected as (settings). */
  detectedTier?: 'low' | 'medium' | 'high' | null;
  /** Legal links for the settings' Legal section (shell slot). */
  legal?: ReactNode;
}

export interface HudServices {
  actions: HudActions;
  info: HudInfo;
  tracker: AnchorTracker;
}

export const HudContext = createContext<HudServices | null>(null);

export function useHud(): HudServices {
  const hud = useContext(HudContext);
  if (!hud) throw new Error('useHud() outside <HudContext.Provider>');
  return hud;
}

/**
 * Ref callback that keeps an element on a board anchor (see AnchorTracker). The spec may change
 * between renders; the element is re-targeted without remounting.
 */
export function useAnchored<T extends HTMLElement>(spec: Tracked | null): (el: T | null) => void {
  const { tracker } = useHud();
  const el = useRef<T | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const specRef = useRef(spec);
  const key = spec ? `${spec.key}|${spec.lift ?? 0}|${spec.dx ?? 0}|${spec.dy ?? 0}|${spec.clamp ?? ''}` : '';

  useEffect(() => {
    specRef.current = spec;
    const node = el.current;
    if (!node) return;
    if (!spec) {
      stop.current?.();
      stop.current = null;
      return;
    }
    if (stop.current) tracker.retarget(node, spec);
    else stop.current = tracker.track(node, spec);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for `spec`
  }, [tracker, key]);

  useEffect(
    () => () => {
      stop.current?.();
      stop.current = null;
    },
    [],
  );

  return useCallback(
    (node: T | null) => {
      if (node === el.current) return;
      stop.current?.();
      stop.current = null;
      el.current = node;
      if (node && specRef.current) stop.current = tracker.track(node, specRef.current);
    },
    [tracker],
  );
}
