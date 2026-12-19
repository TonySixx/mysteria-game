import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import type { Object3D } from 'three';
import type { GameClock } from '../../core/clock';
import type { CueBus, CueMap, FxOutcome } from '../../match/cues';
import { useQuality } from '../../quality/qualityStore';
import { vfxTextures } from './textures/vfxTextures';
import type { LayoutProfile } from '../../scene/layout/boardLayout';
import type { ArtProvider } from './shatter/ShatterSystem';
import type { VfxOutcome, VfxTargetMode } from '../types';
import { VfxRuntime, type VfxHost } from './VfxRuntime';

/** Seconds the board's ghost token cracks after `unit.die` before the shatter bursts (gallery; matches use the cue's `crackFor`). */
export const DEFAULT_CRACK_FOR = 0.22;

// `VfxOutcome` (pure vfx data) must stay the same union as `FxOutcome` (match/cues).
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const OUTCOMES_IN_SYNC: Same<VfxOutcome, FxOutcome> = true;
void OUTCOMES_IN_SYNC;

/** `fx.effect` with the targeting mode WP-MATCH is adding (read defensively until it lands). */
type FxEffectParams = CueMap['fx.effect'] & { targetMode?: VfxTargetMode | null };

export interface VfxStageProps {
  /** Cue bus to play from (`fx.effect`, `unit.die`, `number.float`, `board.resync`). */
  cues: CueBus;
  /** Game clock: VFX advance with `clock.delta` and freeze with its hit-stop. */
  clock: GameClock;
  /** Reduced motion (resolved settings + OS preference, from the screen). Required: vfx/runtime cannot read settings itself. */
  reducedMotion: boolean;
  /** Colour-blind palette for ownership colours (settings). Required like `reducedMotion`. */
  colorBlind: boolean;
  /** Overrides the `unit.die` cue's `crackFor` (ghost-token crack time before the shatter). */
  crackFor?: number;
  /** Host hooks beyond the defaults (overlay changes for the board). */
  host?: Pick<VfxHost, 'overlay'>;
  /** Receives the runtime (gallery, tests); called with null on unmount. */
  onRuntime?: (runtime: VfxRuntime | null) => void;
  /** The owner calls `runtime.update(dt)` itself (gallery fixed-step seeking). */
  manual?: boolean;
  /** Loaded `pieces.token.shatter` scene (`useModel`); null/absent: procedural fracture. */
  shatterTemplate?: Object3D | null;
  /** Card art for shattered tokens: `(key) => cardArtCache().acquire(key, 512)`. */
  art?: ArtProvider | null;
  /** Screen profile (`useLayoutProfile()`): shattered tokens burst from the board's tilt. Default landscape. */
  layoutProfile?: LayoutProfile;
}

const META = { beatId: -1, rate: 1 };

/**
 * Mounts the VFX runtime into a scene and plays it from a cue bus. Hit-stop and slow motion go
 * straight to the clock; shake and sounds go back out on the bus as `camera.shake` / `sfx.play`
 * (CameraRig and audio listen there). Effect sounds are emitted only here, never by audio from
 * the descriptor (one path, no doubles). Works for matches, menus (pack opening) and the gallery.
 */
export function VfxStage({ cues, clock, reducedMotion, colorBlind, crackFor, host, onRuntime, manual = false, shatterTemplate = null, art = null, layoutProfile = 'landscape' }: VfxStageProps) {
  const tier = useQuality((s) => s.tier);
  const particleBudget = useQuality((s) => s.settings.particleBudget);
  const maxEffects = useQuality((s) => s.settings.maxEffects);
  const bloom = useQuality((s) => s.settings.bloom);
  const calm = reducedMotion;
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);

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
          // The runtime is the only emitter of descriptor sounds (audio/match plays `sfx.play`).
          sound: (id, at) => cues.emit({ name: 'sfx.play', params: { id, at } }, META),
          loopStart: (key, id, from, to, travel) => cues.emit({ name: 'sfx.loopStart', params: { key, id, from, to, travel } }, META),
          loopStop: (key, fadeMs) => cues.emit({ name: 'sfx.loopStop', params: { key, fadeMs } }, META),
        },
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- settings below are applied live
    [tier, cues, clock],
  );

  useEffect(() => {
    runtime.configure({ particleBudget, maxEffects, reducedMotion: calm, colorBlind });
  }, [runtime, particleBudget, maxEffects, calm, colorBlind]);

  useEffect(() => {
    runtime.setBloom(bloom);
  }, [runtime, bloom]);

  // The runtime outlives prop changes (rebuilt per tier only): hooks are applied live.
  const overlay = host?.overlay;
  useEffect(() => {
    runtime.setOverlayHandler(overlay ?? null);
  }, [runtime, overlay]);

  useEffect(() => {
    runtime.setShatterTemplate(shatterTemplate);
  }, [runtime, shatterTemplate]);

  useEffect(() => {
    runtime.setArtProvider(art);
  }, [runtime, art]);

  useEffect(() => {
    runtime.setLayoutProfile(layoutProfile);
  }, [runtime, layoutProfile]);

  useEffect(() => {
    onRuntime?.(runtime);
    return () => onRuntime?.(null);
  }, [runtime, onRuntime]);

  useEffect(() => {
    const offs = [
      cues.on('fx.effect', (params, meta) => {
        const p = params as FxEffectParams;
        runtime.play({ effect: p.effectId, source: p.source, targets: p.targets, element: p.element, rate: meta.rate, outcomes: p.outcomes, targetMode: p.targetMode, silent: meta.catchUp === true, ghosts: meta.ghosts });
      }),
      // `unit.shieldPop` needs nothing here: the director sends `fx.effect keyword.divineShield.pop` with it.
      cues.on('unit.die', (p, meta) => runtime.onUnitDie(p.unit, crackFor ?? p.crackFor, meta.rate, p.card.image)),
      cues.on('number.float', (p, meta) => runtime.number(p.target, p.value, p.kind, meta.rate, p.variant, meta.ghosts)),
      cues.on('aim.show', (p, meta) => runtime.aim(p.from, p.to, p.duration, p.style, meta.rate)),
      cues.on('unit.attackCancel', (p) => {
        if (p.attacker) runtime.cancelFrom(p.attacker);
      }),
      cues.on('board.resync', () => runtime.clear()),
    ];
    return () => offs.forEach((off) => off());
  }, [cues, runtime, crackFor]);

  useEffect(() => () => runtime.dispose(), [runtime]);

  useFrame(() => {
    runtime.setCamera(camera);
    runtime.setViewport(size.width, size.height);
    if (!manual) runtime.update(clock.delta);
  });

  return <primitive object={runtime.group} />;
}
