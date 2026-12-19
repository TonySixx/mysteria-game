/**
 * Low-level helpers for talking to supabase-js: unwrap `{ data, error }`, keep the raw error
 * for mapping and capability detection, and read loosely typed rows safely.
 */

/** The parts of a PostgREST / GoTrue error we look at. */
export interface RawError {
  code?: string;
  message?: string;
  details?: string | null;
  hint?: string | null;
  status?: number;
  name?: string;
}

/** A failed Supabase call, carrying the raw error until the service boundary maps it. */
export class SupabaseFailure extends Error {
  readonly raw: RawError;
  constructor(raw: RawError) {
    super(raw.message ?? 'Supabase request failed');
    this.name = 'SupabaseFailure';
    this.raw = raw;
  }
}

export type Row = Record<string, unknown>;

interface Response {
  data: unknown;
  error: unknown;
  status?: number;
  count?: number | null;
}

function failure(error: unknown, status?: number): SupabaseFailure {
  if (error instanceof SupabaseFailure) return error;
  const e = (error ?? {}) as RawError;
  return new SupabaseFailure({
    code: typeof e.code === 'string' ? e.code : undefined,
    message: typeof e.message === 'string' ? e.message : String(error),
    details: typeof e.details === 'string' ? e.details : null,
    hint: typeof e.hint === 'string' ? e.hint : null,
    status: typeof e.status === 'number' ? e.status : status,
    name: typeof e.name === 'string' ? e.name : undefined,
  });
}

/** Awaits a query/RPC; throws `SupabaseFailure` on error; returns `data` (may be null). */
export async function run<T = unknown>(request: PromiseLike<Response>): Promise<T> {
  const response = await request;
  if (response.error) throw failure(response.error, response.status);
  return response.data as T;
}

/** Like `run`, also returning the `count` of `select(…, { count: 'exact' })`. */
export async function runWithCount<T = unknown>(request: PromiseLike<Response>): Promise<{ data: T; count: number | null }> {
  const response = await request;
  if (response.error) throw failure(response.error, response.status);
  return { data: response.data as T, count: typeof response.count === 'number' ? response.count : null };
}

/** JSON returned as text by some 1.x functions. */
export function parseJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

export const rows = (value: unknown): Row[] => (Array.isArray(value) ? (value.filter((r) => r && typeof r === 'object') as Row[]) : []);
export const obj = (value: unknown): Row => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {});
export const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
export const numOrNull = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
export const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : d);
export const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
export const bool = (v: unknown): boolean => v === true || v === 'true';
