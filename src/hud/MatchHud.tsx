import { useEffect, useMemo, useState, type KeyboardEvent, type MouseEvent } from 'react';
import type { MatchController } from '../match/MatchController';
import { MatchContext } from '../match/react/matchContext';
import { ConnectionStatus } from './connection/ConnectionStatus';
import { SideDrawer } from './drawer/SideDrawer';
import { TableToasts } from './feedback/TableToasts';
import { TargetPrompt } from './feedback/TargetPrompt';
import { InspectPanel } from './inspect/InspectPanel';
import { GameOver } from './gameover/GameOver';
import { HudContext, type HudActions, type HudInfo, type HudServices } from './hudContext';
import { MatchMenu } from './menu/MatchMenu';
import { NamePlates } from './plates/NamePlates';
import type { AnchorProjector } from './projection/projector';
import { AnchorTracker } from './projection/tracker';
import { SpeechBubbles } from './speech/SpeechBubbles';
import { TurnBanner } from './turn/TurnBanner';
import styles from './MatchHud.module.css';

export interface MatchHudProps {
  controller: MatchController;
  actions: HudActions;
  info: HudInfo;
  /** Board anchor → screen (null until the camera module loaded: anchored pieces stay hidden). */
  projector: AnchorProjector | null;
}

/** Keys the board listens to on `window` (BoardInput): Space/Enter end the turn or confirm. */
const BOARD_KEYS = new Set([' ', 'Enter', 'Spacebar']);

function insideDialog(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[role="dialog"], [data-hud-capture]') !== null;
}

/**
 * The DOM layer of the match screen (ARCHITECTURE §6.11): deliberately thin, it frames the 3D
 * battlefield and never covers it. Everything that happens in the game is shown on the table by
 * the scene; the HUD adds who is playing, the menu (settings, surrender), connection states,
 * chat/emotes/log and the result.
 *
 * Keyboard: the board listens for Space/E/Enter/Esc on `window`. Keys typed into HUD dialogs
 * (menu, chat) and Space/Enter on a focused HUD button stop here, so they never end the turn.
 */
export function MatchHud({ controller, actions, info, projector }: MatchHudProps) {
  const [tracker] = useState(() => new AnchorTracker(projector));
  useEffect(() => tracker.setProjector(projector), [tracker, projector]);
  useEffect(() => () => tracker.dispose(), [tracker]);

  const services: HudServices = useMemo(() => ({ actions, info, tracker }), [actions, info, tracker]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (insideDialog(event.target)) {
      event.stopPropagation();
      return;
    }
    if (BOARD_KEYS.has(event.key) && event.target instanceof HTMLElement && event.target.closest('button, a, input, select, textarea')) event.stopPropagation();
  };

  // A mouse/touch click leaves focus on the HUD button; give it back to the page so the board's
  // Space/E shortcuts keep working (keyboard activation keeps focus: detail === 0).
  const onClick = (event: MouseEvent) => {
    if (event.detail === 0 || insideDialog(event.target)) return;
    const button = event.target instanceof Element ? event.target.closest('button') : null;
    if (button) requestAnimationFrame(() => button.blur());
  };

  return (
    <MatchContext.Provider value={controller}>
      <HudContext.Provider value={services}>
        <div className={styles.root} onKeyDown={onKeyDown} onClick={onClick} data-testid="match-hud">
          <NamePlates />
          <TurnBanner />
          <SpeechBubbles />
          <TargetPrompt />
          <TableToasts />
          <InspectPanel />
          <SideDrawer />
          <MatchMenu />
          <ConnectionStatus />
          <GameOver />
        </div>
      </HudContext.Provider>
    </MatchContext.Provider>
  );
}
