import { PerspectiveCamera } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Color, Mesh, MeshBasicMaterial, Vector3, type Group, type Material, type Object3D } from 'three';
import { getModel } from '../../scene/assets/modelRegistry';
import { useModel } from '../../scene/assets/useModel';
import { computeFraming } from '../../scene/camera/framing';
import { CARD, PROPS } from '../../scene/layout/dimensions';
import { createToonMaterial } from '../../scene/materials/toon';
import { CardBackAura } from '../../scene/cardBacks/CardBackAura';
import { listCardBacks } from '../../scene/cardBacks/registry';
import type { CardBackSlug, CardBackTextureSize } from '../../scene/cardBacks/types';
import { useCardBackMaterial } from '../../scene/cardBacks/useCardBackMaterial';
import { createCardGeometry } from './cardGeometry';
import { labelElement } from './labels';
import { disposePrepared, outlineResolution, prepareModel } from '../models/prepare';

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

/** The real card (WP-ASSET-PIECES); the local stand-in slab is used while it loads or if absent. */
const CARD_MODEL = 'pieces.card';
const hasCardModel = () => getModel(CARD_MODEL) !== undefined;

/** Puts `material` on the back face (node `card__back` / `deck__back`, slot `M_CardBack`) of a prepared clone. */
function setBackMaterial(root: Object3D, material: Material): number {
  let found = 0;
  root.traverse((obj) => {
    if (!(obj instanceof Mesh) || obj.userData.outlineHull === true) return;
    const slot = (Array.isArray(obj.material) ? obj.material[0] : obj.material)?.userData.gltfName;
    if (obj.name === 'card__back' || obj.name === 'deck__back' || slot === 'M_CardBack') {
      obj.material = material;
      found += 1;
    }
  });
  return found;
}

/** `pieces.card` with the dev viewer's toon look and the card-back material on `card__back`. */
function ModelCard({ back, renderOrder }: { back: Material; renderOrder: number }) {
  const gltf = useModel(CARD_MODEL);
  const root = useMemo(() => {
    const r = prepareModel(gltf.scene, { mode: 'toon', art: null, outlineWidthPx: 2 });
    if (setBackMaterial(r, back) === 0) console.warn('[cardbacks] pieces.card has no card__back / M_CardBack mesh');
    r.traverse((o) => {
      if (o instanceof Mesh && o.userData.outlineHull !== true) o.renderOrder = renderOrder;
    });
    return r;
  }, [gltf.scene, back, renderOrder]);
  useEffect(() => () => disposePrepared(root), [root]);
  useFrame((state) => {
    outlineResolution.value.set(state.size.width * state.viewport.dpr, state.size.height * state.viewport.dpr);
  });
  return <primitive object={root} />;
}

function StandInCard({ back, renderOrder }: { back: Material; renderOrder: number }) {
  const [front, edge] = faceMaterials();
  const materials = useMemo(() => [front, back, edge], [front, back, edge]);
  return <mesh geometry={cardGeometry()} material={materials} renderOrder={renderOrder} />;
}

/** One card showing its back toward local −Z (card GLB contract: front +Z, top +Y). */
function Card({ slug, size, still, aura = true, renderOrder = 0 }: CardProps) {
  const back = useCardBackMaterial(slug, { size, still });
  const standIn = <StandInCard back={back} renderOrder={renderOrder} />;
  return (
    <group>
      {hasCardModel() ? (
        <Suspense fallback={standIn}>
          <ModelCard back={back} renderOrder={renderOrder} />
        </Suspense>
      ) : (
        standIn
      )}
      {aura && <CardBackAura slug={slug} renderOrder={renderOrder + 1} />}
    </group>
  );
}

/** Card group whose back faces +Z (toward a default camera) and tilts gently. */
function TiltingCard({ slug, size, still, tilt, phase, position, scale = 1 }: {
  slug: CardBackSlug;
  size: CardBackTextureSize;
  still: boolean;
  tilt: boolean;
  phase: number;
  position: [number, number, number];
  scale?: number;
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
          />
        )),
      )}
      <LabelProjector
        anchors={rows.flatMap(({ list, y }) =>
          list.map((def, i) => ({ key: def.slug, at: [(i - (list.length - 1) / 2) * pitch, y - CARD.height * 0.46 - 0.12, 0] as const })),
        )}
      />
    </>
  );
}

/** Moves the DOM labels (CardBackGallery) under their cards every frame. */
function LabelProjector({ anchors }: { anchors: { key: string; at: readonly [number, number, number] }[] }) {
  const v = useMemo(() => new Vector3(), []);
  useFrame((state) => {
    const { width, height } = state.size;
    for (const a of anchors) {
      const el = labelElement(a.key);
      if (!el) continue;
      v.set(a.at[0], a.at[1], a.at[2]).project(state.camera);
      el.style.transform = `translate3d(${((v.x + 1) / 2) * width}px, ${((1 - v.y) / 2) * height}px, 0) translate(-50%, 0)`;
      el.style.opacity = '1';
    }
  });
  return null;
}

/** Straight-on camera at a distance that fits `width` × `height` world units. */
function FitCamera({ width, height, fov = 30 }: { width: number; height: number; fov?: number }) {
  const size = useThree((s) => s.size);
  const aspect = size.width / size.height;
  const halfV = (fov * Math.PI) / 360;
  const dist = Math.max(height / 2 / Math.tan(halfV), width / 2 / (Math.tan(halfV) * aspect));
  return <PerspectiveCamera makeDefault fov={fov} near={0.5} far={200} position={[0, 0, dist]} />;
}

