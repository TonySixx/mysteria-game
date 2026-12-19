import { act, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setServices, type Services } from '../data';
import type { Session, SessionEvent } from '../data/types';
import { RouteView } from './RouteView';
import { navigate, RouteTable, setRouteTable, useLocation, useRoute } from './router';
import type { RouteDef } from './routeTypes';

const page = (name: string) => () => Promise.resolve({ default: () => <p>{name}</p> });
const ROUTES: RouteDef[] = [
  { id: 'menu.home', path: '/', title: 'Home', access: 'authed', load: page('home') },
  { id: 'play.online', path: '/play/online', title: 'Play online', access: 'authed', load: page('online') },
  { id: 'auth.login', path: '/login', title: 'Log in', access: 'guest', load: page('login') },
];

const SESSION: Session = { userId: 'u1', email: 'a@example.test', username: 'Lumen', accessToken: 't', expiresAt: null, acceptedTermsVersion: '1.0', privacyVersionSeen: '1.0' };

function signedOutServices() {
  const listeners = new Set<(session: Session | null, event: SessionEvent) => void>();
  let session: Session | null = null;
  const auth = {
    getSession: () => Promise.resolve(session),
    onSessionChange: (listener: (session: Session | null, event: SessionEvent) => void) => {
      listeners.add(listener);
      queueMicrotask(() => listener(session, 'initial'));
      return () => listeners.delete(listener);
    },
  };
  setServices({ auth } as unknown as Services);
  return () => {
    session = SESSION;
    for (const listener of [...listeners]) listener(session, 'signedIn');
  };
}

function Host() {
  return <RouteView current={useRoute()} homeFallback={() => null} />;
}

const location = () => useLocation.getState();

afterEach(() => {
  setServices(null);
  setRouteTable(null);
});

describe('deep link through sign-in (review M1)', () => {
  it('sends a signed-out visitor to log in with next, and back to the deep link after sign-in', async () => {
    setRouteTable(new RouteTable(ROUTES));
    const signIn = signedOutServices();
    navigate('/play/online');
    render(<Host />);
    await waitFor(() => expect(location().pathname).toBe('/login'));
    expect(new URLSearchParams(location().search).get('next')).toBe('/play/online');
    act(() => signIn());
    await waitFor(() => expect(location().pathname).toBe('/play/online'));
  });

  it.each(['https://evil.example/', '//evil.example', '/%2F%2Fevil.example', '/login'])('ignores next=%s and opens home', async (next) => {
    setRouteTable(new RouteTable(ROUTES));
    const signIn = signedOutServices();
    navigate('/login', undefined, { query: new URLSearchParams({ next }) });
    render(<Host />);
    await act(async () => {
      await Promise.resolve();
    });
    act(() => signIn());
    await waitFor(() => expect(location().pathname).toBe('/'));
  });
});
