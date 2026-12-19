import { Html } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, SMAA, Vignette } from '@react-three/postprocessing';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Color, MeshBasicMaterial, type Group, type Material } from 'three';
import { computeFraming } from '../../scene/camera/framing';
import { CARD, PROPS } from '../../scene/layout/dimensions';
import { createToonMaterial } from '../../scene/materials/toon';
import { CardBackAura } from '../../scene/cardBacks/CardBackAura';
import { listCardBacks } from '../../scene/cardBacks/registry';
import type { CardBackSlug, CardBackTextureSize } from '../../scene/cardBacks/types';
import { useCardBackMaterial } from '../../scene/cardBacks/useCardBackMaterial';
import { createCardGeometry } from './cardGeometry';
import styles from './CardBackGallery.module.css';

export type GalleryView = 'row' | 'focus' | 'context';

export interface GalleryOptions {
  view: GalleryView;
  slug: CardBackSlug;
  size: CardBackTextureSize;
  still: boolean;
  tilt: boolean;
  bloom: boolean;
}

let sharedGeometry: ReturnType<typeof createCardGeometry> | null = null;
const cardGeometry = () => (sharedGeometry ??= createCardGeometry());

let frontMaterial: Material | null = null;
let edgeMaterial: Material | null = null;
function faceMaterials(): [Material, Material] {
  frontMaterial ??= new MeshBasicMaterial({ color: new Color('#2A2060') });
  edgeMaterial ??= createToonMaterial({ color: '#E2B04A', emissive: '#3A2208' });
  return [frontMaterial, edgeMaterial];
}

interface CardProps {
  slug: CardBackSlug;
  size: CardBackTextureSize;
  still?: boolean;
  aura?: boolean;
  renderOrder?: number;
  children?: ReactNode;
}

/** One card (stand-in mesh with the `M_CardBack` contract) showing its back toward local −Z. */
function Card({ slug, size, still, aura = true, renderOrder = 0 }: CardProps) {
  const back = useCardBackMaterial(slug, { size, still });
  const [front, edge] = faceMaterials();
  const materials = useMemo(() => [front, back, edge], [front, back, edge]);
  return (
    <group>
      <mesh geometry={cardGeometry()} material={materials} renderOrder={renderOrder} />
      {aura && <CardBackAura slug={slug} renderOrder={renderOrder + 1} />}
    </group>
  );
}

/** Card group whose back faces +Z (toward a default camera) and tilts gently. */
function TiltingCard({ slug, size, still, tilt, phase, position, scale = 1, label }: {
  slug: CardBackSlug;
  size: CardBackTextureSize;
  still: boolean;
  tilt: boolean;
  phase: number;
  position: [number, number, number];
  scale?: number;
  label?: ReactNode;
}) {
  const ref = useRef<Group>(null);
  useFrame((state) => {
    const g = ref.current;
    if (!g) return;
    const t = state.clock.elapsedTime;
    g.rotation.y = Math.PI + (tilt ? Math.sin(t * 0.55 + phase) * 0.42 : 0);
    g.rotation.x = tilt ? Math.sin(t * 0.43 + phase * 1.7) * 0.2 : 0;
  });
  return (
    <group position={position} scale={scale}>
      <group ref={ref}>
        <Card slug={slug} size={size} still={still} />
      </group>
      {label && (
        <Html position={[0, -CARD.height / 2 - 0.18, 0]} center zIndexRange={[5, 0]}>
          {label}
        </Html>
      )}
    </group>
  );
}

function RowView({ opts }: { opts: GalleryOptions }) {
  const backs = listCardBacks();
  const commons = backs.filter((b) => b.rarity === 'common');
  const rest = backs.filter((b) => b.rarity !== 'common');
  const pitch = 2.05;
  const rows = [
    { list: commons, y: 1.42 },
    { list: rest, y: -1.62 },
  ];
  return (
    <>
      <RowCamera />
      {rows.map(({ list, y }) =>
        list.map((def, i) => (
          <TiltingCard
            key={def.slug}
            slug={def.slug}
            size={opts.size}
            still={opts.still}
            tilt={opts.tilt}
            phase={def.sortOrder * 0.9}
            position={[(i - (list.length - 1) / 2) * pitch, y, 0]}
            scale={0.92}
            label={
              <div className={styles.label} data-rarity={def.rarity}>
                <strong>{def.name}</strong>
                <span>{def.rarity}</span>
              </div>
            }
          />
        )),
      )}
    </>
  );
}

function RowCamera() {
  const { camera, size } = useThree();
  useEffect(() => {
    const aspect = size.width / size.height;
    const fov = 30;
    // Fit 5 cards (≈ 10.4 u) wide and two rows (≈ 6.4 u) tall.
    const halfV = (fov * Math.PI) / 360;
    const distH = 6.6 / 2 / Math.tan(halfV);
    const distW = 10.8 / 2 / (Math.tan(halfV) * aspect);
    camera.position.set(0, 0, Math.max(distH, distW));
    camera.lookAt(0, 0, 0);
    if ('fov' in camera) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }, [camera, size]);
  return null;
}

function FocusView({ opts }: { opts: GalleryOptions }) {
  const { camera, size } = useThree();
  const ref = useRef<Group>(null);
  useEffect(() => {
    const fov = 30;
    const halfV = (fov * Math.PI) / 360;
    const aspect = size.width / size.height;
    const dist = Math.max(2.9 / Math.tan(halfV) / 2, 2.2 / (Math.tan(halfV) * aspect));
    camera.position.set(0, 0, dist);
    camera.lookAt(0, 0, 0);
    if ('fov' in camera) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }, [camera, size]);
  useFrame((state) => {
    const g = ref.current;
    if (!g) return;
    const t = state.clock.elapsedTime;
    const px = opts.tilt ? Math.sin(t * 0.5) * 0.55 : 0;
    const py = opts.tilt ? Math.sin(t * 0.37 + 1.1) * 0.3 : 0;
    g.rotation.set(py, Math.PI + px, 0);
  });
  return (
    <group ref={ref}>
      <Card slug={opts.slug} size={opts.size} still={opts.still} />
    </group>
  );
}

