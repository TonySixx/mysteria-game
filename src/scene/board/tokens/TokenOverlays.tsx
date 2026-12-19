import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type { BufferGeometry, Mesh } from 'three';
import { sameEntity, type EntityRef } from '../../../domain/entities';
import { useMatch } from '../../../match/react/matchContext';
import { prefersReducedMotion, useSettings } from '../../../settings/settingsStore';
import {
  createDivineShieldMaterial,
  createFrostShellMaterial,
  overlayGeometry,
  type OverlayGeometryKind,
  type OverlayMaterial,
} from '../../../vfx/runtime/persistent/overlayMaterials';
import type { OverlayEvent } from '../boardUi';
import { useBoardUi } from '../hooks';
import { damp } from '../shared/springs';
import { keywordGeometry, keywordMaterial, type KeywordIcon } from './keywordIcons';

/** The pop (shield broken, ice shattered): `uAmount` 1 → 2 over this many game seconds, then hidden. */
export const OVERLAY_POP_S = 0.35;
/** Same, with reduced motion: a short break, no lingering flash. */
export const OVERLAY_POP_REDUCED_S = 0.18;

interface OverlayState {
  /** Seconds into the pop, or −1. */
  pop: number;
  /** Popped while the keyword is still on the presented unit: stay hidden until it goes. */
  popped: boolean;
}

/**
 * One persistent keyword overlay on a token (ARCHITECTURE §7: the board owns the mesh and its
 * life, the VFX runtime the look). Grows in when the keyword comes, damps out on a quiet removal,
 * and plays the pop when the VFX runtime says the keyword broke (`VfxHost.overlay … 'pop'`).
 */
function KeywordOverlay({
  on,
  unit,
  overlay,
  geometry,
  create,
}: {
  on: boolean;
  unit: EntityRef;
  overlay: OverlayEvent['overlay'];
  geometry: OverlayGeometryKind;
  create: () => OverlayMaterial;
}) {
  const controller = useMatch();
  const ui = useBoardUi();
  const reduced = prefersReducedMotion(useSettings((s) => s.reducedMotion));
  const material = useMemo(() => create(), [create]);
  const mesh = useRef<Mesh<BufferGeometry, OverlayMaterial>>(null);
  const live = useRef({ on, reduced });
  const st = useRef<OverlayState>({ pop: -1, popped: false });

  useEffect(() => {
    live.current = { on, reduced };
    if (!on) st.current.popped = false;
  }, [on, reduced]);
  useEffect(() => () => material.dispose(), [material]);
  useEffect(
    () =>
      ui.overlays.on('overlay', (e) => {
        const m = mesh.current;
        if (!m || e.overlay !== overlay || !sameEntity(e.target, unit)) return;
        const u = m.material.uniforms;
        if (e.action === 'hit') u.uHit.value = 1;
        else if (e.action === 'gain') st.current.popped = false;
        else if (u.uAmount.value > 0.05) {
          st.current.pop = 0;
          st.current.popped = true;
        }
      }),
    [ui, overlay, unit],
  );

  useFrame((state) => {
    const m = mesh.current;
    if (!m) return;
    const dt = controller.clock.delta;
    const u = m.material.uniforms;
    const s = st.current;
    u.uTime.value = state.clock.elapsedTime;
    u.uHit.value = Math.max(0, u.uHit.value - dt * 6);
    if (s.pop >= 0) {
      s.pop += dt;
      const len = live.current.reduced ? OVERLAY_POP_REDUCED_S : OVERLAY_POP_S;
      u.uAmount.value = 1 + Math.min(1, s.pop / len);
      if (s.pop >= len) {
        s.pop = -1;
        u.uAmount.value = 0;
      }
    } else {
      const want = live.current.on && !s.popped ? 1 : 0;
      u.uAmount.value = damp(u.uAmount.value, want, want ? 6 : 12, dt);
    }
    m.visible = u.uAmount.value > 0.01;
  });

  return <mesh ref={mesh} geometry={overlayGeometry(geometry)} material={material} renderOrder={40} visible={false} />;
}

/** Golden hex-lattice bubble (Divine Shield). */
export function DivineShield({ on, unit }: { on: boolean; unit: EntityRef }) {
  return <KeywordOverlay on={on} unit={unit} overlay="divineShield" geometry="shield" create={createDivineShieldMaterial} />;
}

/** Ice shell over a frozen unit. */
export function FrostShell({ on, unit }: { on: boolean; unit: EntityRef }) {
  return <KeywordOverlay on={on} unit={unit} overlay="frostShell" geometry="shell" create={createFrostShellMaterial} />;
}

/** Badge places on the seal's far rim (token space), clear of the rarity stone at 12 o'clock. */
const BADGE_SLOTS = [150, 30, 124, 56].map((deg) => {
  const a = (deg * Math.PI) / 180;
  return [Math.cos(a) * 0.74, 0.27, -Math.sin(a) * 0.74] as [number, number, number];
});

/** Keyword state badges (review M4): see keywordIcons. Lies on the seal, tilts with it. */
export function KeywordBadges({ icons }: { icons: readonly KeywordIcon[] }) {
  const material = keywordMaterial();
  return (
    <>
      {icons.slice(0, BADGE_SLOTS.length).map((icon, i) => (
        <mesh key={icon} geometry={keywordGeometry(icon)} material={material} position={BADGE_SLOTS[i]} scale={0.32} renderOrder={41} />
      ))}
    </>
  );
}
