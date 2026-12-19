import type { PackName } from './soundIds';

/** Mixer buses. Each has a persisted volume in settings; `master` scales all of them. */
export type Bus = 'music' | 'sfx' | 'voice' | 'ui' | 'ambience';

export const BUSES: readonly Bus[] = ['music', 'sfx', 'voice', 'ui', 'ambience'];

export type BusVolumes = { master: number } & Record<Bus, number>;

/** One recording of a sound. */
export interface SoundVariant {
  /** Candidate URLs in preference order (Ogg Vorbis first, MP3 for browsers without Vorbis-in-Ogg). */
  src: readonly string[];
  /** Seconds (as mastered). */
  duration: number;
  /**
   * Seconds from the start of the file to the moment that must coincide with the visual hit
   * (library `sync_point_s`, or a documented chain pre-roll). 0 = the hit is at the start.
   */
  sync: number;
  /** Loudest 200 ms window as mastered (K-weighted LUFS); used for balance checks and meters. */
  lufs?: number;
  /** Download size of the preferred file (bytes). */
  bytes?: number;
}

/**
 * One logical sound, e.g. `unit.impact.heavy`, `ui.click`, `voice.intro.mage`. Pure data,
 * registered by the packs in `src/audio/packs/*.ts` (generated from the SFX library manifest
 * by `tools/audio/import-sfx.mjs`, plus the hand-written music pack).
 */
export interface SoundDef {
  id: string;
  /** Lazy-loaded group the sound ships in. */
  pack: PackName;
  bus: Bus;
  /** Interchangeable recordings; picked at random without immediate repeats. */
  variants: readonly SoundVariant[];
  /** Base gain (library `suggested_volume`). */
  volume?: number;
  /** 0–100. When the voice pool is full, the lowest priority (then the oldest) voice is stolen. */
  priority?: number;
  /** ± random playback-rate spread per play (0.03 = ±3 %). */
  pitchJitter?: number;
  /** ± random gain spread per play in dB. */
  volumeJitterDb?: number;
  loop?: boolean;
  /** Concurrent instances of this id; the oldest is stolen beyond it. Default 4. */
  maxInstances?: number;
  /** At most `count` starts within `windowMs` (default 3 per 100 ms). */
  limit?: { count: number; windowMs: number };
  /** Minimum ms between two starts. */
  cooldownMs?: number;
  /** While this sound plays, these buses are lowered to the given gain (music under stings/voice). */
  duck?: Partial<Record<Bus, number>>;
  /** Stream through an HTML5 media element instead of decoding (long music tracks). */
  stream?: boolean;
  /** Not loaded with its pack; loaded when first played and unloaded when no longer used. */
  onDemand?: boolean;
}

export interface PlayOptions {
  /** Gain multiplier on top of the definition volume. */
  volume?: number;
  /** Stereo position -1 (left) … 1 (right). */
  pan?: number;
  /** Fixed playback rate (disables pitch jitter). */
  rate?: number;
  /** Start this many seconds into the file (a late start that keeps the sync point on time). */
  offset?: number;
  /** Variant chosen beforehand (`pickVariant`), e.g. to read its sync point when scheduling. */
  variant?: number;
  priority?: number;
  /** Fade in from silence (loops, beds, music). */
  fadeInMs?: number;
  /** Free text for the event log (cue name, screen). */
  tag?: string;
}

/** Why a play request did (not) produce sound. Logged for the dev panel and tests. */
export type PlayOutcome =
  | 'played'
  | 'unknown'
  | 'notLoaded'
  | 'failed'
  | 'locked'
  | 'muted'
  | 'hidden'
  | 'cooldown'
  | 'limited'
  | 'dropped'
  | 'stolen'
  | 'stopped';

export interface AudioLogEntry {
  /** Manager clock (ms). */
  t: number;
  id: string;
  outcome: PlayOutcome;
  handle?: number;
  variant?: number;
  bus?: Bus;
  volume?: number;
  pan?: number;
  rate?: number;
  offset?: number;
  tag?: string;
}

export interface VoiceInfo {
  handle: number;
  id: string;
  bus: Bus;
  variant: number;
  priority: number;
  /** Manager time (ms) of the start. */
  startedAt: number;
  rate: number;
  /** Seconds into the file it started at. */
  offset: number;
  /** Length of the file (seconds at 1×). */
  duration: number;
  loop: boolean;
  /** Current target gain sent to the backend (bus, ducking, fades included). */
  gain: number;
  pan: number;
}
