import { useEffect, useMemo } from 'react';
import { ToastHost } from '../ui/components/Toast';
import { Button } from '../ui/components/Button';
import { LoadingScreen, StatusScreen } from '../ui/components/StatusScreen';
import { ScreenFrameSlotsProvider } from '../ui/components/shellSlots';
import { audio } from '../audio';
import { useSession } from '../data/react/hooks';
import { BackdropHost } from './BackdropHost';
import { GameRejoin, REJOINING_LABEL } from './GameRejoin';
import { signedInPlayer, startGameSessionSync, useRejoinSignal } from './gameSession';
import { SessionProblems } from './SessionProblems';
import { ShellLegalFooter, ShellLegalGate, ShellLegalLinks } from './legalSlots';
import { back, useRoute } from './router';
import { RouteView } from './RouteView';
import { useSceneStore } from './sceneStore';
import { ShellPlaceholder } from './ShellPlaceholder';
import { useApplySettings } from './useApplySettings';
import styles from './AppShell.module.css';

/** Covers `scene` routes while their 3D content loads, or explains that 3D is unavailable. */
function SceneOverlay() {
  const status = useSceneStore((s) => s.status);
  const progress = useSceneStore((s) => s.progress);
  const rejoining = useRejoinSignal() !== null;
  if (status === 'unavailable') {
    return (
      <StatusScreen
        tone="error"
        title="3D graphics are unavailable"
        message={
          <>
            <p>Your browser could not start WebGL, which this part of Mysteria needs.</p>
            <p>Turn on hardware acceleration in the browser settings, update your graphics driver or try another browser, then reload.</p>
          </>
        }
        actions={
          <>
            <Button variant="cta" tone="violet" size="sm" onClick={() => back('menu.home')}>
              Back
            </Button>
            <Button variant="cta" size="sm" onClick={() => window.location.reload()}>
              Reload
            </Button>
          </>
        }
      />
    );
  }
  if (status === 'ready' && progress === null) return null;
  return <LoadingScreen overlay label={rejoining ? REJOINING_LABEL : 'Summoning the arena…'} progress={progress ?? undefined} />;
}

/** The arena is up (or cannot be): the rejoin label has done its job. */
function useSceneSettled(): boolean {
  return useSceneStore((s) => s.status === 'unavailable' || (s.status === 'ready' && s.progress === null));
}

/**
 * The 2.0 app: backdrop (painted → 3D), routed screen, toasts, legal gate. Settings are
 * applied to the document here; the session (data layer) drives route access and the legal gate.
 * Lazy-loaded by V2Root so dev tools do not pull the data layer.
 */
export default function AppShell() {
  useApplySettings();
  const current = useRoute();
  // A password-reset session is not a signed-in player yet: no legal gate or session problems.
  const signedIn = signedInPlayer(useSession()) !== null;
  const kind = current.route?.backdrop ?? 'menu';
  const sceneSettled = useSceneSettled();

  useEffect(() => startGameSessionSync(), []);

  // load the store's sounds and music as soon as a store route opens
  const routeId = current.route?.id;
  useEffect(() => {
    if (routeId === 'store' || routeId?.startsWith('store.')) audio().prepareScene('store');
  }, [routeId]);

  const slots = useMemo(() => ({ footer: <ShellLegalFooter />, legalLinks: <ShellLegalLinks /> }), []);

  return (
    <ScreenFrameSlotsProvider value={slots}>
      <BackdropHost kind={kind} />
      <div className={styles.screens}>
        <RouteView current={current} homeFallback={ShellPlaceholder} />
      </div>
      {kind === 'scene' && <SceneOverlay />}
      {signedIn && <ShellLegalGate />}
      {signedIn && <SessionProblems />}
      {signedIn && <GameRejoin routeId={current.route?.id} sceneSettled={sceneSettled} />}
      <ToastHost />
    </ScreenFrameSlotsProvider>
  );
}
