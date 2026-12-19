import { useCallback, useMemo, useRef, useState, type RefObject } from 'react';
import { currentConsent, type LegalConsentRecord } from './versions';

export interface ConsentField {
  checked: boolean;
  invalid: boolean;
  /**
   * Call on submit. Returns the consent record when the box is ticked; otherwise shows the error,
   * moves focus to the checkbox and returns `null` (do not call Supabase then).
   */
  validate(): LegalConsentRecord | null;
  /** Unticks and clears the error (e.g. after a failed sign-up the box stays as the player left it — do not call this then). */
  reset(): void;
  /** Spread into `<ConsentCheckbox {...field.props} />`. */
  props: {
    checked: boolean;
    invalid: boolean;
    onChange: (checked: boolean) => void;
    inputRef: RefObject<HTMLInputElement | null>;
  };
}

/** State for one `ConsentCheckbox`: unticked by default, never remembered. */
export function useConsentField(): ConsentField {
  const [checked, setChecked] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const onChange = useCallback((next: boolean) => {
    setChecked(next);
    if (next) setInvalid(false);
  }, []);

  const validate = useCallback((): LegalConsentRecord | null => {
    // Read the DOM as well: a submit in the same tick as the click can see stale state.
    const ticked = inputRef.current ? inputRef.current.checked : checked;
    if (ticked) {
      setInvalid(false);
      return currentConsent();
    }
    setInvalid(true);
    inputRef.current?.focus();
    return null;
  }, [checked]);

  const reset = useCallback(() => {
    setChecked(false);
    setInvalid(false);
  }, []);

  const props = useMemo(() => ({ checked, invalid, onChange, inputRef }), [checked, invalid, onChange]);
  return { checked, invalid, validate, reset, props };
}
