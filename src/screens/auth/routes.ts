import type { RouteDef } from '../../app/routeTypes';

/** Logged-out screens (WP-MENUS-A). Ids are fixed: other packages link to them. */
export const routes: RouteDef[] = [
  { id: 'auth.login', path: '/login', title: 'Log in', access: 'guest', backdrop: 'menu', load: () => import('./LoginScreen') },
  { id: 'auth.register', path: '/register', title: 'Create account', access: 'guest', backdrop: 'menu', load: () => import('./RegisterScreen') },
  // Public: the recovery link signs the player in before the new password is chosen.
  { id: 'auth.reset', path: '/reset-password', title: 'Reset password', access: 'public', backdrop: 'menu', load: () => import('./ResetPasswordScreen') },
];
