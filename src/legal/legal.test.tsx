import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import consentDoc from '../../docs/legal/registration-consent.md?raw';
import { ConsentCheckbox } from './ConsentCheckbox';
import {
  CONSENT_ERROR,
  CONSENT_LABEL,
  FOOTER_LABELS,
  NEW_TAB_HINT,
  PRIVACY_NOTICE,
  PRIVACY_UPDATED_LINK,
  PRIVACY_UPDATED_OK,
  PRIVACY_UPDATED_TEXT,
  PROMPT_ACCEPT_LABEL,
  PROMPT_BODY_INTRODUCTION,
  PROMPT_LOGOUT_LABEL,
  PROMPT_SMALL_PRINT,
  PROMPT_TITLE,
  REGISTER_SUBMIT_LABEL,
  promptBodyUpdate,
  sentenceText,
} from './copy';
import { LegalFooter } from './LegalFooter';
import { LegalGateView } from './LegalGateView';
import { CONTACT_MAILTO, LEGAL_PAGE_PATHS } from './links';
import { useConsentField } from './useConsentField';
import { CONTACT_EMAIL, PRIVACY_VERSION, TERMS_VERSION, legalStatus } from './versions';

/** Accessible name of a new-tab link (testing-library trims the hidden hint's leading space). */
const newTab = (label: string) => new RegExp(`^${label}\\s*\\(opens in a new tab\\)$`);

/** Copy cells of the `| Item | Copy |` tables in registration-consent.md, by item name. */
function copyTable(): Map<string, string> {
  const rows = new Map<string, string>();
  for (const line of consentDoc.split('\n')) {
    const m = /^\| ([^|]+?) \| `([^`]+)`/.exec(line);
    if (m && !rows.has(m[1])) rows.set(m[1], m[2]);
  }
  return rows;
}

describe('legal copy', () => {
  it('matches the exact copy of registration-consent.md', () => {
    const t = copyTable();
    expect(sentenceText(CONSENT_LABEL)).toBe(t.get('Checkbox label'));
    expect(sentenceText(PRIVACY_NOTICE)).toBe(t.get('Notice under the checkbox'));
    expect(REGISTER_SUBMIT_LABEL).toBe(t.get('Submit button'));
    expect(CONSENT_ERROR).toBe(t.get('Error if the box is not ticked'));
    expect(NEW_TAB_HINT).toBe(t.get('Screen-reader text appended to each link'));
    expect(PROMPT_TITLE).toBe(t.get('Title'));
    expect(PROMPT_BODY_INTRODUCTION).toBe(t.get('Body (first introduction, 2.0 launch)'));
    expect(promptBodyUpdate('{TERMS_VERSION}')).toBe(t.get('Body (later Terms update)'));
    expect(PROMPT_ACCEPT_LABEL).toBe(t.get('Primary button'));
    expect(PROMPT_LOGOUT_LABEL).toBe(t.get('Secondary button'));
    expect(PROMPT_SMALL_PRINT).toBe(t.get('Small print'));
    expect(consentDoc).toContain(`Show a dismissible notice once: \`${PRIVACY_UPDATED_TEXT}\` with the link \`${PRIVACY_UPDATED_LINK}\` and an \`${PRIVACY_UPDATED_OK}\` button`);
    expect(consentDoc).toContain(`\`${FOOTER_LABELS.privacy}\` · \`${FOOTER_LABELS.terms}\` · \`${FOOTER_LABELS.contact}\``);
    expect(consentDoc).toContain(`\`Contact\` is \`${CONTACT_MAILTO}\``);
  });

  it('derives the gate state from the session', () => {
    expect(legalStatus({ acceptedTermsVersion: null, privacyVersionSeen: null })).toEqual({ termsAccepted: false, promptVariant: 'introduction', privacyNoticeDue: false, termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION });
    expect(legalStatus({ acceptedTermsVersion: '0.9', privacyVersionSeen: PRIVACY_VERSION })).toMatchObject({ termsAccepted: false, promptVariant: 'update' });
    expect(legalStatus({ acceptedTermsVersion: TERMS_VERSION, privacyVersionSeen: '0.9' })).toMatchObject({ termsAccepted: true, privacyNoticeDue: true });
    expect(legalStatus({ acceptedTermsVersion: TERMS_VERSION, privacyVersionSeen: PRIVACY_VERSION })).toMatchObject({ termsAccepted: true, privacyNoticeDue: false });
    // With the server record only the server's verdict and versions count (M3).
    const server = { needsAcceptance: false, termsVersion: '2.0', privacyVersion: '2.1', acceptedBefore: true };
    expect(legalStatus({ acceptedTermsVersion: null, privacyVersionSeen: '2.1', server })).toEqual({ termsAccepted: true, promptVariant: 'update', privacyNoticeDue: false, termsVersion: '2.0', privacyVersion: '2.1' });
    expect(legalStatus({ acceptedTermsVersion: TERMS_VERSION, privacyVersionSeen: PRIVACY_VERSION, server: { ...server, needsAcceptance: true, acceptedBefore: false } })).toMatchObject({ termsAccepted: false, promptVariant: 'introduction' });
  });
});

