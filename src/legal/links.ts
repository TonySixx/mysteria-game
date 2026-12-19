import { CONTACT_EMAIL } from './versions';

export type LegalDocumentId = 'privacy' | 'terms';

/**
 * The static pages built by `tools/legal/build-legal.mjs` into `public/legal/`. They work logged
 * out, without JavaScript and without the 3D bundle, in dev (Vite serves `public/`) and in
 * production (Vercel's filesystem route). Links in the app point here.
 */
export const LEGAL_PAGE_PATHS: Readonly<Record<LegalDocumentId, string>> = {
  privacy: '/legal/privacy-policy.html',
  terms: '/legal/terms-of-service.html',
};

/**
 * Short public aliases (`vercel.json` rewrites, LEGAL-NOTES §6) for sharing and for the store
 * listing. Not used for in-app links: the dev server does not know the rewrites.
 */
export const LEGAL_SHORT_PATHS: Readonly<Record<LegalDocumentId, string>> = {
  privacy: '/privacy',
  terms: '/terms',
};

export const LEGAL_DOCUMENT_TITLES: Readonly<Record<LegalDocumentId, string>> = {
  privacy: 'Privacy Policy',
  terms: 'Terms of Service',
};

/** `Contact` in the footer (registration-consent.md §4). */
export const CONTACT_MAILTO = `mailto:${CONTACT_EMAIL}?subject=Mysteria`;

/** Account deletion requests until the in-game deletion flow exists (ARCHITECTURE §10.6). */
export const ACCOUNT_DELETION_MAILTO = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Mysteria – delete my account')}`;
