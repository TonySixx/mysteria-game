import type { RouteDef } from '../../app/routeTypes';

/** Starting games (WP-MENUS-A). Both need a signed-in player and the game server. */
export const routes: RouteDef[] = [
  { id: 'play.ai', path: '/play/ai', title: 'Play vs AI', access: 'authed', backdrop: 'menu', load: () => import('./PlayAIScreen') },
  { id: 'play.online', path: '/play/online', title: 'Play Online', access: 'authed', backdrop: 'menu', load: () => import('./PlayOnlineScreen') },
];
