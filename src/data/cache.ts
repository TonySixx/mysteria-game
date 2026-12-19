/**
 * In-memory stale-while-revalidate cache behind `useResource` (ARCHITECTURE §12 "Caching").
 * Framework-free so services, tests and the React hook share it. Entries are keyed by a string
 * (`decks:mine`) and tagged (`decks`); mutations invalidate tags, sign-out clears everything.
 */
import type { Unsubscribe } from '../core/emitter';
import { DataError } from './errors';

/** Invalidation groups (ARCHITECTURE §12: gold, cards, decks, profile, challenges, …). */
export type ResourceTag = 'profile' | 'gold' | 'cards' | 'decks' | 'challenges' | 'cardBacks' | 'leaderboard' | 'history' | 'catalog';

export type ResourceStatus = 'idle' | 'loading' | 'success' | 'error';

export interface ResourceSnapshot<T> {
  /** Last good data; kept while revalidating and after a failed refresh. */
  readonly data: T | undefined;
  /** Error of the last load (also set when older data is still shown). */
  readonly error: DataError | null;
  /** `loading`: first load without data. `error`: failed without data. */
  readonly status: ResourceStatus;
  /** A request is running (first load or background refresh). */
  readonly fetching: boolean;
  /** Invalidated; the next use refreshes it. */
  readonly stale: boolean;
  /** `Date.now()` of the last successful load, 0 if never. */
  readonly updatedAt: number;
}

export interface ResourceDescriptor<T> {
  key: string;
  load: () => Promise<T>;
  tags?: readonly ResourceTag[];
  /** Age after which data is refreshed on the next use. Default 30 s. */
  staleMs?: number;
}

const IDLE: ResourceSnapshot<never> = Object.freeze({ data: undefined, error: null, status: 'idle', fetching: false, stale: false, updatedAt: 0 });

interface Entry {
  snapshot: ResourceSnapshot<unknown>;
  tags: ReadonlySet<ResourceTag>;
  staleMs: number;
  inflight: Promise<unknown> | null;
  /** Bumped by local writes and invalidation: results of loads started earlier are not stored. */
  version: number;
  listeners: Set<() => void>;
}

export interface ResourceCacheOptions {
  now?: () => number;
  defaultStaleMs?: number;
}

function asDataError(error: unknown): DataError {
  return error instanceof DataError ? error : new DataError('unknown', { cause: error });
}

export class ResourceCache {
  private readonly entries = new Map<string, Entry>();
  private readonly now: () => number;
  private readonly defaultStaleMs: number;
  /** Bumped by `clear()`: results of requests started before it are discarded. */
  private epoch = 0;

  constructor(options: ResourceCacheOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.defaultStaleMs = options.defaultStaleMs ?? 30_000;
  }

  read<T>(key: string): ResourceSnapshot<T> {
    return (this.entries.get(key)?.snapshot ?? IDLE) as ResourceSnapshot<T>;
  }

  subscribe(key: string, listener: () => void): Unsubscribe {
    const entry = this.entry(key);
    entry.listeners.add(listener);
    return () => {
      entry.listeners.delete(listener);
    };
  }

  /** Data is missing, invalidated or older than its `staleMs`. */
  needsLoad(key: string): boolean {
    const entry = this.entries.get(key);
    if (!entry || entry.snapshot.updatedAt === 0) return true;
    return entry.snapshot.stale || this.now() - entry.snapshot.updatedAt > entry.staleMs;
  }

  /** Loads when `needsLoad` and nothing is in flight. Errors end up in the snapshot. */
  ensure<T>(descriptor: ResourceDescriptor<T>): void {
    const entry = this.register(descriptor);
    if (entry.inflight || !this.needsLoad(descriptor.key)) return;
    this.fetch(descriptor).catch(() => undefined);
  }

