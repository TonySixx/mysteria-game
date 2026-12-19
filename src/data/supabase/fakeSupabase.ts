/**
 * A scriptable stand-in for the supabase-js client, for unit tests of the data layer (and the
 * dev gallery). It records every call and answers from `routes`:
 *
 *   'rpc:<name>' | 'select:<table>' | 'insert:<table>' | 'update:<table>' | 'upsert:<table>' | 'delete:<table>'
 *
 * A route is a reply `{ data?, error?, count? }` or a function of the recorded call. Calls
 * without a route fail: an RPC with PostgREST's "function not found" (PGRST202 — like a
 * database without the 2.0 migrations), anything else with a test error, so unplanned writes
 * are noticed.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RawError } from './raw';

export type Filter = [op: string, column: string, value: unknown];

export interface FakeCall {
  route: string;
  kind: 'rpc' | 'select' | 'insert' | 'update' | 'upsert' | 'delete';
  name: string;
  columns?: string;
  options?: Record<string, unknown>;
  values?: unknown;
  args?: Record<string, unknown>;
  filters: Filter[];
  order: [string, boolean][];
  range?: [number, number];
  limit?: number;
  single?: 'single' | 'maybe';
  /** `.select()` after a write. */
  returning?: string;
}

export interface FakeReply {
  data?: unknown;
  error?: RawError | null;
  count?: number | null;
  status?: number;
}

export type FakeRoute = FakeReply | ((call: FakeCall) => FakeReply | Promise<FakeReply>);

export interface FakeUser {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown>;
  identities?: unknown[];
}

export interface FakeAuthOptions {
  user?: FakeUser | null;
  /** Override auth results: 'signIn' | 'signUp' | 'updateUser' | 'refresh' | 'signOut' | 'getSession' | 'resetPassword'. */
  replies?: Partial<Record<'signIn' | 'signUp' | 'updateUser' | 'refresh' | 'signOut' | 'getSession' | 'resetPassword', FakeReply>>;
}

export const missingFunction = (name: string): FakeReply => ({
  error: { code: 'PGRST202', message: `Could not find the function public.${name} in the schema cache`, details: null, hint: null },
  status: 404,
});

export const missingTable = (name: string): FakeReply => ({
  error: { code: 'PGRST205', message: `Could not find the table 'public.${name}' in the schema cache`, details: null, hint: null },
  status: 404,
});

export const raise = (message: string, code = 'P0001'): FakeReply => ({ error: { code, message, details: null, hint: null }, status: 400 });

function session(user: FakeUser) {
  return {
    access_token: `token-${user.id}`,
    refresh_token: 'refresh',
    expires_at: 2_000_000_000,
    expires_in: 3600,
    token_type: 'bearer',
    user: { aud: 'authenticated', app_metadata: {}, created_at: '2026-01-01T00:00:00Z', identities: [{}], ...user, user_metadata: user.user_metadata ?? {} },
  };
}

class Query implements PromiseLike<FakeReply> {
  readonly call: FakeCall;
  constructor(
    private readonly fake: FakeSupabase,
    kind: FakeCall['kind'],
    name: string,
    extra: Partial<FakeCall> = {},
  ) {
    this.call = { route: `${kind}:${name}`, kind, name, filters: [], order: [], ...extra };
  }
  select(columns = '*', options?: Record<string, unknown>) {
    if (this.call.kind === 'select') {
      this.call.columns = columns;
      this.call.options = options;
    } else this.call.returning = columns;
    return this;
  }
  insert(values: unknown) {
    return this.switch('insert', values);
  }
  update(values: unknown) {
    return this.switch('update', values);
  }
  upsert(values: unknown, options?: Record<string, unknown>) {
    this.call.options = options;
    return this.switch('upsert', values);
  }
  delete() {
    return this.switch('delete', undefined);
  }
  private switch(kind: FakeCall['kind'], values: unknown) {
    this.call.kind = kind;
    this.call.route = `${kind}:${this.call.name}`;
    this.call.values = values;
    return this;
  }
  private filter(op: string, column: string, value: unknown) {
    this.call.filters.push([op, column, value]);
    return this;
  }
  eq(c: string, v: unknown) {
    return this.filter('eq', c, v);
  }
  neq(c: string, v: unknown) {
    return this.filter('neq', c, v);
  }
  gte(c: string, v: unknown) {
    return this.filter('gte', c, v);
  }
  in(c: string, v: unknown) {
    return this.filter('in', c, v);
  }
  ilike(c: string, v: unknown) {
    return this.filter('ilike', c, v);
  }
  not(c: string, op: string, v: unknown) {
    return this.filter(`not.${op}`, c, v);
  }
  or(expr: string) {
    return this.filter('or', '', expr);
  }
  order(column: string, options: { ascending?: boolean } = {}) {
    this.call.order.push([column, options.ascending ?? true]);
    return this;
  }
  range(from: number, to: number) {
    this.call.range = [from, to];
    return this;
  }
  limit(n: number) {
    this.call.limit = n;
    return this;
  }
  single() {
    this.call.single = 'single';
    return this;
  }
  maybeSingle() {
    this.call.single = 'maybe';
    return this;
  }
  then<A = FakeReply, B = never>(onfulfilled?: ((value: FakeReply) => A | PromiseLike<A>) | null, onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return this.fake.answer(this.call).then(onfulfilled, onrejected);
  }
}

export class FakeSupabase {
  readonly calls: FakeCall[] = [];
  readonly routes: Map<string, FakeRoute>;
  user: FakeUser | null;
  private readonly authReplies: FakeAuthOptions['replies'];
  private readonly listeners = new Set<(event: string, session: unknown) => void>();

