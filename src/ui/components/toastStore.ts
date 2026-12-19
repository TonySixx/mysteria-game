import { create } from 'zustand';

/**
 * Toast queue (plain text only — never HTML). `toast()` can be called from anywhere (screens,
 * HUD, data error handlers); the app shell mounts one `ToastHost`.
 */
export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastInput {
  message: string;
  title?: string;
  tone?: ToastTone;
  /** ms before it hides; default 4 s (errors 6 s); 0 = until dismissed. */
  duration?: number;
  /** Optional action button inside the toast. */
  action?: { label: string; onClick: () => void };
  /** Replaces a visible toast with the same key instead of stacking a duplicate. */
  key?: string;
}

export interface ToastItem extends Required<Pick<ToastInput, 'message' | 'tone' | 'duration'>> {
  id: number;
  title?: string;
  action?: ToastInput['action'];
  key?: string;
}

interface ToastState {
  items: ToastItem[];
  push: (input: ToastInput) => number;
  dismiss: (id: number) => void;
  clear: () => void;
}

const MAX_VISIBLE = 4;
let nextId = 1;

export const useToasts = create<ToastState>()((set) => ({
  items: [],
  push: (input) => {
    const id = nextId++;
    const tone = input.tone ?? 'info';
    const item: ToastItem = { id, message: input.message, title: input.title, tone, duration: input.duration ?? (tone === 'error' ? 6000 : 4000), action: input.action, key: input.key };
    set((s) => {
      const rest = input.key ? s.items.filter((t) => t.key !== input.key) : s.items;
      return { items: [...rest, item].slice(-MAX_VISIBLE) };
    });
    return id;
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((t) => t.id !== id) })),
  clear: () => set({ items: [] }),
}));

/** Shows a short message (plain text — never HTML). Returns its id for `dismissToast`. */
export function toast(input: ToastInput | string): number {
  return useToasts.getState().push(typeof input === 'string' ? { message: input } : input);
}

export function dismissToast(id: number): void {
  useToasts.getState().dismiss(id);
}


/**
 * Shows an error toast for a failed action. Takes the data layer's `DataError` directly (its
 * `message` is written for players) or anything with a string `message`; else `fallback`.
 */
export function toastError(error: unknown, fallback = 'Something went wrong. Please try again.', key?: string): number {
  const message = typeof error === 'object' && error !== null && typeof (error as { message?: unknown }).message === 'string' && (error as { message: string }).message.trim() !== '' ? (error as { message: string }).message : fallback;
  return toast({ message, tone: 'error', key });
}
