import { useFrame } from '@react-three/fiber';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Vector3, type Group } from 'three';
import { BackdropCard, type BackdropCardFace } from '../../scene/backdrops/shared/BackdropCard';
import type { BackdropGrade, BackdropUniforms } from '../../scene/backdrops/shared/backdropMaterials';
import { setPosition, setRotation, setScale, writeRef } from '../../scene/backdrops/shared/backdropRuntime';
import { PackModel } from '../../scene/backdrops/pack/PackModel';
import { cardProgressAt, OPEN_TIMELINE, packPoseAt } from '../../scene/backdrops/pack/packRuntime';
import { BACK_DROP, DEMO_REVEAL, PACK_SCALE, SLOT_SCALE, type PackVariant } from '../../scene/backdrops/pack/packSpec';
import { PackStage, type StageAnchors } from '../../scene/backdrops/pack/PackStage';
import { RevealFx } from '../../scene/backdrops/pack/RevealFx';

/** Demo loop: closed (idle) → opening → reveal held → restart. */
const LOOP = { idle: 1.2, hold: 5.5 };
const LOOP_LENGTH = LOOP.idle + 4.4 + LOOP.hold;
/** Time of the reveal frame that matches pack-opening.png (cards in place, light at full). */
const REVEAL_TIME = LOOP.idle + 4.2;
/** Card-back drop (s on the opening clock): rise to the presentation pose, hold, settle at slot3. */
const BACK = { rise: [2.9, 3.4], settle: [3.9, 4.3] } as const;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => x * x * (3 - 2 * x);
const range = (t: number, [a, b]: readonly [number, number]) => clamp01((t - a) / (b - a));
const tmp = new Vector3();
const CARD_BACK_FACE: BackdropCardFace = { rarity: 'common', type: 'unit', art: null };

interface RevealCardProps {
  face: BackdropCardFace;
  index: number;
  anchors: StageAnchors;
  uniforms: BackdropUniforms;
  localTime: (t: number) => number;
}

/** One card leaving the tome: rises along an arc from cardEmit to its slot, grows, flips face up. */
function RevealCard({ face, index, anchors, uniforms, localTime }: RevealCardProps) {
  const group = useRef<Group>(null);
  const slot = anchors.slots[index];
  const emit = anchors.cardEmit;
  useFrame(() => {
    const g = group.current;
    if (!g || !slot || !emit) return;
    const t = localTime(uniforms.uTime.value);
    const p = cardProgressAt(t, index, DEMO_REVEAL.length);
    g.visible = p > 0;
    const k = 1 - Math.pow(1 - p, 3);
    tmp.lerpVectors(emit, slot.position, k);
    setPosition(g, tmp.x, tmp.y + Math.sin(Math.PI * k) * 1.2 + Math.sin(t * 1.1 + index) * 0.05 * k, tmp.z);
    setScale(g, SLOT_SCALE[index] * (0.35 + 0.65 * k));
    const yaw = 2 * Math.atan2(slot.quaternion.y, slot.quaternion.w);
    const flip = smooth(clamp01((p - 0.6) / 0.4));
    const settle = (1 - k) * 0.5;
    setRotation(g, settle * 0.8 + Math.sin(t * 1.3 + index) * 0.02, yaw + Math.PI * (1 - flip) + Math.sin(t * 0.7 + index) * 0.03, (index % 2 ? 1 : -1) * settle * 0.3, 'YXZ');
  });
  return (
    <group ref={group} visible={false}>
      <BackdropCard face={face} artSize={1024} backSize={1024} />
    </group>
  );
}

/** Occasional card-back drop: rises to the front-centre presentation pose, then settles at slot3. */
function BackDropCard({ anchors, uniforms, localTime }: { anchors: StageAnchors; uniforms: BackdropUniforms; localTime: (t: number) => number }) {
  const group = useRef<Group>(null);
  const slot = anchors.slots[3];
  const emit = anchors.cardEmit;
  const show = useMemo(() => anchors.backDrop ?? new Vector3(...BACK_DROP.position), [anchors]);
  useFrame(() => {
    const g = group.current;
    if (!g || !slot || !emit) return;
    const t = localTime(uniforms.uTime.value);
    const rise = smooth(range(t, BACK.rise));
    const settle = smooth(range(t, BACK.settle));
    g.visible = t > BACK.rise[0];
    tmp.lerpVectors(emit, show, rise).lerp(slot.position, settle);
    setPosition(g, tmp.x, tmp.y + Math.sin(t * 1.2) * 0.05, tmp.z);
    setScale(g, (0.4 + 0.6 * rise) * (BACK_DROP.scale + (SLOT_SCALE[3] - BACK_DROP.scale) * settle));
    const yaw = 2 * Math.atan2(slot.quaternion.y, slot.quaternion.w);
    // the back faces the camera: model turned by π, spinning in during the rise
    setRotation(g, 0, Math.PI + yaw * settle + (1 - rise) * Math.PI * 2, 0, 'YXZ');
  });
  return (
    <group ref={group} visible={false}>
      <BackdropCard face={CARD_BACK_FACE} backSize={1024} />
    </group>
  );
}