  /** Loads now (joins a running request unless `force`). Rejects with a `DataError`. */
  fetch<T>(descriptor: ResourceDescriptor<T>, options: { force?: boolean } = {}): Promise<T> {
    const entry = this.register(descriptor);
    if (entry.inflight && !options.force) return entry.inflight as Promise<T>;
    const epoch = this.epoch;
    const version = entry.version;
    const previous = entry.snapshot;
    this.update(entry, { ...previous, fetching: true, status: previous.data === undefined ? 'loading' : 'success' });
    // Declared first because the closure compares `entry.inflight` with its own promise.
    let run!: Promise<T>;
    // eslint-disable-next-line prefer-const -- see above
    run = (async () => {
      try {
        const data = await descriptor.load();
        if (epoch === this.epoch && version === entry.version) {
          this.update(entry, { data, error: null, status: 'success', fetching: false, stale: false, updatedAt: this.now() });
        } else if (epoch === this.epoch) {
          // Written or invalidated meanwhile: keep that state; the next use loads again.
          this.update(entry, { ...entry.snapshot, fetching: entry.inflight !== run && entry.inflight !== null, stale: true });
        }
        return data;
      } catch (error) {
        const dataError = asDataError(error);
        if (epoch === this.epoch) {
          const current = entry.snapshot;
          this.update(entry, { ...current, error: dataError, status: current.data === undefined ? 'error' : 'success', fetching: false });
        }
        throw dataError;
      } finally {
        if (entry.inflight === run) entry.inflight = null;
      }
    })();
    entry.inflight = run;
    return run;
  }

  /** Writes data locally (a mutation's fresh result, or an optimistic value). */
  set<T>(key: string, value: T | ((current: T | undefined) => T)): void {
    const entry = this.entry(key);
    const current = entry.snapshot.data as T | undefined;
    const data = typeof value === 'function' ? (value as (c: T | undefined) => T)(current) : value;
    entry.version += 1;
    this.update(entry, {
      data,
      error: null,
      status: 'success',
      fetching: entry.inflight !== null,
      stale: entry.snapshot.stale,
      updatedAt: entry.snapshot.updatedAt || this.now(),
    });
  }

  /** Marks matching loaded entries stale; mounted `useResource` hooks refresh them. */
  invalidate(match: readonly ResourceTag[] | ((key: string) => boolean)): void {
    for (const [key, entry] of this.entries) {
      const hit = typeof match === 'function' ? match(key) : match.some((tag) => entry.tags.has(tag));
      if (!hit) continue;
      entry.version += 1; // a load already running may predate the change
      if (entry.snapshot.updatedAt !== 0 || entry.inflight) this.update(entry, { ...entry.snapshot, stale: true });
    }
  }

  /**
   * Applies `update` to the cached value at once, runs `action`, rolls back if it fails (unless
   * something else wrote the entry meanwhile) and finally invalidates `tags` so the server's
   * truth replaces the guess. Only for reversible, non-economic changes (active deck, hero,
   * equipped card back, deck removal) — never for gold or cards.
   */
  async optimistic<T, R>(key: string, update: (current: T) => T, action: () => Promise<R>, tags: readonly ResourceTag[] = []): Promise<R> {
    const entry = this.entries.get(key);
    const before = entry?.snapshot.data as T | undefined;
    let applied = -1;
    if (entry && before !== undefined) {
      this.set<T>(key, update(before));
      applied = entry.version;
    }
    try {
      return await action();
    } catch (error) {
      if (entry && applied === entry.version) this.set<T>(key, before as T);
      throw error;
    } finally {
      if (tags.length) this.invalidate(tags);
    }
  }

  /** Drops everything (sign-out, user switch). Requests already running are ignored when they finish. */
  clear(): void {
    this.epoch += 1;
    for (const entry of this.entries.values()) {
      entry.inflight = null;
      entry.version += 1;
      this.update(entry, IDLE);
    }
  }

  private entry(key: string): Entry {
    let entry = this.entries.get(key);
    if (!entry) {
      entry = { snapshot: IDLE, tags: new Set(), staleMs: this.defaultStaleMs, inflight: null, version: 0, listeners: new Set() };
      this.entries.set(key, entry);
    }
    return entry;
  }

  private register<T>(descriptor: ResourceDescriptor<T>): Entry {
    const entry = this.entry(descriptor.key);
    entry.tags = new Set(descriptor.tags ?? []);
    entry.staleMs = descriptor.staleMs ?? this.defaultStaleMs;
    return entry;
  }

  private update(entry: Entry, snapshot: ResourceSnapshot<unknown>): void {
    if (entry.snapshot === snapshot) return;
    entry.snapshot = snapshot === IDLE ? IDLE : Object.freeze({ ...snapshot });
    for (const listener of [...entry.listeners]) {
      try {
        listener();
      } catch (error) {
        console.error('[data] resource listener failed', error);
      }
    }
  }
}

let shared: ResourceCache | null = null;

/** The app-wide cache used by `useResource` and the service wrapper. */
export function resourceCache(): ResourceCache {
  shared ??= new ResourceCache();
  return shared;
}
