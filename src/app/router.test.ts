import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RouteTable, back, href, navigate, resolveRoute, setRouteTable, useLocation, useNavigationGuard } from './router';
import type { RouteDef } from './routeTypes';

const screen = () => Promise.resolve({ default: () => null });
const defs: RouteDef[] = [
  { id: 'menu.home', path: '/', load: screen },
  { id: 'decks', path: '/decks', load: screen },
  { id: 'decks.new', path: '/decks/new', load: screen },
  { id: 'decks.edit', path: '/decks/:deckId', load: screen },
];

describe('route table', () => {
  const table = new RouteTable(defs);
  it('matches static and parameterised paths, static first', () => {
    expect(table.match('/')?.route.id).toBe('menu.home');
    expect(table.match('/decks/')?.route.id).toBe('decks');
    expect(table.match('/decks/new')?.route.id).toBe('decks.new');
    expect(table.match('/decks/a%20b')).toEqual({ route: defs[3], params: { deckId: 'a b' } });
    expect(table.match('/nope')).toBeNull();
    expect(table.match('/decks/1/2')).toBeNull();
  });
  it('builds encoded paths and rejects missing params', () => {
    expect(table.path('decks.edit', { deckId: 'x/y' })).toBe('/decks/x%2Fy');
    expect(() => table.path('decks.edit')).toThrow();
    expect(() => table.path('nope')).toThrow();
  });
  it('ignores duplicate ids and paths', () => {
    const t = new RouteTable([...defs, { id: 'decks', path: '/other', load: screen }, { id: 'x', path: '/decks', load: screen }]);
    expect(t.all()).toHaveLength(4);
  });
});

describe('navigation', () => {
  afterEach(() => setRouteTable(null));
  it('pushes without carrying the old v2 switch, and goes back to the fallback from an entry page', () => {
    setRouteTable(new RouteTable(defs));
    window.history.replaceState(null, '', '/?v2=1&dev=ui');
    useLocation.setState({ pathname: '/', search: '?v2=1&dev=ui', depth: 0 });
    expect(href('decks.edit', { deckId: '7' })).toBe('/decks/7');
    navigate('decks.edit', { deckId: '7' });
    expect(window.location.pathname).toBe('/decks/7');
    expect(window.location.search).toBe('');
    expect(useLocation.getState().depth).toBe(1);
    expect(resolveRoute('/decks/7', '').params).toEqual({ deckId: '7' });
    useLocation.setState({ depth: 0 });
    back('decks');
    expect(window.location.pathname).toBe('/decks');
  });
});

describe('navigation guard', () => {
  afterEach(() => setRouteTable(null));
  const start = () => {
    setRouteTable(new RouteTable(defs));
    window.history.replaceState({ mysteriaDepth: 0 }, '', '/decks');
    useLocation.setState({ pathname: '/decks', search: '', depth: 0 });
    navigate('decks.edit', { deckId: '7' });
  };

  it('holds navigate() and back() until the screen proceeds; force and when=false pass', () => {
    start();
    let pending: (() => void) | null = null;
    const ask = vi.fn((proceed: () => void) => {
      pending = proceed;
    });
    const { rerender, unmount } = renderHook(({ when }) => useNavigationGuard(when, ask), { initialProps: { when: true } });
    navigate('decks');
    expect(ask).toHaveBeenCalledOnce();
    expect(window.location.pathname).toBe('/decks/7');
    pending!();
    expect(window.location.pathname).toBe('/decks');
    navigate('decks.edit', { deckId: '8' }, { force: true });
    expect(window.location.pathname).toBe('/decks/8');
    rerender({ when: false });
    navigate('decks.edit', { deckId: '9' });
    expect(window.location.pathname).toBe('/decks/9');
    expect(ask).toHaveBeenCalledOnce();
    rerender({ when: true });
    useLocation.setState({ depth: 0 });
    back('menu.home');
    expect(ask).toHaveBeenCalledTimes(2);
    expect(window.location.pathname).toBe('/decks/9');
    unmount();
    back('menu.home');
    expect(window.location.pathname).toBe('/');
  });

  it('puts the entry back when the browser goes back, and leaves once the screen proceeds', async () => {
    start();
    let pending: (() => void) | null = null;
    const ask = vi.fn((proceed: () => void) => {
      pending = proceed;
    });
    const { unmount } = renderHook(() => useNavigationGuard(true, ask));
    window.history.back();
    await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
    expect(window.location.pathname).toBe('/decks/7');
    expect(useLocation.getState().pathname).toBe('/decks/7');
    pending!();
    await vi.waitFor(() => expect(window.location.pathname).toBe('/decks'));
    expect(useLocation.getState().pathname).toBe('/decks');
    expect(ask).toHaveBeenCalledOnce();
    unmount();
  });

  it('asks the browser to confirm closing the tab while on', () => {
    const { rerender, unmount } = renderHook(({ when }) => useNavigationGuard(when, () => undefined), { initialProps: { when: true } });
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    rerender({ when: false });
    const calm = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(calm);
    expect(calm.defaultPrevented).toBe(false);
    unmount();
  });
});
