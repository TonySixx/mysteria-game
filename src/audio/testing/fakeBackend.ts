import type { AudioBackend, BackendEvent, BackendPlayParams, LoadState } from '../AudioManager';

export interface FakePlay extends BackendPlayParams {
  handle: number;
  key: string;
  /** Fake clock time of the start (ms). */
  at: number;
}

export interface FakeBackendOptions {
  /** Sources load synchronously (default) or wait for `finishLoading()`. */
  loadMode?: 'instant' | 'manual';
  /** Keys that fail to load. */
  failing?: ReadonlySet<string>;
  unlocked?: boolean;
  now?: () => number;
}

/**
 * Recording {@link AudioBackend} for tests and tools: no sound, every call logged. `stop`
 * reports `end` at once; natural ends are triggered with `end(handle)`.
 */
export class FakeBackend implements AudioBackend {
  readonly plays: FakePlay[] = [];
  readonly volumeCalls: Array<{ handle: number; volume: number; rampMs: number }> = [];
  readonly stops: Array<{ handle: number; fadeMs: number }> = [];
  readonly unloaded: string[] = [];
  readonly loads: string[] = [];
  readonly volumes = new Map<number, number>();
  readonly pans = new Map<number, number>();
  suspended = false;
  private states = new Map<string, LoadState>();
  private listeners = new Set<(event: BackendEvent) => void>();
  private next = 1000;
  private isUnlocked: boolean;
  private readonly active = new Set<number>();

  constructor(private readonly opts: FakeBackendOptions = {}) {
    this.isUnlocked = opts.unlocked ?? true;
  }

  get unlocked(): boolean {
    return this.isUnlocked;
  }

  unlock(): void {
    this.isUnlocked = true;
    this.emit({ type: 'unlocked' });
  }

  load(key: string): void {
    this.loads.push(key);
    if (this.opts.failing?.has(key)) {
      this.states.set(key, 'error');
      this.emit({ type: 'loadError', key, message: 'fake failure' });
      return;
    }
    if (this.opts.loadMode === 'manual') {
      this.states.set(key, 'loading');
      return;
    }
    this.states.set(key, 'ready');
    this.emit({ type: 'loaded', key });
  }

  /** Completes every pending load (manual mode). */
  finishLoading(): void {
    for (const [key, state] of this.states) {
      if (state !== 'loading') continue;
      this.states.set(key, 'ready');
      this.emit({ type: 'loaded', key });
    }
  }

  loadState(key: string): LoadState {
    return this.states.get(key) ?? 'idle';
  }

  unload(key: string): void {
    this.unloaded.push(key);
    this.states.set(key, 'idle');
  }

  play(key: string, params: BackendPlayParams): number | null {
    if (this.states.get(key) !== 'ready') return null;
    this.next += 1;
    const handle = this.next;
    this.plays.push({ handle, key, at: this.opts.now?.() ?? 0, ...params });
    this.volumes.set(handle, params.volume);
    this.pans.set(handle, params.pan);
    this.active.add(handle);
    return handle;
  }

  stop(handle: number, fadeMs: number): void {
    this.stops.push({ handle, fadeMs });
    if (!this.active.delete(handle)) return;
    this.emit({ type: 'end', handle });
  }

  /** The voice finished on its own. */
  end(handle: number): void {
    if (!this.active.delete(handle)) return;
    this.emit({ type: 'end', handle });
  }

  isActive(handle: number): boolean {
    return this.active.has(handle);
  }

  setVolume(handle: number, volume: number, rampMs: number): void {
    this.volumeCalls.push({ handle, volume, rampMs });
    this.volumes.set(handle, volume);
  }

  setPan(handle: number, pan: number): void {
    this.pans.set(handle, pan);
  }

  suspend(): void {
    this.suspended = true;
  }

  resume(): void {
    this.suspended = false;
  }

  subscribe(listener: (event: BackendEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: BackendEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }
}
