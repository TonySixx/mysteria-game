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
  /** The last descriptor used for this key; the cache reloads with it on invalidation. */
  descriptor: ResourceDescriptor<unknown> | null;
  /** The newest load (older ones still running are ignored when they finish). */
  inflight: Promise<unknown> | null;
  /** Start stamp of the newest load. */
  loadStamp: number;
  /** Start stamp of the load or mutation whose data is stored. */
  dataStamp: number;
  /** Stamp of the last invalidation. */
  invalidStamp: number;
  listeners: Set<() => void>;
}

/**
 * Taken when a load or mutation starts. A write carrying it is dropped when the cache was
 * cleared since (another user signed in) or when newer data is already stored.
 */
export interface WriteToken {
  readonly epoch: number;
  readonly stamp: number;
}

export interface ResourceCacheOptions {
  now?: () => number;
  defaultStaleMs?: number;
}

function asDataError(error: unknown): DataError {
  return error instanceof DataError ? error : new DataError('unknown', { cause: error });
}

const ignore = () => undefined;

/**
 * Consistency rules (review findings H1, H2, L1, L2):
 * - Every load and mutation gets a stamp when it starts; only the newest-started one may write
 *   an entry, so an older answer never overwrites a newer one.
 * - `clear()` (sign-out, user switch) starts a new epoch; nothing started before it can write.
 * - `invalidate()` reloads entries that are on screen at once (a newer load supersedes one
 *   already running), except while a mutation touching the same tags is still running: then
 *   the reload starts when the last of them has answered, so it sees all their effects.
 */
export class ResourceCache {
  private readonly entries = new Map<string, Entry>();
  private readonly now: () => number;
  private readonly defaultStaleMs: number;
  /** Bumped by `clear()`: nothing started before it may write. */
  private epoch = 0;
  private clock = 0;
  /** Running mutations per tag (current epoch only). */
  private readonly pending = new Map<ResourceTag, number>();

  constructor(options: ResourceCacheOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.defaultStaleMs = options.defaultStaleMs ?? 30_000;
  }

  /** Changes on every `clear()`. */
  generation(): number {
    return this.epoch;
  }