function RowCamera() {
  // Five cards (≈ 10.4 u) wide and two rows (≈ 6.4 u) tall.
  return <FitCamera width={10.8} height={6.6} />;
}

function FocusView({ opts }: { opts: GalleryOptions }) {
  const ref = useRef<Group>(null);
  useFrame((state) => {
    const g = ref.current;
    if (!g) return;
    const t = state.clock.elapsedTime;
    const px = opts.tilt ? Math.sin(t * 0.5) * 0.55 : 0;
    const py = opts.tilt ? Math.sin(t * 0.37 + 1.1) * 0.3 : 0;
    g.rotation.set(py, Math.PI + px, 0);
  });
  return (
    <>
      <FitCamera width={2.6} height={2.9} />
      <group ref={ref}>
        <Card slug={opts.slug} size={opts.size} still={opts.still} />
      </group>
    </>
  );
}

/** The match camera (same framing as the real board). */
function ContextCamera() {
  const size = useThree((s) => s.size);
  const f = computeFraming(size.width / size.height);
  return <PerspectiveCamera makeDefault fov={f.fov} near={0.5} far={200} position={f.position} onUpdate={(c) => c.lookAt(...f.target)} />;
}

/** Group that follows the camera, so its children sit in camera space (like the hand rigs). */
function CameraSpace({ children }: { children: ReactNode }) {
  const ref = useRef<Group>(null);
  useFrame((state) => {
    const g = ref.current;
    if (!g) return;
    g.position.copy(state.camera.position);
    g.quaternion.copy(state.camera.quaternion);
  });
  return <group ref={ref}>{children}</group>;
}

function OpponentHand({ opts, count = 6 }: { opts: GalleryOptions; count?: number }) {
  const size = useThree((s) => s.size);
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

const DECK_MODEL = 'pieces.deck';

/** `pieces.deck` (WP-ASSET-PIECES) with the back on `deck__back`; the aura sits at `anchor__top`. */
function DeckModel({ back, slug }: { back: Material; slug: CardBackSlug }) {
  const gltf = useModel(DECK_MODEL);
  const [root, top] = useMemo(() => {
    const r = prepareModel(gltf.scene, { mode: 'toon', art: null, outlineWidthPx: 2 });
    if (setBackMaterial(r, back) === 0) console.warn('[cardbacks] pieces.deck has no deck__back / M_CardBack mesh');
    const anchor = r.getObjectByName('anchor__top');
    return [r, anchor ? anchor.position.toArray() : ([0, 0.29, 0] as [number, number, number])] as const;
  }, [gltf.scene, back]);
  useEffect(() => () => disposePrepared(root), [root]);
  return (
    <>
      <primitive object={root} />
      <group position={top}>
        <CardBackAura slug={slug} facing="+y" renderOrder={1} />
      </group>
    </>
  );
}

/** Stand-in stack of card slabs while `pieces.deck` loads or if it is absent. */
function StandInDeck({ opts }: { opts: GalleryOptions }) {
  const cards = 14;
  return (
    <>
      {Array.from({ length: cards }, (_, i) => (
        <group key={i} position={[Math.sin(i * 2.1) * 0.012, CARD.thickness * (i + 0.5), Math.cos(i * 1.7) * 0.012]} rotation={[-Math.PI / 2, 0, 0]}>
          <group rotation={[0, Math.PI, Math.sin(i * 3.3) * 0.012]}>
            <Card slug={opts.slug} size={512} still={opts.still || i < cards - 1} aura={i === cards - 1} />
          </group>
        </group>
      ))}
    </>
  );
}

function DeckPile({ opts, side }: { opts: GalleryOptions; side: 1 | -1 }) {
  const back = useCardBackMaterial(opts.slug, { size: 512, still: opts.still });
  const standIn = <StandInDeck opts={opts} />;
  // The top card's head points away from its owner: the opponent's deck is turned around.
  return (
    <group position={[PROPS.deckX, 0, PROPS.deckZ * side]} rotation={[0, side === 1 ? 0 : Math.PI, 0]}>
      {getModel(DECK_MODEL) !== undefined ? (
        <Suspense fallback={standIn}>
          <DeckModel back={back} slug={opts.slug} />
        </Suspense>
      ) : (
        standIn
      )}
    </group>
  );
}

/** A hand card turning over and back (the back on a moving card at hand size). */
function FlippingHandCard({ opts }: { opts: GalleryOptions }) {
  const ref = useRef<Group>(null);
  const size = useThree((s) => s.size);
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

/**
 * The gallery content. Post-processing (bloom, Arcane grade, SMAA) and the tone curve come from
 * `CanvasHost` exactly as in the game, so what is judged here is what ships.
 */
export function GalleryScene({ opts }: { opts: GalleryOptions }) {
  return (
    <>
      <color attach="background" args={['#120F2E']} />
      <hemisphereLight args={['#6B5BB0', '#3A3F66', 0.9]} />
      <directionalLight position={[3, 6, 8]} intensity={2.2} color="#FFF4E0" />
      {opts.view === 'row' && <RowView opts={opts} />}
      {opts.view === 'focus' && <FocusView opts={opts} />}
      {opts.view === 'context' && <ContextView opts={opts} />}
    </>
  );
}
