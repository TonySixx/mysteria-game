import type { RouteDef } from '../../app/routeTypes';

export const routes: RouteDef[] = [
  { id: 'leaderboard.home', path: '/leaderboard', title: 'Leaderboard', backdrop: 'menu', load: () => import('./LeaderboardScreen') },
];
