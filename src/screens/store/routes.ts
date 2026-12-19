import type { RouteDef } from '../../app/routeTypes';

export const routes: RouteDef[] = [{ id: 'store.home', path: '/store', title: 'Card Store', backdrop: 'menu', load: () => import('./StoreScreen') }];
