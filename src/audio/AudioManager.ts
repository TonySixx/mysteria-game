import { log } from '../core/log';
import { BUSES, type AudioLogEntry, type Bus, type BusVolumes, type PlayOptions, type PlayOutcome, type SoundDef, type VoiceInfo } from './types';

export type LoadState = 'idle' | 'loading' | 'ready' | 'error';

export interface BackendPlayParams {
  volume: number;
  rate: number;
  loop: boolean;
  /** -1 … 1 */
  pan: number;
  /** Seconds into the file. */
  offset: number;
  /** Mixer bus (dev metering). */
  bus?: Bus;
}

export type BackendEvent =
  | { type: 'end'; handle: number }
  | { type: 'loaded'; key: string }
  | { type: 'loadError'; key: string; message: string }
  | { type: 'unlocked' };

/**
 * What the manager needs from an audio library: howler in the app (`howlerBackend.ts`), a
 * recording fake in tests. A source is identified by `key` (its first URL); every play returns
 * a voice handle.
 */
export interface AudioBackend {
  /** Starts loading a source (idempotent). `stream` = HTML5 media element (long music). */
  load(key: string, src: readonly string[], opts: { stream: boolean; loop: boolean; duration: number }): void;
  loadState(key: string): LoadState;
  /** Frees a decoded source (on-demand beds). Voices still using it are stopped. */
  unload(key: string): void;
  play(key: string, params: BackendPlayParams): number | null;
  /** Fades the voice to silence over `fadeMs` (0 = cut) and stops it; reports `end`. */
  stop(handle: number, fadeMs: number): void;
  /** Ramps the voice gain to `volume` over `rampMs`. */
  setVolume(handle: number, volume: number, rampMs: number): void;
  setPan(handle: number, pan: number): void;
  /** Hidden tab: pause the whole output (and streamed music) without losing positions. */
  suspend(): void;
  resume(): void;
  /** The output may play (autoplay policy satisfied). */
  readonly unlocked: boolean;
  subscribe(listener: (event: BackendEvent) => void): () => void;
  /** Dev metering: master output peak 0…1, per-bus peaks when the backend can measure them. */
  meter?(): { master: number; buses: Partial<Record<Bus, number>> } | null;
}

export interface AudioManagerOptions {
  /** ms clock (performance.now in the app, a fake in tests). */
  now?: () => number;
  random?: () => number;
  /** Simultaneous `sfx` + `ui` voices before stealing (music, ambience and voice are exempt). */
  maxVoices?: number;
  logSize?: number;
}

interface Voice {
  handle: number;
  def: SoundDef;
  variant: number;
  /** Definition volume × play volume × jitter. */
  base: number;
  /** Fade envelope target (1 = full, 0 = fading out). */
  env: number;
  /** When the current envelope ramp ends (manager ms). */
  envUntil: number;
  priority: number;
  startedAt: number;
  /** Playback rate (pitch jitter included). */
  rate: number;
  /** Where in the file it started (seconds). */
  offset: number;
  pan: number;
  gain: number;
  releasing: boolean;
}

interface PendingStart {
  id: string;
  opts: PlayOptions;
  /** Slot the voice fills once loaded (music / ambience) or a caller handle placeholder. */
  slot: 'music' | 'ambience';
  requestedAt: number;
}

const DEFAULT_LIMIT = { count: 3, windowMs: 100 };
const DEFAULT_MAX_INSTANCES = 4;
const STEAL_FADE_MS = 30;
const DUCK_ATTACK_MS = 150;
const DUCK_RELEASE_MS = 700;
const BUS_RAMP_MS = 60;
const RETRY_FAILED_AFTER_MS = 15_000;
const POOLED: ReadonlySet<Bus> = new Set<Bus>(['sfx', 'ui']);

/**
 * Manifest-driven mixer: buses with volumes and mute, variation groups without immediate
 * repeats, pitch/volume jitter, rate limiting and voice stealing by priority, ducking, loops
 * with fades, music and ambience crossfades, autoplay unlock and hidden-tab handling.
 *
 * Pure logic over an injected backend (howler in the app, a fake in tests); time comes from
 * `now()`. Sounds are requested by id, never by file. Nothing here throws on bad input: an
 * unknown id or a file that failed to load is logged and skipped.
 */
