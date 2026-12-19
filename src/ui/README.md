# Mysteria 2.0 UI kit (`src/ui`)

Components are exported from `src/ui/index.ts`. Every component in every state is shown in the
gallery at `?v2=1&dev=ui` (views: kit, cards, home, scenes). `src/ui` imports only `src/core` and
its own assets. Pass art and video in as URLs.

## Rules for screens built on the kit
- **Check screens in the real shell.** Galleries are not enough. The shell adds things a gallery
  does not have: its stacking context (`.screens` is fixed and has a z-index, so blend modes stop
  at that layer), the ScreenFrame rows and footer slot, the backdrop host, toasts and the session
  banner. Mount `AppShell` on fake services, as the HUD match lab does (`src/dev/hud/lab.tsx`),
  and take shots at 1920×1080, 1366×768, 844×390 and 390×844.
- **No `mix-blend-mode` on kit art.** Ship glows with real alpha.
- **Focus ring:** `--focus-ring` is a box-shadow list. Write `box-shadow: var(--focus-ring)` in
  `:focus-visible`. If the element already has a shadow, add the ring first:
  `box-shadow: var(--focus-ring), <your shadow>`. Do not write `outline: var(--focus-ring)`: it is
  invalid CSS and no ring appears.
- **Confirmations:** use `ConfirmDialog`. For a purchase, a delete or a surrender, pass `costly`.
  Cancel then gets the initial focus. `danger` also shows the ruby button and implies `costly`.
  Every Modal ignores clicks and Enter/Space for 400 ms after it opens, and ignores held (repeat)
  Enter/Space at all times, so input meant for the opener never confirms. In unit tests the
  400 ms delay is off: set `activationGuard.armMs` to test it.
- **Tabs** accept `value={null}`, which means no tab is selected. The first enabled tab stays in
  the tab order.
- **Text contrast:** small text is 4.5:1 or more. `src/ui/components/kitContrast.test.ts` checks
  the kit's own colour pairs against the CSS.
- **Toasts** start below the title-banner zone. Do not place your own toasts at the top of the
  screen.
