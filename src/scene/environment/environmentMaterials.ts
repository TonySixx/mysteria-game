/**
 * Runtime materials for the battlefield GLBs (board.floor / board.ruins / board.shards).
 *
 * Interim: WP-RENDER's `applySlotMaterials` will own the slot → material mapping for every GLB.
 * Until it lands, the environment maps its own slots here, following `SLOT_SPECS` (the `map`
 * mode, palette colours and material extras: intensity, pulse, speed). Only the slots the
 * environment uses are handled; anything else keeps the GLTF material.
 */
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  ShaderMaterial,
  type Object3D,
  type Texture,
} from 'three';
import { SLOT_COLOR_HEX } from '../materials/slots';

/** Shared clock for the environment shaders (seconds). Advanced by BattlefieldEnvironment. */
export interface EnvironmentClock {
  /** Shader uniform shared by every environment material. */
  readonly time: { value: number };
  advance(dt: number): void;
}

export function createEnvironmentClock(): EnvironmentClock {
  const time = { value: 0 };
  return {
    time,
    advance(dt) {
      time.value += dt;
    },
  };
}

/** Blender duplicate / variant suffixes (`M_Unlit.floor`, `M_Stone.001`) are not part of the slot. */
export function slotOf(materialName: string): string {
  return materialName.split('.', 1)[0].trim();
}

function extra(mat: Material, key: 'intensity' | 'pulse' | 'speed' | 'shine', fallback: number): number {
  const v = (mat.userData as Record<string, unknown>)[key];
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(4, Math.max(0, v)) : fallback;
}

function baseMap(mat: Material): Texture | null {
  return (mat as MeshStandardMaterial).map ?? null;
}

const LEY_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// Energy flowing along UV0.u (u = 0 at the source), brightest in the groove core (v = 0).
const LEY_FRAGMENT = /* glsl */ `
uniform vec3 color;
uniform float intensity;
uniform float speed;
uniform float time;
varying vec2 vUv;
void main() {
  float flow = 0.5 + 0.5 * sin((vUv.x * 18.0 - time * speed * 2.6) * 6.2831853);
  float pulses = smoothstep(0.55, 1.0, flow);
  float core = 1.0 - smoothstep(0.0, 1.0, vUv.y);
  vec3 c = color * intensity * (0.7 + 0.45 * pulses) + vec3(1.0) * core * 0.22 * (0.6 + 0.4 * pulses);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

function leyMaterial(mat: Material, hex: string, clock: EnvironmentClock): ShaderMaterial {
  return new ShaderMaterial({
    name: mat.name,
    uniforms: {
      color: { value: new Color(hex) },
      intensity: { value: extra(mat, 'intensity', 1.5) },
      speed: { value: extra(mat, 'speed', 0.6) },
      time: clock.time,
    },
    vertexShader: LEY_VERTEX,
    fragmentShader: LEY_FRAGMENT,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
}

const GLOW_FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform float intensity;
uniform float pulse;
uniform float time;
varying vec2 vUv;
void main() {
  vec4 t = texture2D(map, vUv);
  float breathe = 1.0 - pulse * 0.5 * (1.0 + sin(time * 1.7));
  gl_FragColor = vec4(t.rgb * t.a * intensity * breathe, 1.0);
  #include <colorspace_fragment>
}`;

function glowMaterial(mat: Material, clock: EnvironmentClock): Material {
  const map = baseMap(mat);
  if (!map) return mat;
  return new ShaderMaterial({
    name: mat.name,
    uniforms: {
      map: { value: map },
      intensity: { value: extra(mat, 'intensity', 0.6) },
      pulse: { value: extra(mat, 'pulse', 0) },
      time: clock.time,
    },
    vertexShader: LEY_VERTEX,
    fragmentShader: GLOW_FRAGMENT,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
}

function crystalMaterial(mat: Material, slot: string): MeshStandardMaterial {
  const colorName = slot.slice('M_Crystal_'.length) as keyof typeof SLOT_COLOR_HEX;
  const hex = SLOT_COLOR_HEX[colorName] ?? SLOT_COLOR_HEX.Teal;
  const base = new Color(hex);
  return new MeshStandardMaterial({
    name: mat.name,
    color: base.clone().multiplyScalar(0.75),
    emissive: base,
    emissiveIntensity: 0.28 * extra(mat, 'intensity', 1.2),
    roughness: 0.18,
    metalness: 0.25,
    flatShading: true,
  });
}

/** Maps one GLTF material to the environment's runtime material (or returns it unchanged). */
export function environmentMaterial(mat: Material, clock: EnvironmentClock): Material {
  const slot = slotOf(mat.name);
  switch (slot) {
    case 'M_Unlit':
      // Fully painted surfaces (floor texture, baked ruins atlas): shown exactly as painted.
      return new MeshBasicMaterial({ name: mat.name, map: baseMap(mat), toneMapped: false });
    case 'M_Gold':
      return new MeshStandardMaterial({ name: mat.name, color: '#E9B949', emissive: '#5A3A10', emissiveIntensity: 0.6, metalness: 0.55, roughness: 0.4 });
    case 'M_Rock':
      return new MeshStandardMaterial({ name: mat.name, color: '#7A70B4', vertexColors: true, roughness: 1, metalness: 0, flatShading: true });
    case 'M_Ley_Self':
      return leyMaterial(mat, SLOT_COLOR_HEX.Self, clock);
    case 'M_Ley_Opponent':
      return leyMaterial(mat, SLOT_COLOR_HEX.Opponent, clock);
    case 'M_Glow':
      return glowMaterial(mat, clock);
    default:
      if (slot.startsWith('M_Crystal_')) return crystalMaterial(mat, slot);
      return mat;
  }
}

/**
 * Replaces the materials of every mesh under `root` (a clone of the GLTF scene) and returns a
 * dispose function for the materials it created. Draw order: painted surfaces at band 0,
 * additive ley/glow strips at band 10 (decals) so they composite over the floor.
 */
export function applyEnvironmentMaterials(root: Object3D, clock: EnvironmentClock): () => void {
  const made = new Map<Material, Material>();
  root.traverse((obj) => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh) return;
    const swap = (m: Material) => {
      let out = made.get(m);
      if (!out) {
        out = environmentMaterial(m, clock);
        made.set(m, out);
      }
      return out;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (mats.some((m) => m.blending === AdditiveBlending)) {
      mesh.renderOrder = 10;
      for (const m of mats) m.side = DoubleSide;
    }
  });
  return () => {
    for (const [from, to] of made) if (from !== to) to.dispose();
  };
}
