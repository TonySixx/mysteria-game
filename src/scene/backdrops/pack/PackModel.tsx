import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { AdditiveBlending, Color, DoubleSide, Mesh, MeshBasicMaterial, ShaderMaterial, type Material, type MeshStandardMaterial, type Texture } from 'three';
import { createOutlineMaterial } from '../../materials/outline';
import { useModelGltf } from '../../assets/useModel';
import { applyBackdropMaterials, bakedMetalMaterial, emissiveMaterial, paintedMaterial, type BackdropUniforms } from '../shared/backdropMaterials';
import { collectPackParts, posePack, type PackOpenPose, type PackParts } from './packRuntime';
import { PACK_COLORS, packModelId, type PackVariant } from './packSpec';

const OUTLINE_SUFFIX = '__outline';

/** Rune ribbon: teal band with bright glyphs from the atlas (both sides visible). */
function ribbonMaterial(map: Texture | null, color: string): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uColor: { value: new Color(color) },
      uHasMap: { value: map ? 1 : 0 },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform vec3 uColor; uniform float uHasMap;
      varying vec2 vUv;
      void main() {
        vec4 g = uHasMap > 0.5 ? texture2D(uMap, vUv) : vec4(0.0);
        float glyph = g.r * g.a;
        float edge = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        vec3 col = mix(uColor * (0.55 + 0.25 * edge), vec3(0.85, 1.0, 0.98) * 1.15, glyph);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
    side: DoubleSide,
    toneMapped: false,
  });
}

function packMaterial(slot: string, original: Material, uniforms: BackdropUniforms): Material | null {
  const std = original as Partial<MeshStandardMaterial>;
  const map = std.map ?? null;
  switch (slot) {
    case 'M_Leather':
      return paintedMaterial(uniforms, map, {
        color: map ? '#FFFFFF' : '#3F5694',
        ambient: 0.78,
      });
    case 'M_Parchment':
      return paintedMaterial(uniforms, map, {
        color: '#6E5D47',
        vertexColors: true,
        ambient: 0.7,
      });
    case 'M_Cloth':
      return paintedMaterial(uniforms, map, {
        color: std.color ? `#${std.color.getHexString()}` : '#8A5A2B',
        doubleSided: true,
      });
    case 'M_Metal':
      return bakedMetalMaterial(uniforms, {
        color: '#565E78',
        shine: 0.9,
        lit: true,
      });
    case 'M_Gold':
      return bakedMetalMaterial(uniforms, {
        color: PACK_COLORS.gold,
        shine: 0.8,
        lit: true,
      });
    case 'M_Emissive_Cyan': // the medallion's rune disc, cut from the painted cover
      return emissiveMaterial(uniforms, map, {
        color: '#FFFFFF',
        intensity: 1.4,
        pulse: 0.3,
        speed: 0.6,
      });
    case 'M_Crystal_Blue':
      return emissiveMaterial(uniforms, null, {
        color: '#5CCBFF',
        intensity: 2.6,
        pulse: 0.3,
        speed: 0.6,
      });
    case 'M_Emissive_Amber':
      return emissiveMaterial(uniforms, null, {
        color: '#FFB547',
        intensity: 1.3,
        pulse: 0.3,
        speed: 0.6,
      });
    case 'M_Emissive_Teal':
      return ribbonMaterial(map, '#2EE6D6');
    case 'M_Glow':
      return new MeshBasicMaterial({
        color: new Color(PACK_COLORS.packLight).multiplyScalar(0.9),
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
      });
    default:
      return null;
  }
}

export interface PackModelProps {
  variant: PackVariant;
  uniforms: BackdropUniforms;
  /** Static pose (ignored while `poseAt` is given). */
  pose?: PackOpenPose;
  /** Pose per frame (time in s of the shared backdrop clock). */
  poseAt?: (time: number) => PackOpenPose;
  /** Receives the part handles (WP-STORE choreography) and null on unmount. */
  onParts?: (parts: PackParts | null) => void;
}

/**
 * The card tome (`pack.premium` / `pack.basic`) with its runtime look. Parts and pivots are
 * documented in packSpec.ts; `posePack` / `packPoseAt` (packRuntime.ts) animate them.
 */
export function PackModel({ variant, uniforms, pose, poseAt, onParts }: PackModelProps) {
  const gltf = useModelGltf(packModelId(variant));
  const { parts, materials } = useMemo(() => {
    const root = gltf.scene.clone(true);
    const outline = createOutlineMaterial('#0A1030', 0.02);
    root.traverse((o) => {
      if (o instanceof Mesh && o.name.endsWith(OUTLINE_SUFFIX)) o.material = outline;
    });
    const made = applyBackdropMaterials(root, (slot, original) => (original === outline ? null : packMaterial(slot, original, uniforms)));
    return { parts: collectPackParts(root), materials: made };
  }, [gltf, uniforms]);
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);
  useEffect(() => {
    onParts?.(parts);
    return () => onParts?.(null);
  }, [parts, onParts]);
  useFrame(() => {
    if (poseAt) posePack(parts, poseAt(uniforms.uTime.value));
    else if (pose) posePack(parts, pose);
  });
  return <primitive object={parts.root} />;
}
