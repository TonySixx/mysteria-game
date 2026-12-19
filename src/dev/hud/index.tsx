import { getCardArtUrl } from '../../lib/cardAssets';
import { useMemo, useState } from 'react';
import { MatchHud } from '../../hud/MatchHud';
import type { HudActions, HudInfo } from '../../hud/hudContext';
import type { AnchorProjector } from '../../hud/projection/projector';
import type { MatchController } from '../../match/MatchController';
import { createMatchController, useMatchController } from '../../match/react/createMatch';
import { onAnchorFrame, projectAnchor } from '../../scene/anchors/projector';
import { MatchScene } from '../../scene/board/MatchScene';
import { CanvasHost } from '../../scene/canvas/CanvasHost';
import { prefersReducedMotion, useSettings } from '../../settings/settingsStore';
import { BOARD_SCENARIOS } from '../playground/scenarios';
import { GalleryConnection } from './galleryConnection';
import { answerIntents, findState, GALLERY_STATES, Story } from './galleryStates';
import styles from './HudGallery.module.css';
import MatchLab from './lab';

interface GallerySession {
  controller: MatchController;
  conn: GalleryConnection;
  story: Story;
}

function startSession(stateId: string | null): GallerySession {
  const conn = new GalleryConnection();
  const base = BOARD_SCENARIOS.find((s) => s.id === 'board-reference')?.initial ?? BOARD_SCENARIOS[0].initial;
  const controller = createMatchController({ connection: conn, initial: base });
  const story = new Story(conn, base);
  answerIntents(story);
  findState(stateId).run(story);
  return { controller, conn, story };
}

/**
 * HUD gallery (`?v2=1&dev=hud&state=<id>`): the real board (board-reference composition) with
 * the match HUD over it, driven by a hand-played connection. `&picker=1` shows a state picker;
 * screenshots use the bare page (`npm run shot`).
 */
function HudGallery() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const stateId = params.get('state');
  const state = findState(stateId);
  const [session] = useState(() => startSession(stateId));
  const reducedSetting = useSettings((s) => s.reducedMotion);
  const reduced = prefersReducedMotion(reducedSetting);

  useMatchController(session.controller);

  const projector: AnchorProjector = useMemo(() => ({ project: (key, out, lift) => projectAnchor(key, out, lift), onFrame: onAnchorFrame }), []);

  const ai = state.ai || params.get('ai') !== null;
  const info: HudInfo = useMemo(
    () => ({
      isAIGame: ai,
      artUrl: (image: string) => getCardArtUrl(image, 512),
      aiDifficulty: ai ? (params.get('ai') ?? 'hard') : null,
      selfRank: ai ? null : 1225,
      opponentRank: ai ? null : 1310,
      detectedTier: 'high',
    }),
    [ai, params],
  );

  const actions: HudActions = useMemo(
    () => ({
      leave: () => window.location.reload(),
      playAgain: () => window.location.reload(),
      openChallenges: () => undefined,
    }),
    [],
  );

  return (
    <div className={styles.root}>
      <CanvasHost>
        <MatchScene controller={session.controller} reducedMotion={reduced} />
      </CanvasHost>
      <MatchHud controller={session.controller} actions={actions} info={info} projector={projector} />
      {params.get('picker') === '1' && (
        <nav className={styles.picker} aria-label="HUD states">
          {GALLERY_STATES.map((s) => (
            <a key={s.id} href={`?v2=1&dev=hud&picker=1&state=${s.id}`} aria-current={s.id === state.id ? 'page' : undefined}>
              {s.title}
            </a>
          ))}
        </nav>
      )}
    </div>
  );
}

const lab = new URLSearchParams(window.location.search).get('lab');

/** `?v2=1&dev=hud`: the HUD gallery; with `&lab=<id>` the match lab (real shell and route). */
export default function HudDevTool() {
  return lab ? <MatchLab lab={lab} /> : <HudGallery />;
}
