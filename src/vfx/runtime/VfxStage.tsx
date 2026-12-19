import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import type { GameClock } from '../../core/clock';
import type { CueBus } from '../../match/cues';
import { useQuality } from '../../quality/qualityStore';
import { prefersReducedMotion, useSettings } from '../../settings/settingsStore';
import { vfxTextures } from './textures/vfxTextures';
import { VfxRuntime, type VfxHost } from './VfxRuntime';

/** Seconds the board's ghost token cracks after `unit.die` before the shatter bursts. */
export const DEFAULT_CRACK_FOR = 0.22;

export interface VfxStageProps {
  /** Cue bus to play from (`fx.effect`, `unit.die`, `unit.shieldPop`, `board.resync`). */
  cues: CueBus;
  /** Game clock: VFX advance with `clock.delta` and freeze with its hit-stop. */
  clock: GameClock;
  /** Overrides the settings' reduced-motion preference. */
  reducedMotion?: boolean;
  /** Ghost-token crack time before the shatter (WP-BOARD death contract). */
  crackFor?: number;
  /** Host hooks beyond the defaults (overlay changes for the board). */
  host?: Pick<VfxHost, 'overlay'>;
  /** Receives the runtime (gallery, tests); called with null on unmount. */
  onRuntime?: (runtime: VfxRuntime | null) => void;
  /** The owner calls `runtime.update(dt)` itself (gallery fixed-step seeking). */
  manual?: boolean;
}

const META = { beatId: -1, rate: 1 };

/**
 * Mounts the VFX runtime into a scene and plays it from a cue bus. Hit-stop and slow motion go
 * straight to the clock; shake and sounds go back out on the bus as `camera.shake` / `sfx.play`
 * (CameraRig and audio listen there). Works for matches, menus (pack opening) and the gallery.
 */
export function VfxStage({ cues, clock, reducedMotion, crackFor = DEFAULT_CRACK_FOR, host, onRuntime, manual = false }: VfxStageProps) {
  const tier = useQuality((s) => s.tier);
  const particleBudget = useQuality((s) => s.settings.particleBudget);
  const maxEffects = useQuality((s) => s.settings.maxEffects);
  const reducedSetting = useSettings((s) => s.reducedMotion);
  const colorBlind = useSettings((s) => s.colorBlind);
  const calm = reducedMotion ?? prefersReducedMotion(reducedSetting);
  const camera = useThree((s) => s.camera);

  // Pools are sized per tier: a tier change rebuilds the runtime (rare, between screens).
  const runtime = useMemo(
    () =>
      new VfxRuntime(
        vfxTextures(tier === 'low'),
        { tier, particleBudget, maxEffects, reducedMotion: calm, colorBlind },
        {
          shake: (level) => cues.emit({ name: 'camera.shake', params: { level } }, META),
          hitStop: (ms) => clock.hitStop(ms),
          slowMotion: (ms) => clock.slowMotion(ms),
          sound: (id) => cues.emit({ name: 'sfx.play', params: { id } }, META),
          overlay: (target, overlay, action) => host?.overlay?.(target, overlay, action),
        },
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- settings below are applied live
    [tier, cues, clock],
  );

  useEffect(() => {
    runtime.configure({ particleBudget, maxEffects, reducedMotion: calm, colorBlind });
  }, [runtime, particleBudget, maxEffects, calm, colorBlind]);

  useEffect(() => {
    onRuntime?.(runtime);
    return () => onRuntime?.(null);
  }, [runtime, onRuntime]);

  useEffect(() => {
    const offs = [
      cues.on('fx.effect', (p, meta) => {
        runtime.play({ effect: p.effectId, source: p.source, targets: p.targets, element: p.element, rate: meta.rate });
      }),
      cues.on('unit.shieldPop', (p, meta) => {
        runtime.play({ effect: 'keyword.divineShield.pop', targets: [p.unit], rate: meta.rate });
      }),
      cues.on('unit.die', (p, meta) => runtime.onUnitDie(p.unit, crackFor, meta.rate)),
      cues.on('board.resync', () => runtime.clear()),
    ];
    return () => offs.forEach((off) => off());
  }, [cues, runtime, crackFor]);

  useEffect(() => () => runtime.dispose(), [runtime]);

  useFrame(() => {
    runtime.setCamera(camera);
    if (!manual) runtime.update(clock.delta);
  });

  return <primitive object={runtime.group} />;
}
