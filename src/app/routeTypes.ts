import type { ComponentType } from 'react';

/**
 * Route contract (ARCHITECTURE §3 registries): each screen area exports
 * `routes: RouteDef[]` from `src/screens/<area>/routes.ts`; `app/router.ts` collects them with
 * import.meta.glob. Keep routes.ts light: `load` lazy-imports the screen module.
 *
 *   export const routes: RouteDef[] = [
 *     { id: 'decks', path: '/decks', title: 'Decks', load: () => import('./DeckListScreen') },
 *     { id: 'decks.edit', path: '/decks/:deckId', title: 'Edit deck', load: () => import('./DeckBuilderScreen') },
 *   ];
 */
export interface RouteComponentProps {
  /** Path parameters (`/decks/:deckId` → `{ deckId }`), URL-decoded. */
  params: Readonly<Record<string, string>>;
  /** Query string of the current URL. */
  query: URLSearchParams;
}

export type RouteAccess =
  /** Anyone (legal pages, settings). */
  | 'public'
  /** Signed-in players only; others go to `auth.login` (default). */
  | 'authed'
  /** Signed-out only (login, register); signed-in players go to `menu.home`. */
  | 'guest';

export type RouteBackdrop =
  /** Painted menu sanctum, replaced by the 3D menu backdrop once loaded (default). */
  | 'menu'
  /** Calm dark gradient (long lists, forms). */
  | 'plain'
  /** Nothing: the screen draws its own 3D scene through `useShellScene` (match, pack opening). */
  | 'scene';

export interface RouteDef {
  /** Dotted, unique: 'menu.home', 'decks.edit'. */
  id: string;
  /** '/decks/:deckId'. Static segments, `:param` segments, no wildcards. */
  path: string;
  /** Lazy screen module with a default export. */
  load: () => Promise<{ default: ComponentType<RouteComponentProps> }>;
  access?: RouteAccess;
  backdrop?: RouteBackdrop;
  /** Document title ("<title> · Mysteria"). */
  title?: string;
}
