import { useFrame } from '@react-three/fiber';
import { idPhase } from '../shared/hash';
import { memo, useEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, BufferAttribute, Color, InstancedBufferAttribute, InstancedBufferGeometry, ShaderMaterial, Vector3, type Mesh } from 'three';
import type { GameSnapshot } from '../../../domain/snapshot';
import { SIDES, type InstanceId, type Side } from '../../../domain/types';
import { useMatch } from '../../../match/react/matchContext';
import { anchorPosition } from '../../anchors/anchors';
import { heroPosition } from '../../layout/boardLayout';
import { BOARD, HERO, TOKEN, sideSign } from '../../layout/dimensions';
import { sideColor } from '../shared/materials';
import { damp } from '../shared/springs';

const SEGMENTS = 48;
const MAX = BOARD.maxUnits + 1;

const vertexShader = /* glsl */ `
  attribute float aT;
  attribute float aAcross;
  attribute vec3 iP0;
  attribute vec3 iP1;
  attribute vec3 iP2;
  attribute vec3 iP3;
  attribute vec4 iParams; // width, intensity, pulse position (−1 = none), seed
  varying float vT;
  varying float vAcross;
  varying float vLen;
  varying vec4 vParams;
  vec3 bez(float t) {
    float u = 1.0 - t;
    return u*u*u*iP0 + 3.0*u*u*t*iP1 + 3.0*u*t*t*iP2 + t*t*t*iP3;
  }
  void main() {
    vec3 p = bez(aT);
    vec3 q = bez(min(1.0, aT + 0.01)) - bez(max(0.0, aT - 0.01));
    vec3 n = normalize(vec3(-q.z, 0.0, q.x) + 1e-6);
    // taper at both ends
    float taper = smoothstep(0.0, 0.08, aT) * (0.55 + 0.45 * smoothstep(1.0, 0.85, aT));
    p += n * aAcross * iParams.x * taper;
    p.y = 0.018;
    vT = aT;
    vAcross = aAcross;
    vLen = length(iP3 - iP0);
    vParams = iParams;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  varying float vT;
  varying float vAcross;
  varying float vLen;
  varying vec4 vParams;
  void main() {
    float across = abs(vAcross);
    float core = smoothstep(0.42, 0.0, across);
    float glow = smoothstep(1.0, 0.0, across) * 0.45;
    // energy flowing from the hero toward the unit
    float flow = fract(vT * vLen * 0.55 - uTime * 0.7 + vParams.w);
    float dash = smoothstep(0.0, 0.25, flow) * smoothstep(1.0, 0.55, flow);
    float pulse = vParams.z >= 0.0 ? smoothstep(0.12, 0.0, abs(vT - vParams.z)) * 2.4 : 0.0;
    float ends = smoothstep(0.0, 0.06, vT) * smoothstep(1.0, 0.9, vT);
    float v = (core * (0.55 + dash * 0.6) + glow * (0.6 + dash * 0.4) + pulse * (core + glow)) * vParams.y * ends;
    vec3 col = mix(uColor, vec3(1.0), core * 0.35 + pulse * 0.3);
    gl_FragColor = vec4(col * v, 1.0);
  }
`;

/** Ribbon width of one ley-line (world units; ~2× the first pass, review look item). */
const LEY_WIDTH = 0.14;

function buildGeometry(): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  const t = new Float32Array((SEGMENTS + 1) * 2);
  const across = new Float32Array((SEGMENTS + 1) * 2);
  const pos = new Float32Array((SEGMENTS + 1) * 2 * 3);
  const index: number[] = [];
  for (let i = 0; i <= SEGMENTS; i += 1) {
    t[i * 2] = i / SEGMENTS;
    t[i * 2 + 1] = i / SEGMENTS;
    across[i * 2] = -1;
    across[i * 2 + 1] = 1;
    if (i < SEGMENTS) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('aT', new BufferAttribute(t, 1));
  g.setAttribute('aAcross', new BufferAttribute(across, 1));
  g.setIndex(index);
  for (const name of ['iP0', 'iP1', 'iP2', 'iP3']) g.setAttribute(name, new InstancedBufferAttribute(new Float32Array(MAX * 3), 3));
  g.setAttribute('iParams', new InstancedBufferAttribute(new Float32Array(MAX * 4), 4));
  g.instanceCount = 0;
  return g;
}

/**
 * Glowing ley-lines on the stone from each hero to its units (reference: teal from the player
 * hero, magenta from the opponent's). One instanced draw per side; the curves follow the
 * tokens' live anchors, so they stretch with re-flows and lunges. A pulse runs down a line when
 * its unit is summoned; the active side's lines burn brighter.
 */
