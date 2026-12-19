import type { RouteDef } from '../../app/routeTypes';

export const routes: RouteDef[] = [
  { id: 'match.game', path: '/match', title: 'Match', access: 'authed', backdrop: 'scene', load: () => import('./MatchScreen') },
];
