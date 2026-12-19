import { useFrame } from '@react-three/fiber';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type Group, type Object3D } from 'three';
import { GameClock } from '../../core/clock';
import { entityKey, type EntityRef, type TargetRef } from '../../domain/entities';
import { SIDES, type Side } from '../../domain/types';
import { CueBus } from '../../match/cues';
import { useQuality } from '../../quality/qualityStore';
import { TIER_SETTINGS, type QualityTier } from '../../quality/tiers';
import { registerAnchor } from '../../scene/anchors/anchors';
import { useModel } from '../../scene/assets/useModel';
import { cardArtCache } from '../../scene/textures/useCardArt';
import { CameraRig } from '../../scene/camera/CameraRig';
import { CanvasHost } from '../../scene/canvas/CanvasHost';
import { OverlayShowcase } from './OverlayShowcase';
import { heroPosition, pieceTilt, unitPosition, type PieceTilt } from '../../scene/layout/boardLayout';
import { HERO, TOKEN } from '../../scene/layout/dimensions';
import { listEffects, registerEffects } from '../../vfx/registry';
import { DEFAULT_CRACK_FOR, VfxStage } from '../../vfx/runtime/VfxStage';
import type { VfxRuntime } from '../../vfx/runtime/VfxRuntime';
import type { ArtProvider } from '../../vfx/runtime/shatter/ShatterSystem';
import { GALLERY_EFFECTS, GALLERY_ENTRIES as SHOWCASE_ENTRIES, STAGE_UNITS, readabilityEntries, type GalleryEntry } from './showcase';

registerEffects(GALLERY_EFFECTS);
const GALLERY_ENTRIES: GalleryEntry[] = [...SHOWCASE_ENTRIES, ...readabilityEntries(listEffects())];

const STEP = 1 / 60;
const META = { beatId: -1, rate: 1 };

interface Timeline {
  entry: GalleryEntry;
  t: number;
  fired: number;
  hidden: Set<string>;
}

interface GalleryApi {
  entries: string[];
  /** Judge frame per entry (readability entries). */
  peaks: Record<string, number>;
  select(id: string): void;
  /** Restarts the entry and simulates it to `t` seconds in fixed steps, then pauses. */
  seek(t: number): void;
  play(): void;
  pause(): void;
  setTimeScale(scale: number): void;
  stats(): ReturnType<VfxRuntime['stats']> | null;
  /** The live runtime (debugging from scripts). */
  runtime(): VfxRuntime | null;
}

declare global {
  interface Window {
    __vfxGallery?: GalleryApi;
  }
}

/**
 * VFX gallery (`?v2=1&dev=vfx`): every primitive, every element theme and the showcase effects
 * on a stand-in board, at a controllable time scale. URL: `entry=<id>`, `t=<s>` (seek and
 * freeze, for screenshots), `scale=<x>`, `tier=low|medium|high`, `hud=0`, `rm=1` (reduced
 * motion). `window.__vfxGallery` exposes the same controls to scripts.
 */
