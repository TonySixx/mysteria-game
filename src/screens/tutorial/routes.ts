import type { RouteDef } from '../../app/routeTypes';

/** The illustrated 7-step guide (WP-MENUS-A). */
export const routes: RouteDef[] = [{ id: 'tutorial.home', path: '/tutorial', title: 'How to play', access: 'authed', backdrop: 'menu', load: () => import('./TutorialScreen') }];
