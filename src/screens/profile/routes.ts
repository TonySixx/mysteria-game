import type { RouteDef } from '../../app/routeTypes';

export const routes: RouteDef[] = [
  { id: 'profile.home', path: '/profile', title: 'Profile', backdrop: 'menu', load: () => import('./ProfileScreen') },
  { id: 'profile.heroes', path: '/profile/heroes', title: 'Choose your hero', backdrop: 'menu', load: () => import('./HeroesScreen') },
];
