import { routeTable } from '../../app/router';
import { ROUTES } from '../menu/nav';

/** Starts loading the match screen's code while the player waits for an opponent. */
export function preloadMatch(): void {
  routeTable()
    .get(ROUTES.match)
    ?.load()
    .catch(() => undefined);
}
