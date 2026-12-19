import { createContext, useContext, type ReactNode } from 'react';

/** Slots the app shell fills for every screen (footer = WP-LEGAL `LegalFooter`). */
export interface ScreenFrameSlots {
  footer?: ReactNode;
  /** WP-LEGAL `LegalLinks` (privacy, terms, contact) for settings screens and menus. */
  legalLinks?: ReactNode;
}

const SlotsContext = createContext<ScreenFrameSlots>({});

/** Provided once by the app shell. */
export const ScreenFrameSlotsProvider = SlotsContext.Provider;

/** Shell-provided slots (footer, legal links) for screens that place them themselves. */
export function useShellSlots(): ScreenFrameSlots {
  return useContext(SlotsContext);
}

