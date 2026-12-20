import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { AdditiveBlending, CanvasTexture, Group, Quaternion, ShaderMaterial, Vector3 } from 'three';
import { useMatch } from '../../../match/react/matchContext';
import { HERO_BREAK_AT } from '../../../vfx/effects/meta';
import { glsl } from '../../../vfx/runtime/shaders';
import { fractureDisc } from '../../../vfx/runtime/shatter/fracture';
import { ShatterSystem } from '../../../vfx/runtime/shatter/ShatterSystem';
import { HERO } from '../../layout/dimensions';
import type { ArtMaterial } from '../../materials/artMaterial';
import { flatQuadGeometry } from '../shared/geometry';
import type { HeroDefeat } from './useHeroDefeat';
import smoke from './heroSmoke.frag.glsl?raw';

// Portrait window in make_hero.py, scaled to the in-game medallion.
const DISC = { radius: HERO.diameter * 0.705 / 1.75, height: 0.075, cells: 22, seed: 17, glow: '#EE6922' };
const FACE = HERO.height * 0.245 / 0.3;

/** Trace the very same Voronoi edges that will separate at impact. */
function crackMap() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.translate(256, 256);
  ctx.lineJoin = 'round';
  ctx.shadowColor = '#FF5A12';
  ctx.shadowBlur = 14;
  for (const { x, z } of fractureDisc(256, DISC.cells, DISC.seed)) {
    ctx.moveTo(x[0], z[0]);
    for (let i = 1; i < x.length; i++) ctx.lineTo(x[i], z[i]);
    ctx.closePath();
  }
  ctx.lineWidth = 9;
  ctx.strokeStyle = '#FF6C20';
  ctx.stroke();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#FFF4C2';
  ctx.stroke();
  return new CanvasTexture(canvas);
}

const crackVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }
`;
const crackFragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uProgress;
  varying vec2 vUv;
  void main() {
    float r = length(vUv - 0.5);
    vec4 seam = texture2D(uMap, vUv);
    float reveal = smoothstep(r, r + 0.08, uProgress * 0.73);
    gl_FragColor = vec4(seam.rgb * (0.65 + uProgress), seam.a * reveal);
    #include <colorspace_fragment>
  }
`;

const smokeVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 p = modelViewMatrix * vec4(0., 0., 0., 1.);
    p.xy += vec2(position.x, position.y + 0.68);
    gl_Position = projectionMatrix * p;
  }
`;

export function HeroFracture({ effect, artRef }: { effect: HeroDefeat; artRef: RefObject<ArtMaterial | null> }) {
  const { clock } = useMatch();
  const root = useRef<Group>(null);
  const fired = useRef(false);
  const shards = useMemo(() => effect.calm ? null : new ShatterSystem(1, DISC), [effect.calm]);
  const cracks = useRef<ShaderMaterial>(null);
  const plume = useRef<ShaderMaterial>(null);
  const map = useMemo(() => effect.calm ? null : crackMap(), [effect.calm]);
  useEffect(() => () => { shards?.dispose(); map?.dispose(); }, [shards, map]);
  useFrame(() => {
    const age = (clock.time - effect.impact) * effect.rate;
    if (cracks.current) cracks.current.uniforms.uProgress.value = Math.max(0, 1 + age / HERO_BREAK_AT);
    if (plume.current) plume.current.uniforms.uAge.value = Math.max(0, age);
    if (!effect.broken || !root.current || !shards) return;
    if (!fired.current) {
      fired.current = true;
      const base = root.current.localToWorld(new Vector3(0, FACE - DISC.height, 0));
      const art = artRef.current?.userData.art;
      // Borrowed from the still-mounted medallion, which owns the texture lease.
      const handle = art?.uHasMap.value ? { texture: art.uArtMap.value, release() {} } : null;
      shards.burst(base, handle, effect.rate * 1.25, root.current.getWorldQuaternion(new Quaternion()));
    }
    shards.update(clock.delta);
  });
  return (
    <group ref={root}>
      {shards && <primitive object={shards.group} />}
      {!effect.broken && !effect.calm && (
        <mesh geometry={flatQuadGeometry(DISC.radius * 2)} position-y={FACE + 0.004} renderOrder={32}>
          <shaderMaterial ref={cracks} uniforms={{ uMap: { value: map }, uProgress: { value: 0 } }} vertexShader={crackVertex} fragmentShader={crackFragment} transparent depthWrite={false} blending={AdditiveBlending} />
        </mesh>
      )}
      {effect.broken && (
        <mesh position-y={0.09} renderOrder={33}>
          <planeGeometry args={[1.9, 1.8]} />
          <shaderMaterial ref={plume} uniforms={{ uAge: { value: 0 }, uCalm: { value: Number(effect.calm) } }} vertexShader={smokeVertex} fragmentShader={glsl(smoke)} transparent depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}
