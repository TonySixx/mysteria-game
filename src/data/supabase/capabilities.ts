/**
 * Detects whether the 2.0 database objects (BACKEND-DESIGN migrations a10–a60) exist, per
 * object, so each method uses its 2.0 RPC as soon as the owner applies the migration — without
 * a client release — and its TRANSITIONAL 1.x path until then.
 *
 * Detection is by PostgREST's "not in the schema cache" answers, which mean nothing ran:
 * `PGRST202` (function), `PGRST205`/`42P01` (table), `42703`/`PGRST204` (column), `PGRST200`
 * (relationship). A function that exists but is not granted to clients yet (`42501`
 * "permission denied for function", e.g. RPCs whose EXECUTE grant waits for the release
 * migration) counts as missing too. Errors raised inside an existing function never do.
 *
 * "Absent" is remembered for 10 minutes, but the lock-down migration (b20) grants the 2.0
 * functions and revokes the 1.x paths at the same moment: when a 1.x path is refused or gone,
 * the 2.0 path is tried again at once (review M1).
 */
import { SupabaseFailure, type RawError } from './raw';

export type ObjectKind = 'function' | 'table' | 'column';

const MISSING_CODES: Readonly<Record<ObjectKind, readonly string[]>> = {
  function: ['PGRST202', '42883'],
  table: ['PGRST205', '42P01'],
  column: ['42703', 'PGRST204', 'PGRST200'],
};

export function isMissingObject(error: unknown, kind: ObjectKind): boolean {
  if (!(error instanceof SupabaseFailure)) return false;
  const raw: RawError = error.raw;
  if (raw.code === undefined) return false;
  if (kind === 'function' && raw.code === '42501' && /^permission denied for function/i.test(raw.message ?? '')) return true;
  if (kind === 'table' && raw.code === '42501' && /^permission denied for (table|relation)/i.test(raw.message ?? '')) return true;
  return MISSING_CODES[kind].includes(raw.code);
}

/** The 1.x path was refused or removed, as it is after the lock-down migration. */
function isRetired(error: unknown): boolean {
  if (!(error instanceof SupabaseFailure)) return false;
  return error.raw.code === '42501' || error.raw.status === 403 || isMissingObject(error, 'function') || isMissingObject(error, 'table') || isMissingObject(error, 'column');
}

export interface PreferOptions {
  /**
   * Try the 2.0 path even when it is remembered as absent (for calls whose 1.x stand-in cannot
   * notice the lock-down by failing, e.g. a no-op).
   */
  recheck?: boolean;
}

export type CapabilityState = 'present' | 'absent' | 'unknown';

export interface CapabilitiesOptions {
  now?: () => number;
  /** How long an "absent" answer is trusted before the 2.0 path is tried again. Default 10 min. */
  recheckMs?: number;
}

export class Capabilities {
  private readonly absentSince = new Map<string, number>();
  private readonly present = new Set<string>();
  private readonly now: () => number;
  private readonly recheckMs: number;

  constructor(options: CapabilitiesOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.recheckMs = options.recheckMs ?? 10 * 60_000;
  }

  state(name: string): CapabilityState {
    if (this.present.has(name)) return 'present';
    const since = this.absentSince.get(name);
    return since !== undefined && this.now() - since < this.recheckMs ? 'absent' : 'unknown';
  }

  /** Snapshot for the smoke test / dev panels. */
  report(): Record<string, CapabilityState> {
    const names = new Set([...this.present, ...this.absentSince.keys()]);
    return Object.fromEntries([...names].sort().map((n) => [n, this.state(n)]));
  }

  /**
   * Runs `modern` (the 2.0 path) unless `name` is known to be missing; if the database answers
   * that the object does not exist, remembers that and runs `transitional` instead.
   */
  async prefer<T>(name: string, kind: ObjectKind, modern: () => Promise<T>, transitional: () => Promise<T>, options: PreferOptions = {}): Promise<T> {
    if (this.state(name) === 'absent' && !options.recheck) {
      try {
        return await transitional();
      } catch (error) {
        if (!isRetired(error)) throw error;
        // The lock-down may have landed since we looked: try the 2.0 path once before failing.
        try {
          const result = await modern();
          this.markPresent(name);
          return result;
        } catch (retry) {
          if (isMissingObject(retry, kind)) {
            this.markAbsent(name);
            throw error;
          }
          throw retry;
        }
      }
    }
    try {
      const result = await modern();
      this.markPresent(name);
      return result;
    } catch (error) {
      if (!isMissingObject(error, kind)) throw error;
      this.markAbsent(name);
      return transitional();
    }
  }

  /** Is `name` there? Probes with `probe` (a harmless read) when unknown. */
  async has(name: string, kind: ObjectKind, probe: () => Promise<unknown>): Promise<boolean> {
    const known = this.state(name);
    if (known !== 'unknown') return known === 'present';
    try {
      await probe();
      this.markPresent(name);
      return true;
    } catch (error) {
      if (!isMissingObject(error, kind)) throw error;
      this.markAbsent(name);
      return false;
    }
  }

  markPresent(name: string): void {
    this.present.add(name);
    this.absentSince.delete(name);
  }

  markAbsent(name: string): void {
    this.present.delete(name);
    this.absentSince.set(name, this.now());
  }
}
