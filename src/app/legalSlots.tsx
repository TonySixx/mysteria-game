import { lazy, Suspense, type ComponentType } from 'react';
import styles from './legalSlots.module.css';

/**
 * WP-LEGAL components, discovered so the shell needs no edit when they land:
 *   src/legal/LegalFooter.tsx  → `export function LegalFooter()` (ScreenFrame footer slot)
 *                                and `export function LegalLinks()` (settings Legal section)
 *   src/legal/LegalGate.tsx    → `export function LegalGate()`    (mounted while signed in)
 * Until then a stub footer links /privacy and /terms (vercel.json serves the static pages).
 */
type FooterModule = { LegalFooter: ComponentType; LegalLinks?: ComponentType };
type GateModule = { LegalGate: ComponentType };

const footerLoader = Object.values(import.meta.glob<FooterModule>('../legal/LegalFooter.tsx'))[0];
const gateLoader = Object.values(import.meta.glob<GateModule>('../legal/LegalGate.tsx'))[0];

const LazyFooter = footerLoader ? lazy(() => footerLoader().then((m) => ({ default: m.LegalFooter }))) : null;
const LazyLinks = footerLoader
  ? lazy(() => footerLoader().then((m) => ({ default: m.LegalLinks ?? StubLinks })))
  : null;
const LazyGate = gateLoader ? lazy(() => gateLoader().then((m) => ({ default: m.LegalGate }))) : null;

function StubFooter() {
  return (
    <nav className={styles.footer} aria-label="Legal">
      <a href="/privacy">Privacy Policy</a>
      <span aria-hidden="true">·</span>
      <a href="/terms">Terms of Service</a>
    </nav>
  );
}

function StubLinks() {
  return (
    <nav className={styles.links} aria-label="Legal">
      <a href="/privacy">Privacy Policy</a>
      <a href="/terms">Terms of Service</a>
    </nav>
  );
}

/** Legal links for the settings screen's Legal section (WP-LEGAL `LegalLinks`). */
export function ShellLegalLinks() {
  if (!LazyLinks) return <StubLinks />;
  return (
    <Suspense fallback={<StubLinks />}>
      <LazyLinks />
    </Suspense>
  );
}

export function ShellLegalFooter() {
  if (!LazyFooter) return <StubFooter />;
  return (
    <Suspense fallback={<StubFooter />}>
      <LazyFooter />
    </Suspense>
  );
}

export function ShellLegalGate() {
  if (!LazyGate) return null;
  return (
    <Suspense fallback={null}>
      <LazyGate />
    </Suspense>
  );
}