  constructor(routes: Record<string, FakeRoute> = {}, auth: FakeAuthOptions = {}) {
    this.routes = new Map(Object.entries(routes));
    this.user = auth.user === undefined ? { id: 'user-1', email: 'player@example.com', user_metadata: { username: 'Merlin' } } : auth.user;
    this.authReplies = auth.replies ?? {};
  }

  /** Adds or replaces routes. */
  on(routes: Record<string, FakeRoute>): this {
    for (const [k, v] of Object.entries(routes)) this.routes.set(k, v);
    return this;
  }

  callsTo(route: string): FakeCall[] {
    return this.calls.filter((c) => c.route === route);
  }

  /** Routes called, in order. */
  get trace(): string[] {
    return this.calls.map((c) => c.route);
  }

  async answer(call: FakeCall): Promise<FakeReply> {
    this.calls.push(call);
    const route = this.routes.get(call.route);
    let reply: FakeReply;
    if (route === undefined) reply = call.kind === 'rpc' ? missingFunction(call.name) : { error: { code: 'TEST', message: `no fake route for ${call.route}` } };
    else reply = typeof route === 'function' ? await route(call) : route;
    reply = { data: null, error: null, count: null, ...reply };
    if (!reply.error && call.single) {
      const list = Array.isArray(reply.data) ? reply.data : reply.data === null ? [] : [reply.data];
      if (call.single === 'single' && list.length !== 1) return { data: null, error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }, count: null };
      return { ...reply, data: list[0] ?? null };
    }
    return reply;
  }

  emit(event: string): void {
    const s = this.user ? session(this.user) : null;
    for (const l of [...this.listeners]) l(event, s);
  }

  private authReply<T>(name: keyof NonNullable<FakeAuthOptions['replies']>, data: () => T): Promise<{ data: T | null; error: RawError | null }> {
    const reply = this.authReplies?.[name];
    if (reply?.error) return Promise.resolve({ data: null, error: reply.error });
    return Promise.resolve({ data: reply?.data !== undefined ? (reply.data as T) : data(), error: null });
  }

  readonly auth = {
    getSession: () => this.authReply('getSession', () => ({ session: this.user ? session(this.user) : null })),
    onAuthStateChange: (callback: (event: string, session: unknown) => void) => {
      this.listeners.add(callback);
      queueMicrotask(() => callback('INITIAL_SESSION', this.user ? session(this.user) : null));
      return { data: { subscription: { unsubscribe: () => this.listeners.delete(callback) } } };
    },
    signInWithPassword: (credentials: { email: string; password: string }) => {
      this.calls.push({ route: 'auth:signIn', kind: 'rpc', name: 'signIn', args: credentials, filters: [], order: [] });
      return this.authReply('signIn', () => {
        this.user ??= { id: 'user-1', email: credentials.email, user_metadata: {} };
        this.emit('SIGNED_IN');
        return { session: session(this.user), user: session(this.user).user };
      });
    },
    signUp: (input: { email: string; password: string; options?: { data?: Record<string, unknown> } }) => {
      this.calls.push({ route: 'auth:signUp', kind: 'rpc', name: 'signUp', args: input as unknown as Record<string, unknown>, filters: [], order: [] });
      return this.authReply('signUp', () => {
        this.user = { id: 'user-new', email: input.email, user_metadata: input.options?.data ?? {} };
        return { session: session(this.user), user: session(this.user).user };
      });
    },
    updateUser: (attrs: { data?: Record<string, unknown>; password?: string }) => {
      this.calls.push({ route: 'auth:updateUser', kind: 'rpc', name: 'updateUser', args: attrs, filters: [], order: [] });
      return this.authReply('updateUser', () => {
        if (this.user) this.user = { ...this.user, user_metadata: { ...this.user.user_metadata, ...attrs.data } };
        if (attrs.password !== undefined) this.emit('USER_UPDATED');
        return { user: this.user ? session(this.user).user : null };
      });
    },
    resetPasswordForEmail: (email: string, options?: { redirectTo?: string }) => {
      this.calls.push({ route: 'auth:resetPassword', kind: 'rpc', name: 'resetPassword', args: { email, ...options }, filters: [], order: [] });
      return this.authReply('resetPassword', () => ({}));
    },
    refreshSession: () => {
      this.calls.push({ route: 'auth:refresh', kind: 'rpc', name: 'refresh', filters: [], order: [] });
      return this.authReply('refresh', () => ({ session: this.user ? session(this.user) : null, user: null }));
    },
    signOut: (options?: { scope?: string }) => {
      this.calls.push({ route: 'auth:signOut', kind: 'rpc', name: 'signOut', args: options, filters: [], order: [] });
      const reply = this.authReplies?.signOut;
      if (reply?.error) return Promise.resolve({ error: reply.error });
      this.user = null;
      this.emit('SIGNED_OUT');
      return Promise.resolve({ error: null });
    },
    _removeSession: async () => {
      this.calls.push({ route: 'auth:removeSession', kind: 'rpc', name: 'removeSession', filters: [], order: [] });
      this.user = null;
      this.emit('SIGNED_OUT');
    },
  };

  from(table: string) {
    return new Query(this, 'select', table);
  }

  rpc(name: string, args: Record<string, unknown> = {}) {
    return new Query(this, 'rpc', name, { args });
  }

  /** Typed as the real client for the code under test. */
  get client(): SupabaseClient {
    return this as unknown as SupabaseClient;
  }
}