export function VfxGallery() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const [entryId, setEntryId] = useState(params.get('entry') ?? 'fireball');
  const [timeScale, setTimeScale] = useState(Number(params.get('scale') ?? 1) || 1);
  const [paused, setPaused] = useState(params.has('t'));
  const [loop, setLoop] = useState(true);
  const [reduced, setReduced] = useState(params.get('rm') === '1');
  const [hud, setHud] = useState(params.get('hud') !== '0');
  const tier = useQuality((s) => s.tier);
  const [stats, setStats] = useState('');
  const cues = useMemo(() => new CueBus(), []);
  const clock = useMemo(() => new GameClock(), []);
  const runtimeRef = useRef<VfxRuntime | null>(null);
  const entry = GALLERY_ENTRIES.find((e) => e.id === entryId) ?? GALLERY_ENTRIES[0];
  const timeline = useRef<Timeline>({ entry, t: 0, fired: 0, hidden: new Set() });
  const overlayTime = useCallback(() => timeline.current.t, []);
  const [hidden, setHidden] = useState<readonly string[]>([]);
  const [shatterTemplate, setShatterTemplate] = useState<Object3D | null>(null);
  const pendingSeek = useRef<number | null>(params.has('t') ? Number(params.get('t')) : null);

  useEffect(() => {
    const forced = params.get('tier') as QualityTier | null;
    if (forced && forced in TIER_SETTINGS) useQuality.setState({ tier: forced, settings: TIER_SETTINGS[forced] });
  }, [params]);

  const restart = useCallback(
    (next: GalleryEntry) => {
      timeline.current = { entry: next, t: 0, fired: 0, hidden: new Set() };
      runtimeRef.current?.clear();
      runtimeRef.current?.reseed(1);
      clock.clearHolds();
      setHidden([]);
    },
    [clock],
  );

  const select = useCallback(
    (id: string) => {
      const next = GALLERY_ENTRIES.find((e) => e.id === id);
      if (!next) return;
      setEntryId(id);
      restart(next);
    },
    [restart],
  );

  useEffect(() => {
    clock.setBaseScale(paused ? 0 : timeScale);
  }, [clock, paused, timeScale]);

  /** One simulation step: timeline actions, then the runtime. */
  const step = useCallback(
    (dt: number) => {
      const tl = timeline.current;
      const runtime = runtimeRef.current;
      if (!runtime) return;
      tl.t += dt;
      const actions = tl.entry.actions;
      while (tl.fired < actions.length && actions[tl.fired].at <= tl.t) {
        const a = actions[tl.fired];
        tl.fired += 1;
        if (a.kind === 'fx') runtime.play({ effect: a.effect, source: a.source ?? null, targets: a.targets ?? [], element: a.element });
        else if (a.kind === 'number') cues.emit({ name: 'number.float', params: { target: a.target, value: a.value, kind: a.numberKind, variant: a.variant } }, META);
        else if (a.kind === 'aim') cues.emit({ name: 'aim.show', params: { from: a.from, to: a.to as TargetRef, duration: a.duration, style: a.style, element: null } }, META);
        else if (a.kind === 'shieldPop') {
          cues.emit({ name: 'unit.shieldPop', params: { unit: a.unit as Extract<EntityRef, { kind: 'unit' }> } }, META);
          runtime.play({ effect: 'keyword.divineShield.pop', targets: [a.unit] });
        }
        else if (a.kind === 'die') {
          const unit = a.unit as Extract<EntityRef, { kind: 'unit' }>;
          runtime.onUnitDie(unit, DEFAULT_CRACK_FOR, 1, a.art ?? GALLERY_DEATH_ART);
          tl.hidden.add(entityKey(unit));
          setHidden([...tl.hidden]);
        }
      }
      runtime.update(dt);
      if (loop && tl.t >= tl.entry.length + 0.5) restart(tl.entry);
    },
    [cues, loop, restart],
  );

  const seek = useCallback(
    (t: number) => {
      restart(timeline.current.entry);
      setPaused(true);
      clock.setBaseScale(1);
      let left = t;
      while (left > 1e-6) {
        const dt = clock.advance(Math.min(STEP, left));
        left -= STEP;
        step(dt);
      }
      clock.setBaseScale(0);
    },
    [clock, restart, step],
  );

  useEffect(() => {
    window.__vfxGallery = {
      entries: GALLERY_ENTRIES.map((e) => e.id),
      peaks: Object.fromEntries(GALLERY_ENTRIES.filter((e) => e.peak !== undefined).map((e) => [e.id, e.peak as number])),
      select,
      seek,
      play: () => setPaused(false),
      pause: () => setPaused(true),
      setTimeScale: (s) => setTimeScale(s),
      stats: () => runtimeRef.current?.stats() ?? null,
      runtime: () => runtimeRef.current,
    };
    return () => {
      delete window.__vfxGallery;
    };
  }, [seek, select]);

  const onRuntime = useCallback((rt: VfxRuntime | null) => {
    runtimeRef.current = rt;
  }, []);

  const driver = useCallback(
    (realDt: number) => {
      if (pendingSeek.current !== null && runtimeRef.current) {
        const t = pendingSeek.current;
        pendingSeek.current = null;
        seek(t);
        return;
      }
      const dt = clock.advance(realDt);
      if (dt > 0) step(dt);
      const s = runtimeRef.current?.stats();
      if (s && hud) setStats(`t ${timeline.current.t.toFixed(2)} s · effects ${s.effects} · quads ${s.quads} · projectiles ${s.projectiles} · particle budget ${s.particles} · tier ${tier}`);
    },
    [clock, hud, seek, step, tier],
  );

  const groups = ['Showcase', 'Themes', 'Primitives', 'Readability'] as const;
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#120F2E' }}>
      <CanvasHost>
        <GalleryDriver onFrame={driver} />
        <CameraRig cues={cues} reducedMotion={reduced} />
        <GalleryStage hidden={hidden} />
        {entry.overlays ? <OverlayShowcase time={overlayTime} /> : null}
        <Suspense fallback={null}>
          <ShatterTemplate onLoad={setShatterTemplate} />
        </Suspense>
        <VfxStage cues={cues} clock={clock} reducedMotion={reduced} colorBlind={false} onRuntime={onRuntime} manual shatterTemplate={shatterTemplate} art={galleryArt} />
      </CanvasHost>
      {hud ? (
        <div style={panel}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong>VFX gallery</strong>
            <button type="button" style={btn} onClick={() => setHud(false)}>
              hide
            </button>
          </div>
          {groups.map((g) => (
            <div key={g}>
              <div style={{ opacity: 0.6, marginTop: 6 }}>{g}</div>
              {GALLERY_ENTRIES.filter((e) => e.group === g).map((e) => (
                <button key={e.id} type="button" style={{ ...btn, ...(e.id === entry.id ? active : null) }} onClick={() => select(e.id)}>
                  {e.label}
                </button>
              ))}
            </div>
          ))}
          <div style={{ marginTop: 8 }}>
            speed{' '}
            {[0.1, 0.25, 0.5, 1, 2].map((s) => (
              <button key={s} type="button" style={{ ...btn, ...(s === timeScale ? active : null) }} onClick={() => setTimeScale(s)}>
                {s}×
              </button>
            ))}
          </div>
          <div style={{ marginTop: 4 }}>
            <button type="button" style={btn} onClick={() => setPaused((p) => !p)}>
              {paused ? 'play' : 'pause'}
            </button>
            <button type="button" style={btn} onClick={() => restart(entry)}>
              replay
            </button>
            <label style={{ marginLeft: 6 }}>
              <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} /> loop
            </label>
            <label style={{ marginLeft: 6 }}>
              <input type="checkbox" checked={reduced} onChange={(e) => setReduced(e.target.checked)} /> reduced motion
            </label>
          </div>
          <div style={{ marginTop: 4 }}>
            tier{' '}
            {(['low', 'medium', 'high'] as const).map((t) => (
              <button key={t} type="button" style={{ ...btn, ...(t === tier ? active : null) }} onClick={() => useQuality.setState({ tier: t, settings: TIER_SETTINGS[t] })}>
                {t}
              </button>
            ))}
          </div>
          <div style={{ marginTop: 6, opacity: 0.7, fontSize: 10 }}>{stats}</div>
        </div>
      ) : null}
    </div>
  );
}

