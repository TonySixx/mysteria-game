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
// The connected gate (`./LegalGate`, uses src/data) is imported by the app shell directly, so this
// barrel stays free of the data layer.
export { LegalGateView, type LegalGateViewProps } from './LegalGateView';
export { LegalAcceptancePrompt, type LegalAcceptancePromptProps } from './LegalAcceptancePrompt';
export { PrivacyNotice, type PrivacyNoticeProps } from './PrivacyNotice';
export { LegalDocument, type LegalDocumentProps } from './LegalDocument';
export { parseMarkdown, openItems, documentVersion, documentTitle, type Block, type Inline } from './markdown';
