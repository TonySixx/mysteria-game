/**
 * In-app legal viewers (WP-LEGAL). Collected by the app router from `src/screens/<area>/routes.ts`
 * (`routes: RouteDef[]`, ARCHITECTURE §2.2). The static pages stay at `/privacy` and `/terms`
 * (vercel.json rewrites to `public/legal/*.html`) for logged-out visitors and new tabs; these
 * routes show the same documents inside the app.
 */
export const routes = [
  { id: 'legal.privacy', path: '/legal/privacy', title: 'Privacy Policy', access: 'public', backdrop: 'plain', load: () => import('./PrivacyPolicyScreen') },
  { id: 'legal.terms', path: '/legal/terms', title: 'Terms of Service', access: 'public', backdrop: 'plain', load: () => import('./TermsOfServiceScreen') },
] as const;
