import type { RouteDef } from '../../app/routeTypes';

export const routes: RouteDef[] = [
  { id: 'cosmetics.cardBacks', path: '/card-backs', title: 'Card backs', backdrop: 'menu', load: () => import('./CardBacksScreen') },
];
