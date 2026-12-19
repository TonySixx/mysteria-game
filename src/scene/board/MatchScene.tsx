import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ComponentType } from 'react';
import type { Object3D } from 'three';
import type { MatchController } from '../../match/MatchController';
import { MatchContext, useMatch } from '../../match/react/matchContext';
import { useSettings } from '../../settings/settingsStore';
import { MatchPreload } from '../assets/MatchPreload';
import { useModelGltf } from '../assets/useModel';
import { cardArtCache } from '../textures/useCardArt';
import { VfxLayer, type VfxStageProps } from '../../vfx/runtime';
import { CameraRig } from '../camera/CameraRig';
import { FrameDriver, type FrameDriven } from '../canvas/FrameDriver';
import { PlaceholderTable } from '../placeholder/PlaceholderTable';
import { AimLayer } from './aim/AimLayer';
import { HandRig } from './hand/HandRig';
import { Battlefield } from './Battlefield';
import { BoardInput } from './input/BoardInput';
import { useBoardUi, useLayoutProfile } from './hooks';
import { useBoardCues } from './useBoardCues';
import { ManaBars } from './mana/ManaBars';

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

/** Shatter chunks keep the dead unit's art (VFX runtime ArtProvider). */
const shatterArt = (key: string) => cardArtCache().acquire(key, 512);

/** Loads a raw GLB and hands its scene up (keeps the VFX layer mounted while it loads). */
function ModelLoader({ id, onLoad }: { id: string; onLoad: (scene: Object3D) => void }) {
  const gltf = useModelGltf(id);
  useEffect(() => onLoad(gltf.scene), [gltf, onLoad]);
  return null;
}

export interface MatchSceneProps {
  controller: MatchController;
  reducedMotion?: boolean;
}

/**
 * Everything of a match inside the one canvas (ARCHITECTURE §6): the director tick, camera,
 * lights, environment, the interactive battlefield (WP-BOARD), the hand, input and the VFX
 * layer. The HUD (DOM) is a sibling of the canvas and reads the same controller.
 */
type VfxOverlayHost = NonNullable<VfxStageProps['host']>;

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
  const layoutProfile = useLayoutProfile();
  const onFrame = useCallback((dt: number) => controller.tick(dt), [controller]);
  const [shatter, setShatter] = useState<Object3D | null>(null);
  // The VFX runtime times overlay changes (shield pop, ice shatter); the board's meshes play them.
  const ui = useBoardUi();
  const vfxHost = useMemo(() => ({ overlay: (target, overlay, action) => ui.overlays.emit('overlay', { target, overlay, action }) }) satisfies VfxOverlayHost, [ui]);
  // B6: the render loop tells the controller it drives it (`markFrameDriven`, optional until
  // MatchController implements it; the cast only bridges that gap).
  const driven = controller as unknown as FrameDriven;
  return (
    <>
      {/* Starts the opening board's assets at once and holds the shell's `ready` (WP-RENDER). */}
      <MatchPreload />
      <FrameDriver onFrame={onFrame} driven={driven} />
      <CameraRig cues={controller.cues} reducedMotion={reducedMotion} />
      <Suspense fallback={<PlaceholderTable />}>
        <Environment />
      </Suspense>
      <Battlefield />
      <AimLayer />
      <HandRig />
      <BoardCueBridge />
      <BoardInput />
      <ManaBars reducedMotion={reducedMotion} />
      {/* Damage numbers and the death shatter are the VFX runtime's (b384923). */}
      <Suspense fallback={null}>
        <ModelLoader id="pieces.token.shatter" onLoad={setShatter} />
      </Suspense>
      <VfxLayer reducedMotion={reducedMotion} colorBlind={colorBlind} shatterTemplate={shatter} art={shatterArt} host={vfxHost} layoutProfile={layoutProfile} />
    </>
  );
}

function BoardCueBridge() {
  useBoardCues();
  return null;
}
