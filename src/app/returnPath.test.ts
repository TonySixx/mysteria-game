import { afterEach, describe, expect, it } from 'vitest';
import { RouteTable, setRouteTable } from './router';
import type { RouteDef } from './routeTypes';
import { safeReturnPath } from './returnPath';

const load = () => new Promise<never>(() => undefined);
const ROUTES: RouteDef[] = [
  { id: 'menu.home', path: '/', title: 'Home', access: 'authed', load },
  { id: 'play.online', path: '/play/online', title: 'Play online', access: 'authed', load },
  { id: 'decks.edit', path: '/decks/:deckId', title: 'Deck', load },
  { id: 'auth.login', path: '/login', title: 'Log in', access: 'guest', load },
  { id: 'auth.reset', path: '/reset-password', title: 'Reset', access: 'public', load },
];

afterEach(() => setRouteTable(null));

describe('safeReturnPath (deep link through sign-in, no open redirect)', () => {
  it('accepts a plain path to a signed-in route, decoded once', () => {
    setRouteTable(new RouteTable(ROUTES));
    expect(safeReturnPath('/play/online')).toBe('/play/online');
    expect(safeReturnPath('/decks/42')).toBe('/decks/42');
    expect(safeReturnPath('/play/onlin%65')).toBe('/play/online');
  });

  it.each([
    ['empty', ''],
    ['missing', null],
    ['absolute URL', 'https://evil.example/play/online'],
    ['javascript scheme', 'javascript:alert(1)'],
    ['protocol-relative', '//evil.example/play/online'],
    ['backslash', '/\\evil.example'],
    ['leading backslash', '\\\\evil.example'],
    ['encoded slash', '%2F%2Fevil.example'],
    ['encoded slash inside', '/play%2fonline'],
    ['encoded backslash', '/%5Cevil.example'],
    ['double encoded', '/play/%2566'],
    ['relative path', 'play/online'],
    ['dot segments', '/play/../login'],
    ['query', '/play/online?x=1'],
    ['fragment', '/play/online#x'],
    ['user info', '/@evil.example'],
    ['control character', '/play/online\n'],
    ['tab', '/play/\tonline'],
    ['guest route', '/login'],
    ['public route', '/reset-password'],
    ['unknown path', '/nowhere'],
    ['too long', `/${'a'.repeat(300)}`],
    ['bad encoding', '/%E0%A4%A'],
  ])('refuses %s', (_label, raw) => {
    setRouteTable(new RouteTable(ROUTES));
    expect(safeReturnPath(raw)).toBeNull();
  });
});
