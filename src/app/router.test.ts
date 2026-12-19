import { afterEach, describe, expect, it } from 'vitest';
import { RouteTable, back, navigate, resolveRoute, setRouteTable, useLocation } from './router';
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
  it('pushes, keeps the v2 switch, and goes back to the fallback from an entry page', () => {
    setRouteTable(new RouteTable(defs));
    window.history.replaceState(null, '', '/?v2=1&dev=ui');
    useLocation.setState({ pathname: '/', search: '?v2=1&dev=ui', depth: 0 });
    navigate('decks.edit', { deckId: '7' });
    expect(window.location.pathname).toBe('/decks/7');
    expect(window.location.search).toBe('?v2=1');
    expect(useLocation.getState().depth).toBe(1);
    expect(resolveRoute('/decks/7', '').params).toEqual({ deckId: '7' });
    useLocation.setState({ depth: 0 });
    back('decks');
    expect(window.location.pathname).toBe('/decks');
  });
});
