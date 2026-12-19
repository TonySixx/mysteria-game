import type { RouteDef } from '../../app/routeTypes';

export const routes: RouteDef[] = [
  { id: 'settings', path: '/settings', title: 'Settings', access: 'public', backdrop: 'menu', load: () => import('./SettingsScreen') },
];