interface FxState {
  burst: number;
  tome: number;
  ribbons: number;
  swirls: [number, number];
}

const q = (x: number) => Math.round(clamp01(x) * 20) / 20;

function RevealLayer({
  uniforms,
  motion,
  anchors,
  variant,
  time,
  backDrop,
}: {
  uniforms: BackdropUniforms;
  motion: number;
  anchors: StageAnchors;
  variant: PackVariant;
  time: number | null;
  backDrop: boolean;
}) {
  // loop the sequence on the backdrop clock; `time` pins one frame (screenshots)
  const localTime = useCallback((t: number) => (time !== null ? time : motion ? t % LOOP_LENGTH : REVEAL_TIME) - LOOP.idle, [time, motion]);
  const poseAt = useCallback((t: number) => packPoseAt(localTime(t)), [localTime]);
  const [fx, setFx] = useState<FxState>({ burst: 0, tome: 0, ribbons: 0, swirls: [0, 0] });
  useFrame(() => {
    const t = localTime(uniforms.uTime.value);
    const n = DEMO_REVEAL.length;
    const next: FxState = {
      tome: q((t - 1.0) / 0.6) * (1 - 0.4 * q((t - 3.0) / 1.0)),
      burst: q((cardProgressAt(t, 0, n) - 0.7) / 0.3),
      ribbons: q((t - 1.3) / 0.9),
      swirls: [q((cardProgressAt(t, 1, n) - 0.6) / 0.4), q((cardProgressAt(t, 2, n) - 0.6) / 0.4)],
    };
    if (next.burst !== fx.burst || next.tome !== fx.tome || next.ribbons !== fx.ribbons || next.swirls[0] !== fx.swirls[0] || next.swirls[1] !== fx.swirls[1]) setFx(next);
  });
  const pack = anchors.pack;
  const centre = anchors.slots[0]?.position;
  const sides = useMemo(() => anchors.slots.slice(1, 3).map((s) => s.position), [anchors]);
  if (!pack || !centre) return null;
  return (
    <>
      <group position={pack.position} quaternion={pack.quaternion} scale={PACK_SCALE}>
        <PackModel variant={variant} uniforms={uniforms} poseAt={poseAt} />
      </group>
      {DEMO_REVEAL.map((face, i) => (
        <RevealCard key={i} face={face} index={i} anchors={anchors} uniforms={uniforms} localTime={localTime} />
      ))}
      {backDrop && <BackDropCard anchors={anchors} uniforms={uniforms} localTime={localTime} />}
      <RevealFx
        uniforms={uniforms}
        motion={motion}
        pack={pack.position}
        centre={centre}
        sides={sides}
        burst={fx.burst}
        burstRarity={DEMO_REVEAL[0].rarity}
        tome={fx.tome}
        ribbons={fx.ribbons}
        swirls={fx.swirls}
      />
    </>
  );
}

export interface PackOpenDemoProps {
  variant: PackVariant;
  /** Also drop a card back (settles at slot3). */
  backDrop?: boolean;
  /** Frozen frame (s on the demo clock; REVEAL_TIME = the reference frame); null = loop. */
  time: number | null;
  still?: number;
  grade?: Partial<BackdropGrade>;
  /** The parked modelled stage instead of the painted one. */
  modelled?: boolean;
  onReady?: () => void;
}

/** Dev demo of a 3-card pack opening on the stage (the real choreography is WP-STORE's). */
/** Phones: the camera sits close on the sealed tome and pulls back to the full shot as it opens. */
function FocusDriver({ focus, time }: { focus: { current: number }; time: number | null }) {
  useFrame((state) => {
    const phone = Math.min(state.size.width, state.size.height) <= 600;
    const t = (time !== null ? time : state.clock.elapsedTime % LOOP_LENGTH) - LOOP.idle;
    const k = Math.min(1, Math.max(0, (t - OPEN_TIMELINE.covers[0]) / 0.9));
    writeRef(focus, phone ? 1 - k * k * (3 - 2 * k) : 0);
  });
  return null;
}

export function PackOpenDemo({ variant, backDrop = false, time, still, grade, modelled, onReady }: PackOpenDemoProps) {
  const [anchors, setAnchors] = useState<StageAnchors | null>(null);
  const focus = useMemo(() => ({ current: 0 }), []);
  return (
    <PackStage still={still} grade={grade} onAnchors={setAnchors} onReady={onReady} focus={focus} modelled={modelled}>
      {(uniforms, motion) => (
        <>
          <FocusDriver focus={focus} time={time} />
          {anchors && <RevealLayer uniforms={uniforms} motion={motion} anchors={anchors} variant={variant} time={time} backDrop={backDrop} />}
        </>
      )}
    </PackStage>
  );
}
