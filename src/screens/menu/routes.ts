import type { RouteDef } from '../../app/routeTypes';

/** The home menu (WP-MENUS-A). */
export const routes: RouteDef[] = [{ id: 'menu.home', path: '/', title: 'Main menu', access: 'authed', backdrop: 'menu', load: () => import('./HomeScreen') }];
