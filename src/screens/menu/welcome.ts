import { create } from 'zustand';

/**
 * What the register screen learned that the home screen's welcome should say. The register
 * screen is unmounted as soon as the new session arrives (guest route), often before
 * `signUp` resolves, so the note goes through this store rather than props or the URL.
 */
export interface RegistrationNote {
  userId: string | null;
  username: string;
  /** The server changed the requested name (taken meanwhile, or against a rule). */
  usernameAdjusted: boolean;
  requested: string;
}

interface WelcomeState {
  note: RegistrationNote | null;
  setNote: (note: RegistrationNote | null) => void;
}

export const useWelcomeNote = create<WelcomeState>()((set) => ({
  note: null,
  setNote: (note) => set({ note }),
}));