function RegisterLikeForm({ onSubmit }: { onSubmit: (consent: unknown) => void }) {
  const field = useConsentField();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const consent = field.validate();
        if (consent) onSubmit(consent);
      }}
    >
      <ConsentCheckbox {...field.props} />
      <button type="submit">{REGISTER_SUBMIT_LABEL}</button>
    </form>
  );
}

describe('ConsentCheckbox', () => {
  it('starts unticked, keeps submit enabled and shows an accessible error instead of submitting', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<RegisterLikeForm onSubmit={onSubmit} />);
    const box = screen.getByRole('checkbox', { name: /^I am at least 15 years old and I accept the Terms of Service\s*\(opens in a new tab\)\.$/ });
    expect(box).not.toBeChecked();
    const submit = screen.getByRole('button', { name: REGISTER_SUBMIT_LABEL });
    expect(submit).toBeEnabled();

    await user.click(submit);
    expect(onSubmit).not.toHaveBeenCalled();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(CONSENT_ERROR);
    expect(box).toHaveAttribute('aria-invalid', 'true');
    expect(box.getAttribute('aria-describedby')).toBe(alert.id);
    expect(box).toHaveFocus();

    await user.click(box);
    expect(box).toBeChecked();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(box).not.toHaveAttribute('aria-invalid');

    await user.click(submit);
    expect(onSubmit).toHaveBeenCalledWith({ termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION, ageConfirmed: true });
  });

  it('links open the documents in a new tab and clicking a link does not toggle the box', () => {
    render(<RegisterLikeForm onSubmit={() => undefined} />);
    const terms = screen.getByRole('link', { name: newTab('Terms of Service') });
    const privacy = screen.getByRole('link', { name: newTab('Privacy Policy') });
    expect(terms).toHaveAttribute('href', LEGAL_PAGE_PATHS.terms);
    expect(privacy).toHaveAttribute('href', LEGAL_PAGE_PATHS.privacy);
    for (const link of [terms, privacy]) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link.getAttribute('rel')).toContain('noopener');
    }
    terms.addEventListener('click', (e) => e.preventDefault()); // jsdom has no navigation
    fireEvent.click(terms);
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    fireEvent.click(screen.getByText(/I am at least 15 years old/));
    expect(screen.getByRole('checkbox')).toBeChecked();
  });
});

