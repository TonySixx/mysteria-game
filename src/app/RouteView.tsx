import { createElement, lazy, Suspense, useEffect, useRef, type ComponentType, type LazyExoticComponent } from 'react';
import { Button } from '../ui/components/Button';
import { LoadingScreen, StatusScreen } from '../ui/components/StatusScreen';
import { ErrorBoundary } from './ErrorBoundary';
import { RETURN_PARAM, safeReturnPath } from './returnPath';
import { navigate, routeTable, type CurrentRoute } from './router';
import type { RouteComponentProps, RouteDef } from './routeTypes';
import { useSession } from '../data/react/hooks';

const screens = new Map<string, LazyExoticComponent<ComponentType<RouteComponentProps>>>();

function screenOf(route: RouteDef) {
  let screen = screens.get(route.id);
  if (!screen) {
    screen = lazy(route.load);
    screens.set(route.id, screen);
  }
  return screen;
}

function Redirect({ to, query }: { to: string; query?: string }) {
  useEffect(() => {
    navigate(to, undefined, { replace: true, query });
  }, [to, query]);
  return <LoadingScreen overlay />;
}

function NotFound() {
  return (
    <StatusScreen
      title="Lost in the void"
      message="This page does not exist."
      actions={
        <Button variant="cta" size="sm" onClick={() => navigate('/', undefined, { replace: true })}>
          Main menu
        </Button>
      }
    />
  );
}

export interface RouteViewProps {
  current: CurrentRoute;
  /** Shown at '/' while no `menu.home` route is registered. */
  homeFallback: ComponentType;
}

/**
 * Renders the matched route's lazy screen with access rules applied, a per-route error
 * boundary, document title, and focus moved to the new screen's `<main>` after navigation.
 */
export function RouteView({ current, homeFallback: HomeFallback }: RouteViewProps) {
  const { ready, session } = useSession();
  const status = !ready ? 'unknown' : session ? 'signedIn' : 'signedOut';
  const { route } = current;
  const first = useRef(true);

  useEffect(() => {
    document.title = route?.title ? `${route.title} · Mysteria` : 'Mysteria';
    if (first.current) {
      first.current = false;
      return;
    }
    const id = requestAnimationFrame(() => document.getElementById('v2-main')?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(id);
  }, [route, current.pathname]);

  if (!route) return current.pathname === '/' ? <HomeFallback /> : <NotFound />;

  const access = route.access ?? 'authed';
  if (access !== 'public') {
    if (status === 'unknown') return <LoadingScreen overlay label="Opening the sanctum…" />;
    // Deep links survive sign-in: the login screen gets `?next=<path>` and, once signed in, the
    // guest redirect follows it when `safeReturnPath` accepts it (WP-MENUS-A, review M1).
    if (access === 'authed' && status === 'signedOut' && routeTable().has('auth.login')) {
      const query = current.pathname !== '/' ? new URLSearchParams({ [RETURN_PARAM]: current.pathname }).toString() : undefined;
      return <Redirect to="auth.login" query={query} />;
    }
    if (access === 'guest' && status === 'signedIn' && routeTable().has('menu.home')) return <Redirect to={safeReturnPath(current.query.get(RETURN_PARAM)) ?? 'menu.home'} />;
  }

  // Lazy screen components are cached per route id (screenOf), so identity is stable.
  return (
    <ErrorBoundary key={route.id} scope={route.id}>
      <Suspense fallback={<LoadingScreen overlay />}>
        {createElement(screenOf(route), { params: current.params, query: current.query })}
      </Suspense>
    </ErrorBoundary>
  );
}