export const LeyLines = memo(function LeyLines({ snapshot, colorBlind, fallen }: { snapshot: GameSnapshot; colorBlind: boolean; fallen: Record<Side, boolean> }) {
  return (
    <>
      {SIDES.map((side) => !fallen[side] && (
        <SideLines key={side} side={side} ids={snapshot.players[side].board.map((u) => u.instanceId).join(',')} active={snapshot.activeSide === side && !snapshot.result} colorBlind={colorBlind} />
      ))}
    </>
  );
});

function SideLines({ side, ids, active, colorBlind }: { side: Side; ids: string; active: boolean; colorBlind: boolean }) {
  const controller = useMatch();
  const geometry = useMemo(() => buildGeometry(), []);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: { uColor: { value: new Color() }, uTime: { value: 0 } },
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );
  const state = useRef({ ids: [] as InstanceId[], active, intensity: active ? 1 : 0.6, pulses: new Map<InstanceId, number>() });
  const tmp = useMemo(() => ({ hero: new Vector3(), unit: new Vector3() }), []);
  const mesh = useRef<Mesh<InstancedBufferGeometry, ShaderMaterial>>(null);

  useEffect(() => {
    state.current.ids = ids ? ids.split(',') : [];
    state.current.active = active;
  }, [ids, active]);
  useEffect(() => {
    const m = mesh.current?.material;
    if (m) (m.uniforms.uColor.value as Color).set(sideColor(side, colorBlind));
  }, [material, side, colorBlind]);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  useEffect(
    () =>
      controller.cues.on('unit.summon', (p) => {
        if (p.unit.side === side) state.current.pulses.set(p.unit.id, 0);
      }),
    [controller, side],
  );

  useFrame((three) => {
    const ribbons = mesh.current;
    if (!ribbons) return;
    const { geometry: g, material: m } = ribbons;
    const s = state.current;
    const real = controller.clock.realDelta;
    m.uniforms.uTime.value = three.clock.elapsedTime;
    s.intensity = damp(s.intensity, s.active ? 1.45 : 0.9, 3, real);
    const sign = sideSign(side);
    const [hx, , hz] = heroPosition(side);
    const p0 = g.getAttribute('iP0') as InstancedBufferAttribute;
    const p1 = g.getAttribute('iP1') as InstancedBufferAttribute;
    const p2 = g.getAttribute('iP2') as InstancedBufferAttribute;
    const p3 = g.getAttribute('iP3') as InstancedBufferAttribute;
    const params = g.getAttribute('iParams') as InstancedBufferAttribute;
    let n = 0;
    for (const id of s.ids) {
      if (n >= MAX) break;
      if (!anchorPosition(`unit:${id}`, tmp.unit)) continue;
      // Roots of light (reference): out of the medallion's side, along the hero row, then up
      // into the front arc of the unit's rune circle. Units right above the hero get a short stem.
      const hr = HERO.diameter / 2;
      const ux = tmp.unit.x;
      const endZ = tmp.unit.z + sign * (TOKEN.ringDiameter / 2) * 0.9;
      const dx = ux - hx;
      if (Math.abs(dx) < 0.45) {
        const startZ = hz - sign * hr * 0.92;
        p0.setXYZ(n, hx + dx * 0.3, 0, startZ);
        p1.setXYZ(n, hx + dx * 0.5, 0, startZ - sign * 0.25);
        p2.setXYZ(n, ux, 0, endZ + sign * 0.25);
        p3.setXYZ(n, ux, 0, endZ);
      } else {
        const dir = Math.sign(dx);
        const startX = hx + dir * hr * 0.72;
        const startZ = hz - sign * hr * 0.55;
        const reach = Math.min(Math.abs(dx), hr + 0.9);
        p0.setXYZ(n, startX, 0, startZ);
        p1.setXYZ(n, hx + dir * reach, 0, startZ - sign * 0.2);
        p2.setXYZ(n, ux, 0, endZ + sign * Math.min(0.9, Math.abs(startZ - endZ) * 0.7));
        p3.setXYZ(n, ux, 0, endZ);
      }
      let pulse = -1;
      const pt = s.pulses.get(id);
      if (pt !== undefined) {
        const next = pt + real * 2.2;
        if (next > 1.2) s.pulses.delete(id);
        else s.pulses.set(id, next);
        pulse = next;
      }
      params.setXYZW(n, LEY_WIDTH, s.intensity, pulse, idPhase(id));
      n += 1;
    }
    g.instanceCount = n;
    if (n > 0) {
      p0.needsUpdate = true;
      p1.needsUpdate = true;
      p2.needsUpdate = true;
      p3.needsUpdate = true;
      params.needsUpdate = true;
    }
  });

  return <mesh ref={mesh} geometry={geometry} material={material} frustumCulled={false} renderOrder={18} />;
}