/** Card art of the stand-in tokens that die in the gallery. */
const GALLERY_DEATH_ART = 'earth-golem';
const galleryArt: ArtProvider = (key) => cardArtCache().acquire(key, 512);

/** Loads the pre-fractured token (the real board passes the same scene). */
function ShatterTemplate({ onLoad }: { onLoad: (root: Object3D) => void }) {
  const gltf = useModel('pieces.token.shatter');
  useEffect(() => onLoad(gltf.scene), [gltf.scene, onLoad]);
  return null;
}

function GalleryDriver({ onFrame }: { onFrame: (dt: number) => void }) {
  useFrame((_, dt) => onFrame(dt));
  return null;
}

/** Pale moonstone table with stand-in tokens and heroes registered as anchors. */
function GalleryStage({ hidden }: { hidden: readonly string[] }) {
  return (
    <>
      <color attach="background" args={['#1B1440']} />
      <hemisphereLight args={['#D9DCF2', '#3A2C6E', 1.1]} />
      <directionalLight position={[4, 12, 6]} intensity={1.5} color="#FFF1D0" />
      <directionalLight position={[-6, 6, -8]} intensity={0.5} color="#7FE3FF" />
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.01, 0]}>
        <planeGeometry args={[40, 30]} />
        <meshStandardMaterial color="#2A2158" roughness={1} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, 0.2]}>
        <circleGeometry args={[9.5, 64]} />
        <meshStandardMaterial color="#A9A6C4" roughness={0.95} />
      </mesh>
      {SIDES.map((side) =>
        STAGE_UNITS[side].map((id, i) => (
          <StandIn key={id} anchor={`unit:${id}`} side={side} position={unitPosition(side, i, STAGE_UNITS[side].length)} radius={TOKEN.diameter / 2} height={TOKEN.height} hidden={hidden.includes(`unit:${id}`)} tilt={pieceTilt('token', side)} />
        )),
      )}
      {SIDES.map((side) => (
        <StandIn key={side} anchor={`hero:${side}`} side={side} position={heroPosition(side)} radius={HERO.diameter / 2} height={HERO.height} hidden={false} tilt={pieceTilt('hero', side)} />
      ))}
    </>
  );
}