function ContextCamera() {
  const { camera, size } = useThree();
  useEffect(() => {
    const f = computeFraming(size.width / size.height);
    camera.position.set(...f.position);
    camera.lookAt(...f.target);
    if ('fov' in camera) {
      camera.fov = f.fov;
      camera.updateProjectionMatrix();
    }
  }, [camera, size]);
  return null;
}

/** Group that follows the camera, so its children sit in camera space (like the hand rigs). */
function CameraSpace({ children }: { children: ReactNode }) {
  const ref = useRef<Group>(null);
  const { camera } = useThree();
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    g.position.copy(camera.position);
    g.quaternion.copy(camera.quaternion);
  });
  return <group ref={ref}>{children}</group>;
}

function OpponentHand({ opts, count = 6 }: { opts: GalleryOptions; count?: number }) {
  const { size } = useThree();
  const aspect = size.width / size.height;
  const dist = 5;
  const halfH = Math.tan((34 * Math.PI) / 360) * dist;
  const scale = 0.24;
  const spacing = CARD.width * scale * 0.82;
  return (
    <>
      {Array.from({ length: count }, (_, i) => {
        const k = i - (count - 1) / 2;
        const x = k * spacing;
        const y = halfH - CARD.height * scale * 0.32 + Math.abs(k) * k * 0 - Math.abs(k) * 0.012;
        return (
          <group key={i} position={[x * Math.min(1, aspect / 1.6), y, -dist + i * 0.002]} rotation={[0, 0, k * 0.07]} scale={scale}>
            {/* back toward the camera, card top pointing down (opponent side) */}
            <group rotation={[0, Math.PI, Math.PI]}>
              <Card slug={opts.slug} size={512} still={opts.still} aura={i === Math.floor(count / 2)} renderOrder={80} />
            </group>
          </group>
        );
      })}
    </>
  );
}

function DeckPile({ opts, side }: { opts: GalleryOptions; side: 1 | -1 }) {
  const cards = 14;
  return (
    <group position={[PROPS.deckX, 0, PROPS.deckZ * side]}>
      {Array.from({ length: cards }, (_, i) => (
        <group key={i} position={[Math.sin(i * 2.1) * 0.012, CARD.thickness * (i + 0.5), Math.cos(i * 1.7) * 0.012]} rotation={[-Math.PI / 2, 0, 0]}>
          <group rotation={[0, Math.PI, Math.sin(i * 3.3) * 0.012]}>
            <Card slug={opts.slug} size={512} still={opts.still || i < cards - 1} aura={i === cards - 1} />
          </group>
        </group>
      ))}
    </group>
  );
}

/** A hand card turning over and back (the back on a moving card at hand size). */
function FlippingHandCard({ opts }: { opts: GalleryOptions }) {
  const ref = useRef<Group>(null);
  const { size } = useThree();
  const dist = 5;
  const halfH = Math.tan((34 * Math.PI) / 360) * dist;
  const halfW = halfH * (size.width / size.height);
  useFrame((state) => {
    const g = ref.current;
    if (!g) return;
    const t = state.clock.elapsedTime;
    g.rotation.y = Math.PI + Math.sin(t * 0.6) * 1.1;
  });
  return (
    <group position={[-halfW * 0.55, -halfH + 0.62, -dist]} scale={0.52}>
      <group ref={ref}>
        <Card slug={opts.slug} size={opts.size} still={opts.still} renderOrder={80} />
      </group>
    </group>
  );
}

function Table() {
  const top = useMemo(() => new MeshBasicMaterial({ color: new Color('#8F97BD') }), []);
  const inlay = useMemo(() => new MeshBasicMaterial({ color: new Color('#5A6192') }), []);
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} material={inlay}>
        <planeGeometry args={[22, 14]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.005, 0]} material={top}>
        <planeGeometry args={[20, 12.4]} />
      </mesh>
    </group>
  );
}

function ContextView({ opts }: { opts: GalleryOptions }) {
  return (
    <>
      <ContextCamera />
      <Table />
      <DeckPile opts={opts} side={1} />
      <DeckPile opts={opts} side={-1} />
      <CameraSpace>
        <OpponentHand opts={opts} />
        <FlippingHandCard opts={opts} />
      </CameraSpace>
    </>
  );
}

export function GalleryScene({ opts, lowTier }: { opts: GalleryOptions; lowTier: boolean }) {
  return (
    <>
      <color attach="background" args={['#120F2E']} />
      <hemisphereLight args={['#6B5BB0', '#3A3F66', 0.9]} />
      <directionalLight position={[3, 6, 8]} intensity={2.2} color="#FFF4E0" />
      {opts.view === 'row' && <RowView opts={opts} />}
      {opts.view === 'focus' && <FocusView opts={opts} />}
      {opts.view === 'context' && <ContextView opts={opts} />}
      {opts.bloom && !lowTier && (
        <EffectComposer multisampling={0}>
          <SMAA />
          <Bloom mipmapBlur luminanceThreshold={0.8} luminanceSmoothing={0.1} intensity={0.9} levels={6} />
          <Vignette offset={0.3} darkness={0.55} />
        </EffectComposer>
      )}
    </>
  );
}