  /** A token for a write that belongs to an operation starting now. */
  token(): WriteToken {
    this.clock += 1;
    return { epoch: this.epoch, stamp: this.clock };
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

  /**
   * Loads when `needsLoad` and nothing is in flight — and, for a refresh of data already shown,
   * no mutation of the same tags is running. Errors end up in the snapshot.
   */
  ensure<T>(descriptor: ResourceDescriptor<T>): void {
    const entry = this.register(descriptor);
    if (entry.inflight || !this.needsLoad(descriptor.key)) return;
    if (entry.snapshot.data !== undefined && this.blocked(entry)) return;
    this.start(entry, descriptor).catch(ignore);
  }

  /** Loads now (joins a running request unless `force`). Rejects with a `DataError`. */
  fetch<T>(descriptor: ResourceDescriptor<T>, options: { force?: boolean } = {}): Promise<T> {
    const entry = this.register(descriptor);
    if (entry.inflight && !options.force) return entry.inflight as Promise<T>;
    return this.start(entry, descriptor);
  }

  /**
   * Writes data locally (a mutation's fresh result, or an optimistic value). With a `token` the
   * write is dropped when the cache was cleared since the token was taken or newer data is
   * stored. Returns whether it was written.
   */
  set<T>(key: string, value: T | ((current: T | undefined) => T), token: WriteToken = this.token()): boolean {
    const entry = this.entry(key);
    if (token.epoch !== this.epoch || token.stamp < entry.dataStamp) return false;
    const current = entry.snapshot.data as T | undefined;
    const data = typeof value === 'function' ? (value as (c: T | undefined) => T)(current) : value;
    entry.dataStamp = token.stamp;
    this.update(entry, {
      data,
      error: null,
      status: 'success',
      fetching: entry.inflight !== null,
      stale: entry.snapshot.stale && token.stamp < entry.invalidStamp,
      updatedAt: entry.snapshot.updatedAt || this.now(),
    });
    return true;
  }

  /** Marks matching entries stale; entries on screen reload (see the class comment). */
  invalidate(match: readonly ResourceTag[] | ((key: string) => boolean)): void {
    this.clock += 1;
    for (const [key, entry] of this.entries) {
      const hit = typeof match === 'function' ? match(key) : match.some((tag) => entry.tags.has(tag));
      if (!hit) continue;
      entry.invalidStamp = this.clock;
      if (entry.snapshot.data !== undefined || entry.inflight) this.update(entry, { ...entry.snapshot, stale: true });
      this.refresh(entry);
    }
  }

  /**
   * Runs a mutation: `action` gets the token for its writes; entries with `tags` are not
   * refreshed while it runs, and are invalidated when it ends (success or failure). Nothing is
   * written or invalidated when the cache was cleared meanwhile.
   */
  async mutation<R>(tags: readonly ResourceTag[], action: (token: WriteToken) => Promise<R>): Promise<R> {
    const token = this.token();
    for (const tag of tags) this.pending.set(tag, (this.pending.get(tag) ?? 0) + 1);
    try {
      return await action(token);
    } finally {
      if (token.epoch === this.epoch) {
        for (const tag of tags) {
          const left = (this.pending.get(tag) ?? 1) - 1;
          if (left > 0) this.pending.set(tag, left);
          else this.pending.delete(tag);
        }
        if (tags.length) this.invalidate(tags);
      }
    }
  }

  /**
   * Applies `update` to the cached value at once, runs `action`, rolls back if it fails (unless
   * something newer was written meanwhile) and finally invalidates `tags` so the server's
   * truth replaces the guess. Only for reversible, non-economic changes (active deck, hero,
   * equipped card back, deck removal) — never for gold or cards.
   */
  optimistic<T, R>(key: string, update: (current: T) => T, action: (token: WriteToken) => Promise<R>, tags: readonly ResourceTag[] = []): Promise<R> {
    return this.mutation(tags, async (token) => {
      const entry = this.entries.get(key);
      const before = entry?.snapshot.data as T | undefined;
      const applied = entry !== undefined && before !== undefined && this.set<T>(key, update(before), token);
      try {
        return await action(token);
      } catch (error) {
        if (applied && entry.dataStamp === token.stamp) this.set<T>(key, before as T, token);
        throw error;
      }
    });
  }

  /** Drops everything (sign-out, user switch). Nothing started before may write afterwards. */
  clear(): void {
    this.epoch += 1;
    this.pending.clear();
    for (const entry of this.entries.values()) {
      entry.inflight = null;
      entry.dataStamp = 0;
      entry.invalidStamp = 0;
      this.update(entry, IDLE);
    }
  }

  private start<T>(entry: Entry, descriptor: ResourceDescriptor<T>): Promise<T> {
    const epoch = this.epoch;
    this.clock += 1;
    const stamp = this.clock;
    entry.loadStamp = stamp;
    const previous = entry.snapshot;
    this.update(entry, { ...previous, fetching: true, status: previous.data === undefined ? 'loading' : 'success' });
    // Declared first because the closure compares `entry.inflight` with its own promise.
    let run!: Promise<T>;
    // eslint-disable-next-line prefer-const -- see above
    run = (async () => {
      try {
        const data = await descriptor.load();
        // Cleared meanwhile, or a newer load was started: that one decides.
        if (epoch !== this.epoch || stamp !== entry.loadStamp) return data;
        entry.inflight = null;
        if (stamp < entry.dataStamp) {
          // A newer write landed while loading: keep it.
          this.update(entry, { ...entry.snapshot, fetching: false });
        } else {
          // Invalidated while loading: show it, but it may predate the change — load again.
          const outdated = stamp < entry.invalidStamp;
          entry.dataStamp = stamp;
          this.update(entry, { data, error: null, status: 'success', fetching: false, stale: outdated, updatedAt: this.now() });
          if (outdated) this.refresh(entry);
        }
        return data;
      } catch (error) {
        const dataError = asDataError(error);
        if (epoch === this.epoch && stamp === entry.loadStamp) {
          entry.inflight = null;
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

  /** Reloads an entry that is on screen, unless a mutation of its tags will do it later. */
  private refresh(entry: Entry): void {
    if (!entry.descriptor || entry.listeners.size === 0) return;
    if (entry.snapshot.data !== undefined && this.blocked(entry)) return;
    this.start(entry, entry.descriptor).catch(ignore);
  }

  private blocked(entry: Entry): boolean {
    for (const tag of entry.tags) if ((this.pending.get(tag) ?? 0) > 0) return true;
    return false;
  }

  private entry(key: string): Entry {
    let entry = this.entries.get(key);
    if (!entry) {
      entry = { snapshot: IDLE, tags: new Set(), staleMs: this.defaultStaleMs, descriptor: null, inflight: null, loadStamp: 0, dataStamp: 0, invalidStamp: 0, listeners: new Set() };
      this.entries.set(key, entry);
    }
    return entry;
  }

  private register<T>(descriptor: ResourceDescriptor<T>): Entry {
    const entry = this.entry(descriptor.key);
    entry.tags = new Set(descriptor.tags ?? []);
    entry.staleMs = descriptor.staleMs ?? this.defaultStaleMs;
    entry.descriptor = descriptor as ResourceDescriptor<unknown>;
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