const SIDE_TINT: Record<Side, string> = { self: '#2EE6D6', opponent: '#E83FCB' };

/** A board piece stand-in, tilted toward the camera like the real token / medallion (pieceTilt; anchor at the base). */
function StandIn({ anchor, side, position, radius, height, hidden, tilt }: { anchor: string; side: Side; position: readonly [number, number, number]; radius: number; height: number; hidden: boolean; tilt: PieceTilt }) {
  const ref = useRef<Group>(null);
  useEffect(() => {
    if (!ref.current || hidden) return;
    return registerAnchor(anchor, ref.current);
  }, [anchor, hidden]);
  return (
    <group ref={ref} position={[position[0], position[1], position[2]]} visible={!hidden}>
      <group position-y={tilt.lift} rotation-x={tilt.angle}>
        <mesh position={[0, height / 2, 0]}>
          <cylinderGeometry args={[radius, radius * 1.04, height, 48]} />
          <meshStandardMaterial color="#C9A24B" metalness={0.55} roughness={0.35} />
        </mesh>
        <mesh position={[0, height + 0.002, 0]} rotation-x={-Math.PI / 2}>
          <circleGeometry args={[radius * 0.86, 48]} />
          <meshStandardMaterial color={side === 'self' ? '#3B4F7A' : '#5A2F5E'} roughness={0.8} />
        </mesh>
      </group>
      <mesh position={[0, 0.012, 0]} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[radius * 1.05, radius * 1.16, 48]} />
        <meshBasicMaterial color={SIDE_TINT[side]} toneMapped={false} />
      </mesh>
    </group>
  );
}

const panel: React.CSSProperties = {
  position: 'absolute',
  top: 8,
  left: 8,
  width: 250,
  maxHeight: 'calc(100% - 16px)',
  overflowY: 'auto',
  padding: 8,
  background: 'rgba(14, 10, 36, 0.82)',
  color: '#E8E6F5',
  font: '11px/1.35 system-ui, sans-serif',
  borderRadius: 6,
};
const btn: React.CSSProperties = {
  margin: '2px 3px 0 0',
  padding: '2px 6px',
  background: '#2B2460',
  color: '#E8E6F5',
  borderWidth: 1,
  borderStyle: 'solid',
  borderColor: '#4B3F98',
  borderRadius: 4,
  font: 'inherit',
  cursor: 'pointer',
};
const active: React.CSSProperties = { background: '#6B4BD8', borderColor: '#B9A6FF' };

export default VfxGallery;