export class AudioManager {
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly maxVoices: number;
  private readonly logSize: number;

  private volumes: BusVolumes;
  private muted = false;
  private hidden = false;
  private unlocked: boolean;

  private readonly voices = new Map<number, Voice>();
  private readonly lastVariant = new Map<string, number>();
  private readonly recentStarts = new Map<string, number[]>();
  private readonly lastStart = new Map<string, number>();
  private readonly ducks = new Map<Bus, number>();
  private readonly failedAt = new Map<string, number>();
  private readonly music: { id: string | null; handle: number | null } = { id: null, handle: null };
  private readonly ambience: { id: string | null; handle: number | null } = { id: null, handle: null };
  private readonly pending: PendingStart[] = [];
  private readonly entries: AudioLogEntry[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribeBackend: () => void;

  constructor(
    private readonly backend: AudioBackend,
    private readonly lookup: (id: string) => SoundDef | undefined,
    volumes: BusVolumes,
    opts: AudioManagerOptions = {},
  ) {
    this.now = opts.now ?? (() => performance.now());
    this.random = opts.random ?? Math.random;
    this.maxVoices = opts.maxVoices ?? 24;
    this.logSize = opts.logSize ?? 300;
    this.volumes = { ...volumes };
    this.unlocked = backend.unlocked;
    this.unsubscribeBackend = backend.subscribe((event) => this.onBackend(event));
  }

  dispose(): void {
    for (const voice of [...this.voices.values()]) this.backend.stop(voice.handle, 0);
    this.voices.clear();
    this.unsubscribeBackend();
    this.listeners.clear();
  }

  // --- Playback -------------------------------------------------------------------------------

  /** Plays a one-shot (or a loop when the definition loops). Returns the voice handle or null. */
  play(id: string, opts: PlayOptions = {}): number | null {
    const def = this.lookup(id);
    if (!def || def.variants.length === 0) return this.reject(id, 'unknown', opts);
    if (!this.unlocked) return this.reject(id, 'locked', opts, def);
    if (this.hidden) return this.reject(id, 'hidden', opts, def);
    if (this.muted && !def.loop) return this.reject(id, 'muted', opts, def);

    const t = this.now();
    const starts = this.recentStarts.get(id) ?? [];
    const last = this.lastStart.get(id);
    if (def.cooldownMs && last !== undefined && t - last < def.cooldownMs) return this.reject(id, 'cooldown', opts, def);
    const limit = def.limit ?? DEFAULT_LIMIT;
    const inWindow = starts.filter((s) => t - s < limit.windowMs);
    if (inWindow.length >= limit.count) return this.reject(id, 'limited', opts, def);

    const variant = this.chooseVariant(def, opts.variant);
    if (variant === null) return this.reject(id, this.allFailed(def) ? 'failed' : 'notLoaded', opts, def);

    const priority = opts.priority ?? def.priority ?? 50;
    if (!this.makeRoom(def, priority)) return this.reject(id, 'dropped', opts, def);

    const jitter = def.pitchJitter && opts.rate === undefined ? (this.random() * 2 - 1) * def.pitchJitter : 0;
    const rate = opts.rate ?? 1 + jitter;
    const dbJitter = def.volumeJitterDb ? (this.random() * 2 - 1) * def.volumeJitterDb : 0;
    const base = clamp01((def.volume ?? 1) * (opts.volume ?? 1) * 10 ** (dbJitter / 20));
    const pan = clamp(opts.pan ?? 0, -1, 1);
    const fadeIn = Math.max(0, opts.fadeInMs ?? 0);
    const offset = Math.max(0, Math.min(opts.offset ?? 0, Math.max(0, def.variants[variant].duration - 0.02)));
    const voice: Voice = { handle: -1, def, variant, base, env: 1, envUntil: t + fadeIn, priority, startedAt: t, rate, offset, pan, gain: 0, releasing: false };
    const target = this.voiceGain(voice);
    const handle = this.backend.play(this.key(def, variant), { volume: fadeIn > 0 ? 0 : target, rate, loop: Boolean(def.loop), pan, offset, bus: def.bus });
    if (handle === null) return this.reject(id, 'failed', opts, def);
    voice.handle = handle;
    voice.gain = target;
    if (fadeIn > 0) this.backend.setVolume(handle, target, fadeIn);
    this.voices.set(handle, voice);
    this.lastVariant.set(id, variant);
    inWindow.push(t);
    this.recentStarts.set(id, inWindow);
    this.lastStart.set(id, t);
    if (def.duck) this.recomputeDucks();
    this.record({ t, id, outcome: 'played', handle, variant, bus: def.bus, volume: round(target), pan: round(pan), rate: round(rate), offset: round(offset), tag: opts.tag });
    return handle;
  }

  /** Starts a looping sound with a fade-in (travel loops, heartbeat). */
  startLoop(id: string, opts: PlayOptions = {}): number | null {
    return this.play(id, { fadeInMs: 250, ...opts });
  }

  /** Fades a voice out and stops it. The voice stays listed (releasing) until the backend ends it. */
  stop(handle: number, fadeMs = 0): void {
    const voice = this.voices.get(handle);
    if (!voice || voice.releasing) return;
    this.release(voice, Math.max(0, fadeMs));
    this.record({ t: this.now(), id: voice.def.id, outcome: 'stopped', handle, bus: voice.def.bus });
  }

  stopLoop(handle: number, fadeMs = 250): void {
    this.stop(handle, fadeMs);
  }

  /** Moves a playing voice in the stereo field (projectiles in flight). */
  setPan(handle: number, pan: number): void {
    const voice = this.voices.get(handle);
    if (!voice) return;
    voice.pan = clamp(pan, -1, 1);
    this.backend.setPan(handle, voice.pan);
  }

  /** Stops every voice on the given buses (e.g. match SFX when leaving a match). */
  stopBus(buses: readonly Bus[], fadeMs = 150): void {
    for (const voice of [...this.voices.values()]) {
      if (!buses.includes(voice.def.bus) || voice.releasing) continue;
      if (voice.handle === this.music.handle || voice.handle === this.ambience.handle) continue;
      this.stop(voice.handle, fadeMs);
    }
  }

  /**
   * Picks the variant for a play scheduled ahead (to read its sync point) and reserves it, so a
   * second pick before that play happens chooses another one. Pass it as `variant` to `play`.
   */
  pickVariant(id: string): number | null {
    const def = this.lookup(id);
    if (!def) return null;
    const variant = this.chooseVariant(def, undefined);
    if (variant !== null) this.lastVariant.set(def.id, variant);
    return variant;
  }

  /** Length (seconds at 1×) of a variant, 0 if unknown. */
  durationOf(id: string, variant: number | null): number {
    const def = this.lookup(id);
    if (!def || variant === null) return 0;
    return def.variants[variant]?.duration ?? 0;
  }

  /** Sync point (seconds) of a variant, 0 if unknown. */
  syncOf(id: string, variant: number | null): number {
    const def = this.lookup(id);
    if (!def || variant === null) return 0;
    return def.variants[variant]?.sync ?? 0;
  }

  // --- Music and ambience -----------------------------------------------------------------------

  /** Crossfades to a music track (null = fade out). Waits for unlock / loading if needed. */
  playMusic(id: string | null, fadeMs = 1200): void {
    this.crossfade('music', id, fadeMs);
  }

  /** Crossfades the ambience bed (null = fade out). */
  playAmbience(id: string | null, fadeMs = 2000): void {
    this.crossfade('ambience', id, fadeMs);
  }

  get currentMusic(): string | null {
    return this.music.id;
  }

  get currentAmbience(): string | null {
    return this.ambience.id;
  }

  // --- Mixer state ------------------------------------------------------------------------------

  setVolumes(volumes: BusVolumes, muted: boolean): void {
    this.volumes = { ...volumes };
    this.muted = muted;
    this.applyBuses(BUS_RAMP_MS);
    this.notify();
  }

  /** Current bus gain (settings × master × ducking × mute). */
  busGain(bus: Bus): number {
    if (this.muted) return 0;
    return clamp01(this.volumes.master * (this.volumes[bus] ?? 1) * (this.ducks.get(bus) ?? 1));
  }

  duckLevel(bus: Bus): number {
    return this.ducks.get(bus) ?? 1;
  }

  /** Tab hidden: suspend the output; visible: resume. One-shots requested while hidden are dropped. */
  setHidden(hidden: boolean): void {
    if (hidden === this.hidden) return;
    this.hidden = hidden;
    if (hidden) this.backend.suspend();
    else this.backend.resume();
    this.notify();
  }

  get isHidden(): boolean {
    return this.hidden;
  }

  get isUnlocked(): boolean {
    return this.unlocked;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  /**
   * Loads the sources of these definitions (pack preload). On-demand sounds (ambience beds) and
   * streamed music are skipped: they load when they start, or ahead of need via `prefetch`.
   */
  preload(defs: readonly SoundDef[]): void {
    for (const def of defs) {
      if (def.onDemand || def.stream) continue;
      def.variants.forEach((_, i) => this.loadVariant(def, i));
    }
  }

  /** Starts loading one sound now, on-demand and streamed ones included (the next screen's music). */
  prefetch(id: string): void {
    const def = this.lookup(id);
    if (def) def.variants.forEach((_, i) => this.loadVariant(def, i));
  }

  /** Per-source load states, for the dev panel. */
  loadStates(defs: readonly SoundDef[]): Record<LoadState, number> {
    const counts: Record<LoadState, number> = { idle: 0, loading: 0, ready: 0, error: 0 };
    for (const def of defs) def.variants.forEach((_, i) => (counts[this.backend.loadState(this.key(def, i))] += 1));
    return counts;
  }

  // --- Introspection (dev panel, tests) ----------------------------------------------------------

  activeVoices(): VoiceInfo[] {
    return [...this.voices.values()].filter((v) => !v.releasing).map((v) => ({
      handle: v.handle,
      id: v.def.id,
      bus: v.def.bus,
      variant: v.variant,
      priority: v.priority,
      startedAt: v.startedAt,
      rate: v.rate,
      offset: v.offset,
      duration: v.def.variants[v.variant]?.duration ?? 0,
      loop: Boolean(v.def.loop),
      gain: v.gain,
      pan: v.pan,
    }));
  }

  /** Recent play requests and their outcome (oldest first). */
  log(): readonly AudioLogEntry[] {
    return this.entries;
  }

  clearLog(): void {
    this.entries.length = 0;
    this.notify();
  }

  meter(): { master: number; buses: Partial<Record<Bus, number>> } | null {
    return this.backend.meter?.() ?? null;
  }

  /** Called on every state change (play, stop, volumes). Keep handlers cheap. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // --- Internals ----------------------------------------------------------------------------------

  private onBackend(event: BackendEvent): void {
    switch (event.type) {
      case 'end': {
        const voice = this.voices.get(event.handle);
        if (!voice) return;
        this.voices.delete(event.handle);
        if (voice.def.duck && !voice.releasing) this.recomputeDucks();
        if (this.music.handle === event.handle) this.music.handle = null;
        if (this.ambience.handle === event.handle) this.ambience.handle = null;
        this.releaseOnDemand(voice.def);
        this.notify();
        return;
      }
      case 'loaded':
        this.failedAt.delete(event.key);
        this.startPending();
        this.notify();
        return;
      case 'loadError':
        this.failedAt.set(event.key, this.now());
        log.warnOnce('audio', event.key, `could not load ${event.key}: ${event.message}`);
        this.notify();
        return;
      case 'unlocked':
        if (this.unlocked) return;
        this.unlocked = true;
        this.startPending();
        this.notify();
        return;
    }
  }

  private reject(id: string, outcome: PlayOutcome, opts: PlayOptions, def?: SoundDef): null {
    if (def && outcome === 'notLoaded') def.variants.forEach((_, i) => this.loadVariant(def, i));
    if (outcome === 'unknown') log.warnOnce('audio', `unknown:${id}`, `unknown sound "${id}"`);
    this.record({ t: this.now(), id, outcome, bus: def?.bus, tag: opts.tag });
    return null;
  }

  private key(def: SoundDef, variant: number): string {
    return def.variants[variant].src[0];
  }

  private loadVariant(def: SoundDef, variant: number): void {
    const key = this.key(def, variant);
    const state = this.backend.loadState(key);
    if (state === 'ready' || state === 'loading') return;
    if (state === 'error') {
      const at = this.failedAt.get(key) ?? 0;
      if (this.now() - at < RETRY_FAILED_AFTER_MS) return;
    }
    const v = def.variants[variant];
    this.backend.load(key, v.src, { stream: Boolean(def.stream), loop: Boolean(def.loop), duration: v.duration });
  }

  private allFailed(def: SoundDef): boolean {
    return def.variants.every((_, i) => this.backend.loadState(this.key(def, i)) === 'error');
  }

  /** Random loaded variant, never the one played last (when another one is available). */
  private chooseVariant(def: SoundDef, requested: number | undefined): number | null {
    const ready: number[] = [];
    def.variants.forEach((_, i) => {
      const key = this.key(def, i);
      if (this.backend.loadState(key) !== 'ready') this.loadVariant(def, i);
      if (this.backend.loadState(key) === 'ready') ready.push(i);
    });
    if (requested !== undefined && ready.includes(requested)) return requested;
    if (ready.length === 0) return null;
    if (ready.length === 1) return ready[0];
    const previous = this.lastVariant.get(def.id);
    const candidates = ready.filter((i) => i !== previous);
    return candidates[Math.min(candidates.length - 1, Math.floor(this.random() * candidates.length))];
  }

  /** Enforces per-id instance caps and the shared voice pool. False = the new sound loses. */
  private makeRoom(def: SoundDef, priority: number): boolean {
    const same = [...this.voices.values()].filter((v) => v.def.id === def.id && !v.releasing).sort((a, b) => a.startedAt - b.startedAt);
    const maxInstances = def.maxInstances ?? DEFAULT_MAX_INSTANCES;
    while (same.length >= maxInstances) {
      const victim = same.shift();
      if (victim) this.steal(victim);
    }
    if (!POOLED.has(def.bus)) return true;
    const pool = [...this.voices.values()].filter((v) => POOLED.has(v.def.bus) && !v.releasing);
    if (pool.length < this.maxVoices) return true;
    pool.sort((a, b) => a.priority - b.priority || a.startedAt - b.startedAt);
    const victim = pool[0];
    if (victim.priority > priority) return false;
    this.steal(victim);
    return true;
  }

  private steal(victim: Voice): void {
    this.release(victim, STEAL_FADE_MS);
    this.record({ t: this.now(), id: victim.def.id, outcome: 'stolen', handle: victim.handle, bus: victim.def.bus });
  }

  /** Starts the fade-out of a voice; it leaves `voices` when the backend reports its end. */
  private release(voice: Voice, fadeMs: number): void {
    voice.releasing = true;
    voice.env = 0;
    voice.envUntil = this.now() + fadeMs;
    voice.gain = 0;
    if (voice.def.duck) this.recomputeDucks();
    this.backend.stop(voice.handle, fadeMs);
  }

  private voiceGain(voice: Voice): number {
    return clamp01(voice.base * voice.env * this.busGain(voice.def.bus));
  }

  private applyBuses(rampMs: number, only?: ReadonlySet<Bus>): void {
    const t = this.now();
    for (const voice of this.voices.values()) {
      if (voice.releasing || (only && !only.has(voice.def.bus))) continue;
      const gain = this.voiceGain(voice);
      if (Math.abs(gain - voice.gain) < 1e-4) continue;
      voice.gain = gain;
      // Never cut a running fade short: finish it at the new level.
      this.backend.setVolume(voice.handle, gain, Math.max(rampMs, voice.envUntil - t));
    }
  }

  private recomputeDucks(): void {
    const next = new Map<Bus, number>();
    for (const voice of this.voices.values()) {
      if (!voice.def.duck || voice.releasing) continue;
      for (const bus of BUSES) {
        const level = voice.def.duck[bus];
        if (level !== undefined) next.set(bus, Math.min(next.get(bus) ?? 1, level));
      }
    }
    const changed = new Set<Bus>();
    let deeper = false;
    for (const bus of BUSES) {
      const before = this.ducks.get(bus) ?? 1;
      const after = next.get(bus) ?? 1;
      if (Math.abs(before - after) < 1e-4) continue;
      changed.add(bus);
      if (after < before) deeper = true;
    }
    if (changed.size === 0) return;
    this.ducks.clear();
    for (const [bus, level] of next) this.ducks.set(bus, level);
    this.applyBuses(deeper ? DUCK_ATTACK_MS : DUCK_RELEASE_MS, changed);
  }

  private crossfade(slot: 'music' | 'ambience', id: string | null, fadeMs: number): void {
    const state = slot === 'music' ? this.music : this.ambience;
    if (state.id === id && (state.handle !== null || this.pending.some((p) => p.slot === slot))) return;
    const previousHandle = state.handle;
    state.id = id;
    state.handle = null;
    for (let i = this.pending.length - 1; i >= 0; i -= 1) if (this.pending[i].slot === slot) this.pending.splice(i, 1);
    if (previousHandle !== null) this.fadeOutAndStop(previousHandle, fadeMs);
    if (id) {
      this.pending.push({ id, opts: { fadeInMs: fadeMs, tag: slot }, slot, requestedAt: this.now() });
      const def = this.lookup(id);
      if (def) def.variants.forEach((_, i) => this.loadVariant(def, i));
      this.startPending();
    }
    this.notify();
  }

  private fadeOutAndStop(handle: number, fadeMs: number): void {
    const voice = this.voices.get(handle);
    if (voice && !voice.releasing) this.release(voice, fadeMs);
  }

  private startPending(): void {
    if (!this.unlocked || this.pending.length === 0) return;
    for (const p of [...this.pending]) {
      const def = this.lookup(p.id);
      if (!def) {
        this.pending.splice(this.pending.indexOf(p), 1);
        this.reject(p.id, 'unknown', p.opts);
        continue;
      }
      if (this.allFailed(def)) {
        this.pending.splice(this.pending.indexOf(p), 1);
        this.reject(p.id, 'failed', p.opts, def);
        continue;
      }
      if (this.chooseVariant(def, undefined) === null) continue; // still loading
      this.pending.splice(this.pending.indexOf(p), 1);
      const wasHidden = this.hidden;
      this.hidden = false; // beds may start while hidden; the output itself is suspended
      const handle = this.play(p.id, p.opts);
      this.hidden = wasHidden;
      const state = p.slot === 'music' ? this.music : this.ambience;
      if (state.id === p.id) state.handle = handle;
      else if (handle !== null) this.fadeOutAndStop(handle, 0);
    }
  }

  /** Unloads an on-demand source once nothing plays it any more (after its fade). */
  private releaseOnDemand(def: SoundDef): void {
    if (!def.onDemand) return;
    const stillUsed = [...this.voices.values()].some((v) => v.def.id === def.id) || this.music.id === def.id || this.ambience.id === def.id;
    if (stillUsed) return;
    def.variants.forEach((_, i) => this.backend.unload(this.key(def, i)));
  }

  private record(entry: AudioLogEntry): void {
    this.entries.push(entry);
    if (this.entries.length > this.logSize) this.entries.splice(0, this.entries.length - this.logSize);
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch (error) {
        log.error('audio', 'listener failed', error);
      }
    }
  }
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : 0));
}

function clamp01(n: number): number {
  return clamp(n, 0, 1);
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}
