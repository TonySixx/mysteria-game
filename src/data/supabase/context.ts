import type { SupabaseClient, User } from '@supabase/supabase-js';
import { DataError } from '../errors';
import type { Capabilities } from './capabilities';
import { toDataError, type Operation } from './errorMap';
import { run } from './raw';

/** What every service module needs. */
export interface DataContext {
  db: SupabaseClient;
  caps: Capabilities;
  /** The signed-in user's id (from the stored session; no request). Rejects with `unauthenticated`. */
  uid(): Promise<string>;
  /** The signed-in user (metadata), from the stored session. */
  user(): Promise<User>;
  /** The signed-in user's id or `null`. */
  maybeUid(): Promise<string | null>;
  /** One RPC call (named arguments), unwrapped. */
  rpc<T = unknown>(name: string, args?: Record<string, unknown>): Promise<T>;
}

export function createContext(db: SupabaseClient, caps: Capabilities): DataContext {
  const currentUser = async (): Promise<User | null> => {
    const { data, error } = await db.auth.getSession();
    if (error) throw toDataError(error, 'session');
    return data.session?.user ?? null;
  };
  const user = async (): Promise<User> => {
    const current = await currentUser();
    if (!current) throw new DataError('unauthenticated');
    return current;
  };
  return {
    db,
    caps,
    user,
    uid: async () => (await user()).id,
    maybeUid: async () => (await currentUser())?.id ?? null,
    rpc: <T>(name: string, args?: Record<string, unknown>) => run<T>(db.rpc(name, args ?? {})),
  };
}

type AnyFn = (...args: never[]) => unknown;

/**
 * Wraps every async method of a service so it rejects only with `DataError`s (mapped from
 * Supabase/fetch errors with `op` — or the method's entry in `ops` — as context). Methods
 * listed in `sync` are passed through.
 */
export function guard<S extends object>(service: S, op: Operation, sync: readonly (keyof S)[] = [], ops: Partial<Record<keyof S, Operation>> = {}): S {
  const wrapped = {} as Record<keyof S, unknown>;
  for (const key of Object.keys(service) as (keyof S)[]) {
    const member = service[key];
    if (typeof member !== 'function' || sync.includes(key)) {
      wrapped[key] = typeof member === 'function' ? (member as AnyFn).bind(service) : member;
      continue;
    }
    wrapped[key] = async (...args: unknown[]) => {
      try {
        return await (member as (...a: unknown[]) => Promise<unknown>).apply(service, args);
      } catch (error) {
        throw toDataError(error, ops[key] ?? op);
      }
    };
  }
  return wrapped as S;
}
