import type { RouteDef } from '../../app/routeTypes';

export const routes: RouteDef[] = [
  {
    id: 'packs.open',
    path: '/packs/open',
    title: 'Pack Opening',
    backdrop: 'scene',
    load: () => import('./PackOpeningScreen'),
  },
];
