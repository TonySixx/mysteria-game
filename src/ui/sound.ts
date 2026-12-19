/**
 * UI sound hook. `ui/` must not import `audio/` (ARCHITECTURE §2.1), so components call
 * `playUiSound(id)` and the app shell plugs the real player in at boot
 * (`setUiSoundPlayer((id) => audio().play(id))`). Without a player (tests, gallery before
 * boot) the calls are no-ops. The ids are provided by WP-AUDIO's packs; an id without a sound
 * is silently ignored by the AudioManager.
 */
export const UI_SOUNDS = {
  /** Pointer enters an enabled control (short, quiet tick; cooldown in the sound def). */
  hover: 'ui.hover',
  /** Default press of buttons, tabs, list rows. */
  click: 'ui.click',
  /** Primary/confirming action (Play, Confirm, Buy). */
  confirm: 'ui.confirm',
  /** Back, cancel, close. */
  back: 'ui.back',
  /** Modal, menu or drawer opens / closes. */
  open: 'ui.open',
  close: 'ui.close',
  /** Toggle, checkbox, segmented choice. */
  toggle: 'ui.toggle',
  /** Slider step (throttled). */
  slider: 'ui.slider',
  /** A blocked or invalid action. */
  deny: 'ui.deny',
  /** Toasts by tone. */
  notify: 'ui.notify',
  error: 'ui.error',
} as const;

export type UiSoundId = (typeof UI_SOUNDS)[keyof typeof UI_SOUNDS] | (string & {});

type Player = (id: string) => void;
let player: Player | null = null;

export function setUiSoundPlayer(next: Player | null): void {
  player = next;
}

export function playUiSound(id: UiSoundId | false | undefined): void {
  if (!id || !player) return;
  try {
    player(id);
  } catch {
    // audio must never break the UI
  }
}
