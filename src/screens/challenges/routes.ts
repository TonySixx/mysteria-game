import type { RouteDef } from '../../app/routeTypes';

export const routes: RouteDef[] = [
  { id: 'challenges.home', path: '/challenges', title: 'Challenges', backdrop: 'menu', load: () => import('./ChallengesScreen') },
];
