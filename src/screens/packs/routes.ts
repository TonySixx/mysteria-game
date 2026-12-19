import type { RouteDef } from '../../app/routeTypes';

export const routes: RouteDef[] = [
  {
    id: 'packs.open',
    path: '/packs/open',
    title: 'Pack Opening',
    // A menu route on purpose: the 3D stage goes into the shared canvas via useShellScene, the painted sanctum shows while it loads, and a WebGL failure falls back to the screen's own 2D reveal instead of the shell's "3D unavailable" cover.
    backdrop: 'menu',
    load: () => import('./PackOpeningScreen'),
  },
];
