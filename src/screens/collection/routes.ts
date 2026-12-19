import type { RouteDef } from '../../app/routeTypes';

export const routes: RouteDef[] = [{ id: 'collection.home', path: '/collection', title: 'Collection', load: () => import('./CollectionScreen') }];
