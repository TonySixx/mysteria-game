import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { createPortal } from 'react-dom';
import { routeTable, navigate } from '../../app/router';
import { useSceneStore, useShellScene } from '../../app/sceneStore';
import { audio, type SoundId } from '../../audio';
import { bindMatchAudio, VOICE_LINE_SECONDS } from '../../audio/match';
import { useAudioScene } from '../../audio/react';
import { refreshAfterMatch } from '../../data';
import { MatchHud } from '../../hud/MatchHud';
import type { HudActions, HudInfo } from '../../hud/hudContext';
import type { AnchorProjector } from '../../hud/projection/projector';
import { CONNECTION_TEXT } from '../../hud/text';
import type { MatchController } from '../../match/MatchController';
import { createMatchController, useMatchController } from '../../match/react/createMatch';
import { getCardArtUrl } from '../../lib/cardAssets';
import { useQuality } from '../../quality/qualityStore';
import { prefersReducedMotion, useSettings } from '../../settings/settingsStore';
import { LoadingScreen, toastError, useShellSlots } from '../../ui';
import { claimGame, gameSessionModule, type AIDifficulty, type ClaimResult, type GameSessionModule, type StartedGame } from './gameSource';
import styles from './MatchScreen.module.css';

type SceneComponent = ComponentType<{ controller: MatchController; reducedMotion?: boolean }>;

interface SceneModules {
  MatchScene: SceneComponent;
  projector: AnchorProjector;
}

/** The 3D board and the anchor projector load lazily (screens never import src/scene eagerly). */
function useSceneModules(onFailed: () => void): SceneModules | null {
  const [modules, setModules] = useState<SceneModules | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all([import('../../scene/board/MatchScene'), import('../../scene/anchors/projector')]).then(
      ([scene, anchors]) => {
        if (!alive) return;
        setModules({
          MatchScene: scene.MatchScene,
          // The live camera, after every rendered frame (shake and focus included).
          projector: { project: (key, out, lift) => anchors.projectAnchor(key, out, lift), onFrame: anchors.onAnchorFrame },
        });
      },
      () => {
        if (alive) onFailed();
      },
    );
    return () => {
      alive = false;
    };
    // Once per mount (`onFailed` is a fresh closure every render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return modules;
}

/** Frames the scene must stay loaded before the opening plays (first frame rendered, no late loads). */
const SCENE_SETTLE_FRAMES = 3;

/**
 * Opens the controller's presentation gate once the match scene is on screen: the shell's canvas is
 * ready, no model / texture load is running (the loader is hidden) and that held for a few frames.
 * Without WebGL there is nothing to wait for. One store read per frame until then, no React renders.
 */
function useSceneReadyGate(controller: MatchController, mounted: boolean): void {
  useEffect(() => {
    if (!mounted) return;
    let settled = 0;
    let raf = 0;
    const check = () => {
      const s = useSceneStore.getState();
      if (s.status === 'unavailable') {
        controller.setSceneReady(true);
        return;
      }
      const loaded = s.status === 'ready' && s.progress === null && s.owner === 'match.game';
      settled = loaded ? settled + 1 : 0;
      if (settled >= SCENE_SETTLE_FRAMES) {
        controller.setSceneReady(true);
        return;
      }
      raf = requestAnimationFrame(check);
    };
    raf = requestAnimationFrame(check);
    return () => cancelAnimationFrame(raf);
  }, [controller, mounted]);
}

const SCENE_FAILED = 'The battlefield could not be loaded. Check your connection and reload.';

const voiceSeconds = (heroImage: string): number | undefined => VOICE_LINE_SECONDS[heroImage];
/** Card art for the inspect panel (the large card is ~340 design px wide). */
const artUrl = (image: string): string | undefined => getCardArtUrl(image, 512);

const PREVIEW: Partial<Record<'master' | 'music' | 'sfx' | 'voice' | 'ui' | 'ambience', SoundId>> = { master: 'meta.gold', sfx: 'meta.gold', ui: 'ui.click', voice: 'voice.intro.mage' };

function normaliseDifficulty(value: string | null | undefined): AIDifficulty | null {
  if (value === 'easy' || value === 'medium' || value === 'hard') return value;
  if (value === 'normal') return 'medium';
  return null;
}

interface SessionProps {
  start: StartedGame;
  mod: GameSessionModule;
  onNewGame: (start: StartedGame) => void;
}

