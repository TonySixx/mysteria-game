import { audio, type AudioService } from './index';
import type { SoundId } from './soundIds';
import type { PlayOptions } from './types';

/** Card rarity (same values as the domain's `Rarity`; audio does not depend on the domain). */
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

export interface PackOpeningAudio {
  /** The pack is picked up / dragged to the opening spot. */
  pickup(): void;
  /**
   * The pack charges up before it bursts. `burstIn` = seconds until the burst; the charge is
   * timed so its peak lands on it (it is 1.6 s long; a shorter wait starts it part-way).
   */
  charge(burstIn?: number): void;
  /** The pack tears open and bursts (stops a running charge). */
  open(): void;
  /** One card flips face up. `pan` −1…1 = its screen position (left…right). */
  flip(opts?: { pan?: number }): void;
  /**
   * Rarity sting for a revealed card. `inSeconds` delays it so its accent lands on the
   * flip animation's reveal frame.
   */
  reveal(rarity: Rarity, opts?: { pan?: number; inSeconds?: number }): void;
  /** Stops everything this helper started or scheduled (leaving the screen). */
  stop(): void;
}

const REVEAL: Readonly<Record<Rarity, SoundId>> = {
  common: 'pack.reveal.common',
  uncommon: 'pack.reveal.uncommon',
  rare: 'pack.reveal.rare',
  epic: 'pack.reveal.epic',
  legendary: 'pack.reveal.legendary',
};

export interface PackOpeningAudioOptions {
  service?: AudioService;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}

/**
 * Sounds for the store's pack opening (WP-UI drives the animation, this times the sounds).
 * Creating it loads the `store` pack; call it when the store opens so the sounds are decoded
 * before the first pack is opened.
 */
export function packOpeningAudio(opts: PackOpeningAudioOptions = {}): PackOpeningAudio {
  const service = opts.service ?? audio();
  const setTimer = opts.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimer ?? ((id: unknown) => clearTimeout(id as ReturnType<typeof setTimeout>));
  void service.loadPack('store');
  const timers = new Set<unknown>();
  const handles = new Set<number>();
  let chargeHandle: number | null = null;

  const play = (id: SoundId, options?: PlayOptions): number | null => {
    const handle = service.play(id, options);
    if (handle !== null) handles.add(handle);
    return handle;
  };

  /** Plays `id` so that its sync point lands `inSeconds` from now. */
  const at = (id: SoundId, inSeconds: number, options: PlayOptions = {}, onStart?: (handle: number | null) => void) => {
    const manager = service.manager;
    const variant = manager?.pickVariant(id) ?? null;
    const sync = manager?.syncOf(id, variant) ?? 0;
    const delay = Math.max(0, inSeconds) - sync;
    const withVariant: PlayOptions = { ...options, variant: variant ?? undefined };
    if (delay <= 0.005) {
      const skip = -Math.min(delay, 0);
      const handle = play(id, skip > 0.02 ? { ...withVariant, offset: skip, fadeInMs: 12 } : withVariant);
      onStart?.(handle);
      return;
    }
    const timer = setTimer(() => {
      timers.delete(timer);
      const handle = play(id, withVariant);
      onStart?.(handle);
    }, delay * 1000);
    timers.add(timer);
  };

  return {
    pickup: () => void play('pack.pickup'),
    charge: (burstIn = 1.6) => {
      if (chargeHandle !== null) service.stop(chargeHandle, 80);
      at('pack.charge', burstIn, {}, (handle) => {
        chargeHandle = handle;
      });
    },
    open: () => {
      if (chargeHandle !== null) service.stop(chargeHandle, 60);
      chargeHandle = null;
      play('pack.tear');
      play('pack.burst');
    },
    flip: (o = {}) => void play('pack.flip', { pan: o.pan }),
    reveal: (rarity, o = {}) => at(REVEAL[rarity] ?? REVEAL.common, o.inSeconds ?? 0, { pan: o.pan }),
    stop: () => {
      for (const timer of timers) clearTimer(timer);
      timers.clear();
      for (const handle of handles) service.stop(handle, 120);
      handles.clear();
      chargeHandle = null;
    },
  };
}
