import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AdditiveBlending, Group, MeshBasicMaterial, Vector3 } from 'three';
import type { EntityRef } from '../../domain/entities';
import type { Element } from '../../domain/types';
import { log } from '../../core/log';
import type { CueMeta } from '../../match/cues';
import { useMatch } from '../../match/react/matchContext';
import { useQuality } from '../../quality/qualityStore';
import { anchorPosition } from '../../scene/anchors/anchors';
import { getEffect } from '../registry';
import { ELEMENT_THEMES } from '../themes';
import type { Anchor, EffectDescriptor, EffectLayer } from '../types';

interface Instance {
  id: number;
  effect: EffectDescriptor;
  element: Element;
  source: Vector3 | null;
  targets: Vector3[];
  rate: number;
}

/**
 * PLACEHOLDER VFX runtime: plays `fx.effect` cues with simple meshes so the director's timing
 * is visible. Supports projectile, burst/flash (glow sphere) and shockwave (ring); other layer
 * kinds are skipped. WP-VFX-CORE replaces this file with pooled instanced particles, trails,
 * beams, decals and the shatter, keeping the same input (cue + EffectDescriptor).
 */
export function VfxLayer() {
  const controller = useMatch();
  const maxEffects = useQuality((s) => s.settings.maxEffects);
  const [instances, setInstances] = useState<Instance[]>([]);
  const nextId = useRef(0);

  useEffect(
    () =>
      controller.cues.on('fx.effect', (p, meta: CueMeta) => {
        const effect = getEffect(p.effectId);
        if (!effect) {
          log.warnOnce('vfx', p.effectId, `unknown effect ${p.effectId}`);
          return;
        }
        const resolve = (ref: EntityRef | null) => {
          if (!ref) return null;
          const v = new Vector3();
          return anchorPosition(ref, v) ? v : null;
        };
        const targets = p.targets.map(resolve).filter((v): v is Vector3 => v !== null);
        nextId.current += 1;
        const instance: Instance = { id: nextId.current, effect, element: p.element ?? effect.element, source: resolve(p.source), targets, rate: meta.rate };
        setInstances((all) => [...all, instance].slice(-maxEffects));
      }),
    [controller, maxEffects],
  );

  return (
    <>
      {instances.map((instance) => (
        <EffectInstance key={instance.id} instance={instance} onDone={() => setInstances((all) => all.filter((x) => x.id !== instance.id))} />
      ))}
    </>
  );
}

function anchorPoints(instance: Instance, anchor: Anchor): Vector3[] {
  if (anchor === 'source') return instance.source ? [instance.source] : [];
  if (anchor === 'target') return instance.targets.slice(0, 1);
  if (anchor === 'allTargets') return instance.targets;
  if (anchor === 'boardCenter') return [new Vector3(0, 0, 0)];
  return instance.targets.slice(0, 1);
}

function EffectInstance({ instance, onDone }: { instance: Instance; onDone: () => void }) {
  const controller = useMatch();
  const t = useRef(0);
  const finished = useRef(false);
  const theme = ELEMENT_THEMES[instance.element];
  const layers = useMemo(
    () =>
      instance.effect.layers.flatMap((layer: EffectLayer): Array<{ layer: EffectLayer; from: Vector3; to: Vector3 }> => {
        if (layer.kind === 'projectile') {
          const from = anchorPoints(instance, layer.from)[0];
          return anchorPoints(instance, layer.to).map((to) => ({ layer, from: from ?? to, to }));
        }
        if (layer.kind === 'burst' || layer.kind === 'flash' || layer.kind === 'shockwave') {
          return anchorPoints(instance, layer.on).map((at) => ({ layer, from: at, to: at }));
        }
        return [];
      }),
    [instance],
  );

  useFrame(() => {
    t.current += controller.clock.delta * instance.rate;
    if (t.current >= instance.effect.duration && !finished.current) {
      finished.current = true;
      onDone();
    }
  });

  return (
    <>
      {layers.map((l, i) => (
        <LayerMesh key={i} layer={l.layer} from={l.from} to={l.to} time={t} core={theme.core} highlight={theme.highlight} />
      ))}
    </>
  );
}

function LayerMesh({
  layer,
  from,
  to,
  time,
  core,
  highlight,
}: {
  layer: EffectLayer;
  from: Vector3;
  to: Vector3;
  time: { current: number };
  core: string;
  highlight: string;
}) {
  const group = useRef<Group>(null);
  const materialRef = useRef<MeshBasicMaterial>(null);

  useFrame(() => {
    const g = group.current;
    const material = materialRef.current;
    if (!g || !material) return;
    const local = time.current - layer.at;
    g.visible = local >= 0;
    if (local < 0) return;
    if (layer.kind === 'projectile') {
      const k = Math.min(1, local / Math.max(0.01, layer.travel));
      g.position.lerpVectors(from, to, k);
      g.position.y += 0.8 + Math.sin(k * Math.PI) * layer.arc * 3;
      g.scale.setScalar((layer.scale ?? 1) * 0.35);
      material.opacity = k < 1 ? 1 : 0;
    } else if (layer.kind === 'shockwave') {
      const d = layer.duration ?? 0.5;
      const k = Math.min(1, local / d);
      g.position.set(to.x, 0.15, to.z);
      g.rotation.x = -Math.PI / 2;
      g.scale.setScalar(0.2 + k * layer.radius);
      material.opacity = 1 - k;
    } else {
      const d = layer.kind === 'burst' ? (layer.duration ?? 0.5) : layer.kind === 'flash' ? (layer.duration ?? 0.15) : 0.3;
      const k = Math.min(1, local / d);
      g.position.set(to.x, 0.6, to.z);
      g.scale.setScalar(0.4 + k * 1.2);
      material.opacity = (1 - k) * 0.9;
    }
  });

  return (
    <group ref={group} visible={false}>
      <mesh>
        {layer.kind === 'shockwave' ? <ringGeometry args={[0.8, 1, 48]} /> : <sphereGeometry args={[1, 16, 12]} />}
        <meshBasicMaterial
          ref={materialRef}
          color={layer.kind === 'flash' ? highlight : core}
          transparent
          blending={AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}