/** One running game: controller, board, audio and HUD. Remounted (new key) for a new game. */
function MatchSession({ start, mod, onNewGame }: SessionProps) {
  const [controller] = useState(() => createMatchController({ connection: start.connection, initial: start.snapshot, sceneReady: false }));
  const [restarting, setRestarting] = useState(false);

  // Runs while mounted, disposed after the real unmount (StrictMode-safe); the page's visibility
  // is wired by createMatchController.
  useMatchController(controller);
  // Gold, rank, stats and challenges may have changed: re-read them for the menu.
  useEffect(() => () => refreshAfterMatch(), []);

  // Settings the match itself honours: reduced motion, animation speed.
  const reducedSetting = useSettings((s) => s.reducedMotion);
  const speed = useSettings((s) => s.animationSpeed);
  const reduced = prefersReducedMotion(reducedSetting);
  useEffect(() => controller.setReducedMotion(reduced), [controller, reduced]);
  useEffect(() => controller.setAnimationSpeed(speed), [controller, speed]);

  // The opening waits for the board (\"Summoning the arena…\" shows meanwhile); if the board cannot
  // load at all, the HUD still plays the game.
  const scene = useSceneModules(() => {
    toastError(SCENE_FAILED);
    controller.setSceneReady(true);
  });
  const element = useMemo(() => (scene ? <scene.MatchScene controller={controller} reducedMotion={reduced} /> : null), [scene, controller, reduced]);
  useShellScene('match.game', element);
  useSceneReadyGate(controller, element !== null);
  const projector = scene?.projector ?? null;

  // Cue → sound for this match (MatchAudio owns every game sound; the HUD only its UI clicks).
  useEffect(() => bindMatchAudio(controller), [controller]);
  useAudioScene('match');
  const detected = useQuality((s) => s.detected);
  const { legalLinks } = useShellSlots();

  const session = mod.getGameSession();
  const isAIGame = start.info.isAIGame ?? start.snapshot.isAIGame ?? null;
  const difficulty = normaliseDifficulty(start.info.difficulty ?? start.snapshot.aiDifficulty);
  const ranks = useMemo(() => {
    const players = session?.onlinePlayers$?.get() ?? [];
    const self = players.find((p) => p.isSelf);
    const opponent = players.find((p) => !p.isSelf && p.username === start.snapshot.players.opponent.username);
    return { self: self?.rank ?? null, opponent: opponent?.rank ?? null };
  }, [session, start]);

  const info: HudInfo = useMemo(
    () => ({
      isAIGame,
      aiDifficulty: start.info.difficulty ?? start.snapshot.aiDifficulty ?? null,
      selfRank: isAIGame ? null : ranks.self,
      opponentRank: isAIGame ? null : ranks.opponent,
      voiceSeconds,
      artUrl,
      detectedTier: detected,
      legal: legalLinks,
    }),
    [isAIGame, start, ranks, detected, legalLinks],
  );

  const actions: HudActions = useMemo(() => {
    const leave = () => navigate('menu.home', undefined, { replace: true });
    let playAgain: (() => void) | undefined;
    if (isAIGame && difficulty && session?.startAIGame) {
      const startAI = session.startAIGame.bind(session);
      playAgain = () => {
        if (restarting) return;
        setRestarting(true);
        void startAI(difficulty).then((result) => {
          setRestarting(false);
          if (result.ok) {
            const announced = mod.takeStartedGame();
            if (announced && announced.connection !== result.start.connection) announced.connection.close();
            onNewGame(result.start);
          } else {
            toastError(result.error.message);
          }
        });
      };
    } else if (isAIGame && routeTable().has('play.ai')) {
      playAgain = () => navigate('play.ai');
    } else if (isAIGame === false && routeTable().has('play.online')) {
      playAgain = () => navigate('play.online');
    }
    return {
      leave,
      playAgain,
      openChallenges: routeTable().has('challenges.home') ? () => navigate('challenges.home') : undefined,
      previewVolume: (bus) => {
        const id = PREVIEW[bus];
        if (id === 'voice.intro.mage') void audio().loadPack('match');
        if (id) audio().play(id);
      },
    };
  }, [isAIGame, difficulty, session, mod, onNewGame, restarting]);

  return (
    <div className={styles.screen}>
      <MatchHud controller={controller} actions={actions} info={info} projector={projector} />
    </div>
  );
}

type ScreenState = { phase: 'claiming' } | { phase: 'rejoining' } | { phase: 'ready'; start: StartedGame; mod: GameSessionModule };

/**
 * `match.game` (/match): claims the started game (or rejoins a running one after a reload) and
 * shows it; with no game to show it returns to the main menu.
 */
export default function MatchScreen() {
  const [state, setState] = useState<ScreenState>({ phase: 'claiming' });
  // One claim per mount, kept across StrictMode's effect re-run (the started game is taken once).
  const claim = useRef<Promise<ClaimResult> | null>(null);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    const mod = gameSessionModule();
    claim.current ??= claimGame(mod, {
      onRejoining: () => {
        if (mounted.current) setState({ phase: 'rejoining' });
      },
    });
    void claim.current.then((result) => {
      if (!mounted.current) {
        // The screen is really gone: let go of the game (the session keeps it for a resume).
        if (result.kind === 'game') result.start.connection.close();
        return;
      }
      if (result.kind === 'none') navigate('menu.home', undefined, { replace: true });
      else setState((s) => (s.phase === 'ready' ? s : { phase: 'ready', start: result.start, mod }));
    });
    return () => {
      mounted.current = false;
    };
  }, []);

  if (state.phase === 'ready') {
    const { mod } = state;
    return <MatchSession key={state.start.info.gameId} start={state.start} mod={mod} onNewGame={(start) => setState({ phase: 'ready', start, mod })} />;
  }
  // While claiming, the shell's scene overlay ("Summoning the arena…") covers the screen; a
  // rejoin says so on top of it.
  if (state.phase === 'rejoining' && typeof document !== 'undefined') return createPortal(<LoadingScreen overlay label={CONNECTION_TEXT.rejoining} />, document.body);
  return null;
}
