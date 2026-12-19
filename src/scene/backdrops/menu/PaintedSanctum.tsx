import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { LinearFilter, PlaneGeometry, TextureLoader, Vector3, type Texture } from 'three';
import sceneUrl from '../../../assets/models/menu/painted/scene.webp';
import mapsUrl from '../../../assets/models/menu/painted/maps.webp';
import shadowUrl from '../../../assets/models/menu/painted/card-shadow.webp';
import paladinUrl from '../../../assets/models/menu/painted/card-paladin.webp';
import backUrl from '../../../assets/models/menu/painted/card-back.webp';
import dragonUrl from '../../../assets/models/menu/painted/card-dragon.webp';
import { useQuality } from '../../../quality/qualityStore';
import { prefersReducedMotion, useSettings } from '../../../settings/settingsStore';
import { markSrgb } from '../shared/backdropRuntime';
import { PAINTED_CARDS, PAINTED_GLOWS, type PaintedCardId } from './paintedLayout';
import {
  cardFloatAt,
  createPaintedUniforms,
  createParallaxState,
  fitPainted,
  paintedCardMaterial,
  paintedGlowMaterial,
  paintedMotesGeometry,
  paintedMotesMaterial,
  paintedSceneMaterial,
  parallaxFromGyro,
  parallaxFromPointer,
  tickPainted,
} from './paintedMaterials';

const CARD_URLS: Record<PaintedCardId, string> = { shadow: shadowUrl, paladin: paladinUrl, back: backUrl, dragon: dragonUrl };
const URLS = [sceneUrl, mapsUrl, ...PAINTED_CARDS.map((c) => CARD_URLS[c.id])];
const MOTE_COLORS = ['#7FF3FF', '#C58BFF', '#FFD27A', '#59E8FF'];
const GLOW_DEPTH = 0.5;

function noMips(texture: Texture): Texture {
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  return texture;
}

export interface PaintedSanctumProps {
  /** Frozen at this time (s): stills / dev shots. Reduced motion freezes at 0. */
  still?: number;
  /** Fixed parallax (−1..1 per axis) instead of pointer / gyro (dev shots). */
  parallax?: readonly [number, number];
  /** Called once the textures are in and the first frame is set up. */
  onReady?: () => void;
}

/**
 * The menu backdrop: the approved painting (the DOM shows it first and keeps it as the no-WebGL
 * fallback) brought to life in 2.5D — authored depth with pointer / gyro parallax, the four
 * floating cards as their own drifting layers, breathing crystal and rune glow, nebula drift,
 * twinkling stars and rising motes. Static under reduced motion.
 */
export function PaintedSanctum({ still, parallax, onReady }: PaintedSanctumProps) {
  const textures = useLoader(TextureLoader, URLS);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const ambient = useQuality((s) => s.settings.ambientFx);
  const reducedSetting = useSettings((s) => s.reducedMotion);
  const frozen = still !== undefined || prefersReducedMotion(reducedSetting);
  const state = useRef(createParallaxState());

  const uniforms = useMemo(() => createPaintedUniforms(), []);
  const quad = useMemo(() => new PlaneGeometry(1, 1), []);
  const scene = useMemo(() => {
    const [map, aux] = textures;
    const crystal = PAINTED_GLOWS.find((g) => g.id === 'crystal') ?? PAINTED_GLOWS[0];
    return paintedSceneMaterial(noMips(markSrgb(map)), noMips(aux), uniforms, crystal);
  }, [textures, uniforms]);
  const cards = useMemo(() => PAINTED_CARDS.map((card, i) => paintedCardMaterial(markSrgb(textures[2 + i]), uniforms, card)), [textures, uniforms]);
  const glows = useMemo(() => PAINTED_GLOWS.map((glow, i) => paintedGlowMaterial(uniforms, glow, GLOW_DEPTH, i * 2.1)), [uniforms]);
  const motes = useMemo(() => (ambient ? { geometry: paintedMotesGeometry(56, MOTE_COLORS), material: paintedMotesMaterial(uniforms) } : null), [ambient, uniforms]);

  useEffect(
    () => () => {
      quad.dispose();
      scene.dispose();
      for (const m of cards) m.dispose();
      for (const m of glows) m.dispose();
      motes?.geometry.dispose();
      motes?.material.dispose();
    },
    [quad, scene, cards, glows, motes],
  );

  useEffect(() => onReady?.(), [onReady]);
  useEffect(() => fitPainted(uniforms, size.width, size.height, dpr), [uniforms, size.width, size.height, dpr]);

  useEffect(() => {
    if (frozen || parallax) return;
    const parallaxState = state.current;
    const onPointer = (e: PointerEvent) => parallaxFromPointer(parallaxState, e.clientX, e.clientY, window.innerWidth, window.innerHeight, performance.now() / 1000);
    const onTilt = (e: DeviceOrientationEvent) => parallaxFromGyro(parallaxState, e.gamma, e.beta, performance.now() / 1000);
    window.addEventListener('pointermove', onPointer, { passive: true });
    window.addEventListener('deviceorientation', onTilt, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('deviceorientation', onTilt);
    };
  }, [frozen, parallax]);

  const float = useMemo(() => new Vector3(), []);
  useFrame((frame, dt) => {
    const time = still ?? (frozen ? 0 : frame.clock.elapsedTime);
    tickPainted(uniforms, state.current, time, dt, frozen ? 0 : 1, performance.now() / 1000, parallax);
    cards.forEach((m, i) => (frozen ? m.uniforms.uFloat.value.set(0, 0, 0) : m.uniforms.uFloat.value.copy(cardFloatAt(time, i, float))));
  });

  return (
    <group>
      <mesh geometry={quad} material={scene} frustumCulled={false} renderOrder={-10} />
      {glows.map((m) => (
        <mesh key={m.name} geometry={quad} material={m} frustumCulled={false} renderOrder={-9} />
      ))}
      {motes && <points geometry={motes.geometry} material={motes.material} frustumCulled={false} renderOrder={-8} />}
      {cards.map((m) => (
        <mesh key={m.name} geometry={quad} material={m} frustumCulled={false} renderOrder={-7} />
      ))}
    </group>
  );
}
