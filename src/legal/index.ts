/**
 * WP-LEGAL public surface: version constants, links, exact copy and the legal UI components
 * (ARCHITECTURE §10.6). Import from `src/legal`, not from the individual files.
 */
export * from './versions';
export * from './links';
export * from './copy';
export { ConsentCheckbox, type ConsentCheckboxProps } from './ConsentCheckbox';
export { useConsentField, type ConsentField } from './useConsentField';
export { LegalFooter, type LegalFooterProps } from './LegalFooter';
export { LegalLinks, type LegalLinksProps } from './LegalLinks';
// The connected gate for the app shell is `src/screens/legal/LegalGate.tsx` (it needs src/data).
export { LegalGateView, type LegalGateViewProps } from './LegalGateView';
export { LegalAcceptancePrompt, type LegalAcceptancePromptProps } from './LegalAcceptancePrompt';
export { PrivacyNotice, type PrivacyNoticeProps } from './PrivacyNotice';
