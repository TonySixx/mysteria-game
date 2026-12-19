import { useEffect, useLayoutEffect, useRef } from 'react';
import { create } from 'zustand';
import { log } from '../core/log';
import type { RouteDef } from './routeTypes';

export type { RouteAccess, RouteBackdrop, RouteComponentProps, RouteDef } from './routeTypes';

/**
 * Path router of the 2.0 shell. Screens never touch `history` directly:
 *
 *   navigate('decks.edit', { deckId })        go to a route by id
 *   navigate('/settings')                     or by path
 *   back('menu.home')                         previous screen, or the fallback when there is none
 *   href('decks.edit', { deckId })            for <a href> (with `RouteLink`)
 *   useRoute()                                current { route, params, query }
 *
 * Routes come from `src/screens/<area>/routes.ts` (see routeTypes.ts).
 */

interface CompiledRoute {
  def: RouteDef;
  regex: RegExp;
  keys: string[];
}

export interface RouteMatch {
  route: RouteDef;
  params: Record<string, string>;
}

function normalise(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

export function compileRoute(def: RouteDef): CompiledRoute {
  const keys: string[] = [];
  const pattern = normalise(def.path)
    .split('/')
    .map((segment) => {
      if (segment.startsWith(':')) {
        keys.push(segment.slice(1));
        return '([^/]+)';
      }
      return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { def, keys, regex: new RegExp(`^${pattern}$`) };
}

export class RouteTable {
  private readonly compiled: CompiledRoute[];
  private readonly byId = new Map<string, RouteDef>();

  constructor(defs: readonly RouteDef[]) {
    const paths = new Set<string>();
    const unique: RouteDef[] = [];
    for (const def of defs) {
      const path = normalise(def.path);
      if (this.byId.has(def.id) || paths.has(path)) {
        log.error('router', `duplicate route ${def.id} (${def.path}) ignored`);
        continue;
      }
      this.byId.set(def.id, def);
      paths.add(path);
      unique.push(def);
    }
    // Static routes win over parameterised ones at the same depth.
    this.compiled = unique.map(compileRoute).sort((a, b) => a.keys.length - b.keys.length);
  }

  get(id: string): RouteDef | undefined {
    return this.byId.get(id);
  }

  has(id: string): boolean {
    return this.byId.has(id);
  }

  all(): RouteDef[] {
    return [...this.byId.values()];
  }

  match(pathname: string): RouteMatch | null {
    const path = normalise(pathname);
    for (const { def, regex, keys } of this.compiled) {
      const m = regex.exec(path);
      if (!m) continue;
      const params: Record<string, string> = {};
      keys.forEach((key, i) => {
        try {
          params[key] = decodeURIComponent(m[i + 1]);
        } catch {
          params[key] = m[i + 1];
        }
      });
      return { route: def, params };
    }
    return null;
  }

  /** Path of a route with its params filled in (encoded). Throws on a missing param. */
  path(id: string, params: Record<string, string | number> = {}): string {
    const def = this.byId.get(id);
    if (!def) throw new Error(`unknown route ${id}`);
    return normalise(def.path)
      .split('/')
      .map((segment) => {
        if (!segment.startsWith(':')) return segment;
        const value = params[segment.slice(1)];
        if (value === undefined || value === '') throw new Error(`route ${id} needs param ${segment}`);
        return encodeURIComponent(String(value));
      })
      .join('/');
  }
}

type RoutesModule = { routes?: RouteDef[] };

function collectRoutes(): RouteDef[] {
  const modules = import.meta.glob<RoutesModule>('../screens/*/routes.ts', { eager: true });
  return Object.values(modules).flatMap((m) => m.routes ?? []);
}

let table: RouteTable | null = null;

/** The app's route table (built once from the screens' routes.ts files). */
export function routeTable(): RouteTable {
  table ??= new RouteTable(collectRoutes());
  return table;
}

/** Tests replace the table. */
export function setRouteTable(next: RouteTable | null): void {
  table = next;
}

// ---- location ------------------------------------------------------------------------------

interface LocationState {
  pathname: string;
  search: string;
  /** How many app navigations deep we are (0 = entry page); drives `back()`. */
  depth: number;
}

function readLocation(): LocationState {
  if (typeof window === 'undefined') return { pathname: '/', search: '', depth: 0 };
  const state = window.history.state as { mysteriaDepth?: number } | null;
  return { pathname: window.location.pathname, search: window.location.search, depth: state?.mysteriaDepth ?? 0 };
}

export const useLocation = create<LocationState>()(() => readLocation());

// ---- navigation guards (unsaved changes) -------------------------------------------------------

interface Guard {
  when(): boolean;
  onAttempt(proceed: () => void): void;
}

const guards = new Set<Guard>();
/** Browser history moves we started ourselves after a guard said yes. */
let allowedPops = 0;

/** The most recently registered guard that is on, if any. */
function activeGuard(): Guard | null {
  let active: Guard | null = null;
  for (const guard of guards) if (guard.when()) active = guard;
  return active;
}

/** Runs `go` now, or asks the active guard first (`go` runs once the screen calls `proceed`). */
function guarded(go: () => void, force = false): void {
  const guard = force ? null : activeGuard();
  if (!guard) {
    go();
    return;
  }
  let done = false;
  guard.onAttempt(() => {
    if (done) return;
    done = true;
    go();
  });
}

function onPopState() {
  if (allowedPops > 0) {
    allowedPops--;
    useLocation.setState(readLocation());
    return;
  }
  const guard = activeGuard();
  if (!guard) {
    useLocation.setState(readLocation());
    return;
  }
  // The browser already moved: put the screen's entry back, then ask.
  const here = useLocation.getState();
  window.history.pushState({ mysteriaDepth: here.depth }, '', `${here.pathname}${here.search}`);
  let done = false;
  guard.onAttempt(() => {
    if (done) return;
    done = true;
    allowedPops++;
    window.history.back();
  });
}

function onBeforeUnload(event: BeforeUnloadEvent) {
  if (!activeGuard()) return;
  event.preventDefault();
  // older browsers need a return value to show the "leave site?" prompt
  event.returnValue = '';
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', onPopState);
  window.addEventListener('beforeunload', onBeforeUnload);
}

/**
 * Unsaved-changes guard. While `when` is true, `navigate()`, `back()`, the browser's back/forward
 * buttons (the entry is pushed back, then you are asked) and closing or reloading the tab (the
 * browser's own prompt) are held: `onAttempt(proceed)` runs instead, and calling `proceed()`
 * completes the navigation (e.g. after a ConfirmDialog). To leave on purpose while dirty (after
 * saving), pass `{ force: true }` to `navigate`.
 */
export function useNavigationGuard(when: boolean, onAttempt: (proceed: () => void) => void): void {
  const latest = useRef({ when, onAttempt });
  useLayoutEffect(() => {
    latest.current = { when, onAttempt };
  });
  useEffect(() => {
    const guard: Guard = {
      when: () => latest.current.when,
      onAttempt: (proceed) => latest.current.onAttempt(proceed),
    };
    guards.add(guard);
    return () => {
      guards.delete(guard);
    };
  }, []);
}

export interface NavigateOptions {
  replace?: boolean;
  /** Query string to put on the URL (without '?'), e.g. 'tab=heroes'. */
  query?: string | URLSearchParams;
  /** Skip navigation guards (leaving on purpose, e.g. right after saving). */
  force?: boolean;
}

/** Keeps preview/dev switches when moving between screens. */
function keptQuery(): URLSearchParams {
  const current = new URLSearchParams(useLocation.getState().search);
  const kept = new URLSearchParams();
  for (const key of ['v2']) {
    const value = current.get(key);
    if (value !== null) kept.set(key, value);
  }
  return kept;
}

/** Goes to a route id (with params) or an absolute path ('/settings'). */
export function navigate(to: string, params?: Record<string, string | number>, options: NavigateOptions = {}): void {
  let pathname: string;
  try {
    pathname = to.startsWith('/') ? to : routeTable().path(to, params);
  } catch (error) {
    log.error('router', 'navigate failed', error);
    return;
  }
  const query = keptQuery();
  if (options.query) new URLSearchParams(options.query).forEach((v, k) => query.set(k, v));
  const search = query.toString() ? `?${query.toString()}` : '';
  guarded(() => {
    const { depth } = useLocation.getState();
    const nextDepth = options.replace ? depth : depth + 1;
    const url = `${pathname}${search}`;
    if (options.replace) window.history.replaceState({ mysteriaDepth: nextDepth }, '', url);
    else window.history.pushState({ mysteriaDepth: nextDepth }, '', url);
    useLocation.setState({ pathname, search, depth: nextDepth });
  }, options.force);
}

/** Previous screen when the player came from inside the app, else `fallback` (replace). */
export function back(fallback = 'menu.home', options: { force?: boolean } = {}): void {
  guarded(() => {
    if (useLocation.getState().depth > 0) {
      allowedPops++;
      window.history.back();
      return;
    }
    navigate(routeTable().has(fallback) ? fallback : '/', undefined, { replace: true, force: true });
  }, options.force);
}

/** href for links (`RouteLink` handles the click without a reload). */
export function href(id: string, params?: Record<string, string | number>): string {
  const query = keptQuery().toString();
  return `${routeTable().path(id, params)}${query ? `?${query}` : ''}`;
}

export interface CurrentRoute {
  route: RouteDef | null;
  params: Readonly<Record<string, string>>;
  query: URLSearchParams;
  pathname: string;
}

const EMPTY: Readonly<Record<string, string>> = Object.freeze({});
let memo: { pathname: string; search: string; value: CurrentRoute } | null = null;

/** Resolves a location (memoised so React sees stable objects). */
export function resolveRoute(pathname: string, search: string): CurrentRoute {
  if (memo && memo.pathname === pathname && memo.search === search) return memo.value;
  const match = routeTable().match(pathname);
  const value: CurrentRoute = { route: match?.route ?? null, params: match?.params ?? EMPTY, query: new URLSearchParams(search), pathname };
  memo = { pathname, search, value };
  return value;
}

/** The current route, params and query. */
export function useRoute(): CurrentRoute {
  const pathname = useLocation((s) => s.pathname);
  const search = useLocation((s) => s.search);
  return resolveRoute(pathname, search);
}
