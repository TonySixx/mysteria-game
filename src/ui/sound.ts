/**
 * UI sound hook. `ui/` must not import `audio/` (ARCHITECTURE §2.1), so components call
 * `playUiSound(id)` and the app shell plugs the real player in at boot
 * (`setUiSoundPlayer((id) => audio().play(id))`). Without a player (tests, gallery before
 * boot) the calls are no-ops. The ids are provided by WP-AUDIO's packs; an id without a sound
 * is silently ignored by the AudioManager.
 */
export const UI_SOUNDS = {
  /** Pointer enters an enabled button or menu item (the sound def has its own cooldown). */
  hover: 'ui.hover',
  /** Secondary buttons, menu items, tiles, list rows. */
  click: 'ui.click',
  /** Primary actions (Play, Confirm, Buy, Save) — instead of click. */
  confirm: 'ui.confirm',
  /** Modal, panel, drawer or menu opens / closes. */
  panelOpen: 'ui.panel.open',
  panelClose: 'ui.panel.close',
  /** Tab or segmented choice changes. */
  tab: 'ui.tab',
  /** Toggle, checkbox. */
  toggleOn: 'ui.toggle.on',
  toggleOff: 'ui.toggle.off',
  /** A blocked or invalid action (disabled press, validation error). */
  invalid: 'ui.invalid',
  /** Toast appears. */
  notify: 'ui.notify',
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
