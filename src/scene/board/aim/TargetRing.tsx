import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type { BufferGeometry, Mesh } from 'three';
import { useSettings } from '../../../settings/settingsStore';
import { COLOR_BLIND } from '../../../ui/tokens';
import { flatQuadGeometry } from '../shared/geometry';
import { PALETTE } from '../shared/materials';
import { damp } from '../shared/springs';
import { createTargetRingMaterial, type TargetRingMaterial } from './targetRingMaterial';

export type TargetMark = 'none' | 'valid' | 'hot';

/**
 * Pulsing target ring lying on the board under a valid target (enemy: crosshair, friendly:
 * plus). Fades in/out instead of popping; `hot` while the aim snaps onto it.
 */
export function TargetRing({ mark, friendly, radius, y = 0.03 }: { mark: TargetMark; friendly: boolean; radius: number; y?: number }) {
  const material = useMemo(() => createTargetRingMaterial(), []);
  const colorBlind = useSettings((s) => s.colorBlind);
  const mesh = useRef<Mesh<BufferGeometry, TargetRingMaterial>>(null);
  const markRef = useRef(mark);

  useEffect(() => {
    markRef.current = mark;
  }, [mark]);

  useEffect(() => {
    const color = colorBlind ? (friendly ? COLOR_BLIND.valid : COLOR_BLIND.invalid) : friendly ? PALETTE.friendlyTarget : PALETTE.enemyTarget;
    const m = mesh.current?.material;
    if (!m) return;
    m.uniforms.uColor.value.set(color);
    m.uniforms.uKind.value = friendly ? 1 : 0;
  }, [material, friendly, colorBlind]);

  useEffect(() => () => material.dispose(), [material]);

  useFrame((state, dt) => {
    const ring = mesh.current;
    if (!ring) return;
    const u = ring.material.uniforms;
    const m = markRef.current;
    u.uTime.value = state.clock.elapsedTime;
    u.uOpacity.value = damp(u.uOpacity.value, m === 'none' ? 0 : 1, 12, dt);
    u.uHot.value = damp(u.uHot.value, m === 'hot' ? 1 : 0, 16, dt);
    ring.visible = u.uOpacity.value > 0.01;
  });

  return <mesh ref={mesh} geometry={flatQuadGeometry(radius * 2)} material={material} position-y={y} renderOrder={21} visible={false} />;
}