describe('LegalFooter', () => {
  it('shows Privacy Policy · Terms of Service · Contact and the copyright', () => {
    render(<LegalFooter />);
    const nav = screen.getByRole('navigation', { name: 'Legal' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual([`Privacy Policy${NEW_TAB_HINT}`, `Terms of Service${NEW_TAB_HINT}`, 'Contact']);
    expect(links[2]).toHaveAttribute('href', `mailto:${CONTACT_EMAIL}?subject=Mysteria`);
    expect(screen.getByRole('contentinfo')).toHaveTextContent('© 2026 Antonín Fiala');
  });

  it('can open documents in the app while keeping real hrefs', () => {
    const onOpen = vi.fn();
    render(<LegalFooter onOpenDocument={onOpen} />);
    const terms = screen.getByRole('link', { name: newTab('Terms of Service') });
    expect(fireEvent.click(terms)).toBe(false); // default prevented
    expect(onOpen).toHaveBeenCalledWith('terms');
  });
});

describe('LegalGate', () => {
  const handlers = () => ({ onAccept: vi.fn(async () => undefined), onPrivacySeen: vi.fn(), onSignOut: vi.fn() });

  it('blocks the menu with the introduction prompt for accounts that never accepted', async () => {
    const user = userEvent.setup();
    const h = handlers();
    render(
      <LegalGateView session={{ acceptedTermsVersion: null, privacyVersionSeen: null }} {...h}>
        <button type="button">Play</button>
      </LegalGateView>,
    );
    const dialog = screen.getByRole('dialog', { name: PROMPT_TITLE });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveTextContent(PROMPT_BODY_INTRODUCTION);
    expect(screen.getByRole('heading', { name: PROMPT_TITLE })).toHaveFocus();
    expect(screen.getByText('Play').closest('[inert]')).not.toBeNull();

    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: PROMPT_ACCEPT_LABEL }));
    expect(h.onAccept).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(CONSENT_ERROR);

    await user.click(screen.getByRole('button', { name: PROMPT_LOGOUT_LABEL }));
    expect(h.onSignOut).toHaveBeenCalled();

    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: PROMPT_ACCEPT_LABEL }));
    expect(h.onAccept).toHaveBeenCalledWith({ termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION, ageConfirmed: true });
    // Closes at once; the menu is usable again.
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Play').closest('[inert]')).toBeNull();
  });

  it('without children, makes the rest of the page inert while open', async () => {
    const outside = document.createElement('main');
    outside.textContent = 'menu';
    document.body.append(outside);
    const user = userEvent.setup();
    const h = handlers();
    render(<LegalGateView session={{ acceptedTermsVersion: null, privacyVersionSeen: null }} {...h} />);
    expect(outside.inert).toBe(true);
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: PROMPT_ACCEPT_LABEL }));
    expect(outside.inert).toBe(false);
    outside.remove();
  });

  it('keeps the prompt open and shows the error when saving fails', async () => {
    const user = userEvent.setup();
    const h = { ...handlers(), onAccept: vi.fn(async () => Promise.reject(new Error("Can't reach the server."))) };
    render(
      <LegalGateView session={{ acceptedTermsVersion: '0.9', privacyVersionSeen: '0.9' }} {...h}>
        <p>menu</p>
      </LegalGateView>,
    );
    expect(screen.getByRole('dialog')).toHaveTextContent(promptBodyUpdate(TERMS_VERSION));
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: PROMPT_ACCEPT_LABEL }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server.");
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('keeps Tab focus inside the prompt', async () => {
    const user = userEvent.setup();
    render(
      <LegalGateView session={{ acceptedTermsVersion: null, privacyVersionSeen: null }} {...handlers()}>
        <button type="button">Outside</button>
      </LegalGateView>,
    );
    const dialog = screen.getByRole('dialog');
    for (let i = 0; i < 12; i += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
  });

  it('Tab from the last control wraps to the first one, Shift+Tab back to the last', async () => {
    const user = userEvent.setup();
    render(<LegalGateView session={{ acceptedTermsVersion: null, privacyVersionSeen: null }} {...handlers()} />);
    const dialog = screen.getByRole('dialog');
    const controls = [...dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled])')];
    const first = controls[0];
    const last = controls[controls.length - 1];
    last.focus();
    await user.tab();
    expect(document.activeElement).toBe(first);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(last);
  });

  it('with the server record, the server decides and its versions are shown and accepted (M3)', async () => {
    const user = userEvent.setup();
    const h = handlers();
    // The server considers 1.1 accepted while this build says 1.0: no prompt.
    const { unmount } = render(<LegalGateView session={{ acceptedTermsVersion: '1.1', privacyVersionSeen: '1.0', server: { needsAcceptance: false, termsVersion: '1.1', privacyVersion: PRIVACY_VERSION, acceptedBefore: true } }} {...h} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    unmount();
    // The server asks for 1.2: the prompt names 1.2 and accepts 1.2.
    render(<LegalGateView session={{ acceptedTermsVersion: '1.1', privacyVersionSeen: '1.0', server: { needsAcceptance: true, termsVersion: '1.2', privacyVersion: '1.3', acceptedBefore: true } }} {...h} />);
    expect(screen.getByRole('dialog')).toHaveTextContent(promptBodyUpdate('1.2'));
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: PROMPT_ACCEPT_LABEL }));
    expect(h.onAccept).toHaveBeenCalledWith({ termsVersion: '1.2', privacyVersion: '1.3', ageConfirmed: true });
  });

  it('shows the menu with a one-time privacy notice when only the policy changed', async () => {
    const user = userEvent.setup();
    const h = handlers();
    render(
      <LegalGateView session={{ acceptedTermsVersion: TERMS_VERSION, privacyVersionSeen: '0.9' }} {...h}>
        <button type="button">Play</button>
      </LegalGateView>,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Play').closest('[inert]')).toBeNull();
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent(PRIVACY_UPDATED_TEXT);
    expect(within(notice).getByRole('link', { name: newTab(PRIVACY_UPDATED_LINK) })).toHaveAttribute('href', LEGAL_PAGE_PATHS.privacy);
    await act(async () => {
      await user.click(within(notice).getByRole('button', { name: PRIVACY_UPDATED_OK }));
    });
    expect(h.onPrivacySeen).toHaveBeenCalledWith(PRIVACY_VERSION);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('renders only the children when everything is accepted and seen', () => {
    render(
      <LegalGateView session={{ acceptedTermsVersion: TERMS_VERSION, privacyVersionSeen: PRIVACY_VERSION }} {...handlers()}>
        <p>menu</p>
      </LegalGateView>,
    );
    expect(screen.getByText('menu')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });
});
