import { lazy, Suspense, useCallback, type ComponentType } from 'react';
import type { MatchController } from '../../match/MatchController';
import { MatchContext, useMatch } from '../../match/react/matchContext';
import { useSettings } from '../../settings/settingsStore';
import { VfxLayer } from '../../vfx/runtime/VfxLayer';
import { CameraRig } from '../camera/CameraRig';
import { FrameDriver, type FrameDriven } from '../canvas/FrameDriver';
import { DeathGhosts } from '../placeholder/DeathGhosts';
import { FloatingNumbers } from '../placeholder/FloatingNumbers';
import { PlaceholderTable } from '../placeholder/PlaceholderTable';
import { Battlefield } from './Battlefield';
import { BoardInput } from './input/BoardInput';
import { useBoardCues } from './useBoardCues';

/**
 * The battlefield environment from WP-ASSET-BATTLEFIELD, picked up without an import edge: the
 * first of these modules that exports `BattlefieldEnvironment` wins; until one exists the
 * placeholder table renders.
 */
const environmentModules = import.meta.glob<Record<string, unknown>>([
  '../environment/BattlefieldEnvironment.tsx',
  '../environment/index.ts',
  '../environment/index.tsx',
]);

const Environment: ComponentType = (() => {
  const loaders = Object.keys(environmentModules)
    .sort()
    .map((key) => environmentModules[key]);
  if (loaders.length === 0) return PlaceholderTable;
  return lazy(async () => {
    for (const load of loaders) {
      const mod = await load();
      const found = mod.BattlefieldEnvironment;
      if (found) return { default: found as ComponentType };
    }
    return { default: PlaceholderTable };
  });
})();

export interface MatchSceneProps {
  controller: MatchController;
  reducedMotion?: boolean;
}

/**
 * Everything of a match inside the one canvas (ARCHITECTURE §6): the director tick, camera,
 * lights, environment, the interactive battlefield (WP-BOARD), the hand, input and the VFX
 * layer. The HUD (DOM) is a sibling of the canvas and reads the same controller.
 */
export function MatchScene({ controller, reducedMotion = false }: MatchSceneProps) {
  return (
    <MatchContext.Provider value={controller}>
      <MatchSceneContent reducedMotion={reducedMotion} />
    </MatchContext.Provider>
  );
}

function MatchSceneContent({ reducedMotion }: { reducedMotion: boolean }) {
  const controller = useMatch();
  const colorBlind = useSettings((s) => s.colorBlind);
  const onFrame = useCallback((dt: number) => controller.tick(dt), [controller]);
  // B6: the render loop tells the controller it drives it (`markFrameDriven`, optional until
  // MatchController implements it; the cast only bridges that gap).
  const driven = controller as unknown as FrameDriven;
  return (
    <>
      <FrameDriver onFrame={onFrame} driven={driven} />
      <CameraRig cues={controller.cues} reducedMotion={reducedMotion} />
      <MatchLights />
      <Suspense fallback={<PlaceholderTable />}>
        <Environment />
      </Suspense>
      <Battlefield />
      <BoardCueBridge />
      <BoardInput />
      <DeathGhosts />
      <FloatingNumbers />
      <VfxLayer reducedMotion={reducedMotion} colorBlind={colorBlind} />
    </>
  );
}

/** ARCHITECTURE §6.7: warm key from the upper front, teal rim from the player, magenta rim from the opponent, violet fill. */
export function MatchLights() {
  return (
    <>
      <hemisphereLight args={['#B9B2E8', '#3A3366', 0.9]} />
      <directionalLight position={[3, 14, 9]} intensity={2.2} color="#FFE7B8" />
      <directionalLight position={[0, 4, 14]} intensity={0.8} color="#2EE6D6" />
      <directionalLight position={[0, 4, -14]} intensity={0.8} color="#E83FCB" />
    </>
  );
}

function BoardCueBridge() {
  useBoardCues();
  return null;
}
