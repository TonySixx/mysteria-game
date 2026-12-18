import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { Color, Group, MathUtils, MeshToonMaterial, Vector3 } from 'three';
import { sameEntity, unitRef } from '../../domain/entities';
import type { UnitState } from '../../domain/snapshot';
import type { Side } from '../../domain/types';
import { useMatch } from '../../match/react/matchContext';
import { SIDE_COLORS } from '../../vfx/themes';
import { anchorPosition, useAnchor } from '../anchors/anchors';
import { TOKEN } from '../layout/dimensions';
import type { Vec3 } from '../layout/boardLayout';
import { createOutlineMaterial, createToonMaterial, toonGradient } from '../materials/toon';
import { GameText } from '../text/GameText';
import { useCardArt } from '../textures/useCardArt';

const R = TOKEN.diameter / 2;

interface AttackAnim {
  target: Vector3;
  t: number;
  impactAt: number;
  duration: number;
  rate: number;
}

/**
 * Primitive unit token driven by the presented snapshot (persistent state) and cues
 * (transient motion). WP-BOARD replaces the meshes, not this data flow.
 */
export function PlaceholderToken({ unit, side, position, highlighted }: { unit: UnitState; side: Side; position: Vec3; highlighted: boolean }) {
  const controller = useMatch();
  const group = useRef<Group>(null);
  const anchor = useAnchor(`unit:${unit.instanceId}`);
  const art = useCardArt(unit.card.image);
  const body = useMemo(() => createToonMaterial({ color: '#5A6192', rim: SIDE_COLORS[side], rimStrength: 0.9 }), [side]);
  const outline = useMemo(() => createOutlineMaterial('#1A1240', 0.05), []);
  const faceRef = useRef<MeshToonMaterial>(null);
  const attackGem = useMemo(() => createToonMaterial({ color: '#FFAA2B', emissive: '#FFAA2B', emissiveIntensity: 0.25 }), []);
  const healthGem = useMemo(() => createToonMaterial({ color: '#E2324E', emissive: '#E2324E', emissiveIntensity: 0.25 }), []);
  const shield = useMemo(() => {
    const m = createToonMaterial({ color: '#FFE9A8', emissive: '#FFC93C', emissiveIntensity: 0.8 });
    m.transparent = true;
    m.opacity = 0.3;
    m.depthWrite = false;
    return m;
  }, []);
  const state = useRef({ spawn: 0, flash: 0, attack: null as AttackAnim | null, lift: 0 });
  const tmp = useMemo(() => ({ target: new Vector3(), base: new Vector3(), flashColor: new Color('#ff4060'), white: new Color('#ffffff') }), []);

  useEffect(() => {
    const me = unitRef(side, unit.instanceId);
    const offAttack = controller.cues.on('unit.attack', (p, meta) => {
      if (!sameEntity(p.attacker, me)) return;
      const target = new Vector3();
      if (!anchorPosition(p.target, target)) return;
      state.current.attack = { target, t: 0, impactAt: p.impactAt, duration: p.duration, rate: meta.rate };
    });
    const offNumber = controller.cues.on('number.float', (p) => {
      if (p.kind === 'damage' && sameEntity(p.target, me)) state.current.flash = 1;
    });
    const offResync = controller.cues.on('board.resync', () => {
      state.current.attack = null;
    });
    return () => {
      offAttack();
      offNumber();
      offResync();
    };
  }, [controller, side, unit.instanceId]);

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const dt = controller.clock.delta;
    const s = state.current;
    tmp.base.set(position[0], 0, position[2]);
    // Re-flow: ease toward the layout slot.
    g.position.lerp(tmp.base, 1 - Math.exp(-dt * 10));
    // Enter: pop in with overshoot.
    s.spawn = Math.min(1, s.spawn + dt * 3);
    const pop = s.spawn < 1 ? 1 + Math.sin(s.spawn * Math.PI) * 0.25 : 1;
    g.scale.setScalar(MathUtils.lerp(0.2, 1, Math.min(1, s.spawn * 1.4)) * pop);
    // Lift while highlighted / attacking.
    s.lift = MathUtils.damp(s.lift, highlighted ? TOKEN.hoverLift : 0, 12, dt);
    g.position.y = s.lift;
    // Attack: wind up, dash to the target, hit, come back.
    const a = s.attack;
    if (a) {
      a.t += dt * a.rate;
      const towards = tmp.target.copy(a.target).sub(tmp.base);
      towards.y = 0;
      const reach = Math.max(0, towards.length() - TOKEN.diameter * 0.6);
      towards.normalize();
      let along: number;
      if (a.t < a.impactAt * 0.35) along = -0.35 * (a.t / (a.impactAt * 0.35));
      else if (a.t < a.impactAt) along = MathUtils.lerp(-0.35, reach, (a.t - a.impactAt * 0.35) / (a.impactAt * 0.65));
      else along = MathUtils.lerp(reach, 0, Math.min(1, (a.t - a.impactAt) / Math.max(0.01, a.duration - a.impactAt)));
      g.position.addScaledVector(towards, along);
      g.position.y += Math.sin(Math.min(1, a.t / a.duration) * Math.PI) * TOKEN.attackLift;
      if (a.t >= a.duration) s.attack = null;
    }
    // Damage flash + shake.
    if (s.flash > 0) {
      s.flash = Math.max(0, s.flash - dt * 4);
      g.position.x += Math.sin(s.flash * 60) * 0.06 * s.flash;
    }
    faceRef.current?.color.copy(tmp.white).lerp(tmp.flashColor, s.flash * 0.7);
  });

  const damaged = unit.health < unit.maxHealth;
  return (
    <group ref={group} position={[position[0], 0, position[2]]}>
      <group ref={anchor}>
        <mesh position-y={TOKEN.height / 2} material={body}>
          <cylinderGeometry args={[R, R, TOKEN.height, 48]} />
        </mesh>
        <mesh position-y={TOKEN.height / 2} material={outline} scale={[1.02, 1.05, 1.02]}>
          <cylinderGeometry args={[R, R, TOKEN.height, 48]} />
        </mesh>
        <mesh position-y={TOKEN.height + 0.002} rotation-x={-Math.PI / 2}>
          <circleGeometry args={[R * 0.88, 48]} />
          {/* Remount when the art arrives: switching map on/off needs a new shader program. */}
          <meshToonMaterial key={art?.uuid ?? 'no-art'} ref={faceRef} map={art} gradientMap={toonGradient()} color="#ffffff" />
        </mesh>
        {unit.taunt && (
          <mesh position-y={TOKEN.height * 0.6} rotation-x={-Math.PI / 2} material={body}>
            <torusGeometry args={[R * 1.06, 0.09, 8, 6]} />
          </mesh>
        )}
        {unit.divineShield && (
          <mesh position-y={TOKEN.height} material={shield} scale={[1, 0.55, 1]}>
            <sphereGeometry args={[R * 1.12, 24, 16]} />
          </mesh>
        )}
        {unit.frozen && (
          <mesh position-y={TOKEN.height + 0.01} rotation-x={-Math.PI / 2}>
            <circleGeometry args={[R * 0.9, 32]} />
            <meshBasicMaterial color="#8FE3FF" transparent opacity={0.35} depthWrite={false} />
          </mesh>
        )}
        <group position={[-R * 0.72, TOKEN.height + 0.05, R * 0.62]}>
          <mesh material={attackGem}>
            <sphereGeometry args={[0.27, 16, 12]} />
          </mesh>
          <GameText position-y={0.3} rotation-x={-Math.PI / 2} fontSize={0.42} color="#FFFFFF">
            {String(unit.attack)}
          </GameText>
        </group>
        <group position={[R * 0.72, TOKEN.height + 0.05, R * 0.62]}>
          <mesh material={healthGem}>
            <sphereGeometry args={[0.27, 16, 12]} />
          </mesh>
          <GameText position-y={0.3} rotation-x={-Math.PI / 2} fontSize={0.42} color={damaged ? '#FF8A9A' : '#FFFFFF'}>
            {String(unit.health)}
          </GameText>
        </group>
      </group>
    </group>
  );
}
