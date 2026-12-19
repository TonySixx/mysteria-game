/**
 * Runtime materials of the painted backdrops (menu sanctum, pack altar). Static stone is fully
 * baked in Blender (light × albedo in COLOR_0), so it is drawn as painted, exactly like the
 * `M_Unlit` slot promises; metals get a palette colour × baked light plus a moving glint;
 * emissive slots glow above 1.0 so the bloom pass (threshold ≥ 1) picks them up.
 *
 * Interim until WP-RENDER's `materialForSlot` covers these looks; the slot → material mapping
 * stays in this one file.
 */
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  FrontSide,
  MeshBasicMaterial,
  NormalBlending,
  type Material,
  type Mesh,
  type Object3D,
  type Texture,
} from 'three';

/** Shared uniforms of one backdrop instance: animation clock and the grade of the baked surfaces. */
export interface BackdropUniforms {
  uTime: { value: number };
  /** 0 = frozen (reduced motion / stills), 1 = full motion. */
  uMotion: { value: number };
  /** Grade of baked surfaces: out = gain · in^gamma (contrast without a re-bake). */
  uGamma: { value: number };
  uGain: { value: number };
  /** Contrast of the greyscale stone detail texture around its mean (1 = as authored). */
  uDetail: { value: number };
  /** Linear-space mean of the detail texture (pivot of `uDetail`). */
  uDetailMean: { value: number };
  /** Distance haze toward `uHazeColor`: amount = max · clamp((d − start) / span)^0.85. */
  uHazeColor: { value: Color };
  uHaze: { value: [number, number, number] };
}

export interface BackdropGrade {
  gamma: number;
  gain: number;
  detail: number;
  detailMean: number;
  hazeColor: string;
  /** [start, span, max] */
  haze: [number, number, number];
}

export function createBackdropUniforms(grade?: Partial<BackdropGrade>): BackdropUniforms {
  return {
    uTime: { value: 0 },
    uMotion: { value: 1 },
    uGamma: { value: grade?.gamma ?? 1 },
    uGain: { value: grade?.gain ?? 1 },
    uDetail: { value: grade?.detail ?? 1 },
    uDetailMean: { value: grade?.detailMean ?? 0.73 },
    uHazeColor: { value: new Color(grade?.hazeColor ?? '#3A1C7A') },
    uHaze: { value: grade?.haze ?? [1e4, 1, 0] },
  };
}

const GRADE_UNIFORMS = 'uniform float uGamma;\nuniform float uGain;\nuniform float uDetail;\nuniform float uDetailMean;\nuniform vec3 uHazeColor;\nuniform vec3 uHaze;';

/** GLSL applying the grade and haze to `outgoingLight` (needs vWorldPos). */
const GRADE_GLSL = `
  outgoingLight = uGain * pow(max(outgoingLight, vec3(0.0)), vec3(uGamma));
  {
    float hd = length(vWorldPos - cameraPosition);
    float hz = uHaze.z * pow(clamp((hd - uHaze.x) / uHaze.y, 0.0, 1.0), 0.85);
    outgoingLight = mix(outgoingLight, uHazeColor, hz);
  }`;

const SLOT_SUFFIX = /\.\d+$/;

/** Slot name of a glTF material (`M_Stone.001` → `M_Stone`). */
export function slotOf(material: Material): string {
  return material.name.replace(SLOT_SUFFIX, '');
}

/** sRGB hex → linear Color scaled by `intensity` (HDR emissive values). */
export function hdr(hex: string, intensity = 1): Color {
  return new Color(hex).multiplyScalar(intensity);
}

export interface SlotLook {
  /** Palette colour (sRGB hex) for metal / emissive / crystal slots. */
  color?: string;
  intensity?: number;
  /** Additive glow (glyph decals) instead of opaque. */
  additive?: boolean;
  /** Metal glint strength. */
  shine?: number;
  /** Metals without baked COLOR_0 (cards, props): simple key-light shading instead. */
  lit?: boolean;
  /** Pulse amount 0..1 and speed (Hz). */
  pulse?: number;
  speed?: number;
}

function withWorldPos(material: MeshBasicMaterial, uniforms: BackdropUniforms, frag: (shader: string) => string, key: string): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;\nvarying vec3 vWorldNormal;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWorldNormal = normalize(mat3(modelMatrix) * normal);',
      );
    shader.fragmentShader = frag(
      shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>\nuniform float uTime;\nuniform float uMotion;\n${GRADE_UNIFORMS}\nvarying vec3 vWorldPos;\nvarying vec3 vWorldNormal;`,
      ),
    );
  };
  material.customProgramCacheKey = () => key;
}

/**
 * Fully baked surface: detail texture × COLOR_0, graded (contrast, distance haze), no lighting,
 * no tone mapping (shown as painted).
 */
export function bakedMaterial(uniforms: BackdropUniforms, map: Texture | null): MeshBasicMaterial {
  const mat = new MeshBasicMaterial({ map, vertexColors: true, toneMapped: false });
  withWorldPos(
    mat,
    uniforms,
    (fs) =>
      fs
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
            vec4 sd = texture2D(map, vMapUv);
            float dl = dot(sd.rgb, vec3(0.3333));
            diffuseColor.rgb *= clamp(uDetailMean + (dl - uDetailMean) * uDetail, 0.05, 1.5);
          #endif`,
        )
        .replace('#include <opaque_fragment>', `${GRADE_GLSL}\n#include <opaque_fragment>`),
    'backdrop-baked',
  );
  return mat;
}

/** Gilded trim: palette gold × baked light (COLOR_0) + a view-dependent highlight and a slow glint sweep. */
export function bakedMetalMaterial(uniforms: BackdropUniforms, look: SlotLook = {}): MeshBasicMaterial {
  const mat = new MeshBasicMaterial({ color: new Color(look.color ?? '#E6A23C'), vertexColors: !look.lit, toneMapped: false });
  const shine = (look.shine ?? 0.6).toFixed(3);
  const shade = look.lit
    ? // polished-gold banding (light/dark streaks across the part) × key light
      'outgoingLight *= mix(0.5, 1.3, 0.5 + 0.5 * sin(dot(vWorldPos, vec3(1.1, 1.6, 0.4)))) * (0.55 + 0.55 * max(dot(N, L), 0.0));'
    : '';
  withWorldPos(mat, uniforms, (fs) =>
    fs.replace(
      '#include <opaque_fragment>',
      `{
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 N = normalize(vWorldNormal);
        vec3 L = normalize(vec3(-0.45, 0.8, 0.55));
        float spec = pow(max(dot(reflect(-L, N), V), 0.0), 14.0);
        float rim = pow(1.0 - abs(dot(N, V)), 3.0);
        float sweep = smoothstep(0.92, 1.0, sin((vWorldPos.x * 0.35 + vWorldPos.y * 0.5 - uTime * 0.9 * uMotion) * 1.3));
        ${shade}
        outgoingLight *= 1.0 + ${shine} * (1.6 * spec + 0.5 * rim) + 0.8 * ${shine} * sweep;
      }
      ${look.lit ? '' : GRADE_GLSL}
      #include <opaque_fragment>`,
    ),
  `backdrop-metal-${look.lit ? 'lit' : 'baked'}-${shine}`);
  return mat;
}

/**
 * Painted prop surface without baked light (pack tome leather, pages, cloth): texture / colour ×
 * a soft key light from the upper left, not tone-mapped (the painted colours stay as authored).
 */
export function paintedMaterial(
  uniforms: BackdropUniforms,
  map: Texture | null,
  look: { color?: string; vertexColors?: boolean; doubleSided?: boolean; ambient?: number } = {},
): MeshBasicMaterial {
  const mat = new MeshBasicMaterial({
    color: new Color(look.color ?? '#ffffff'),
    map,
    vertexColors: !!look.vertexColors,
    side: look.doubleSided ? DoubleSide : FrontSide,
    toneMapped: false,
  });
  const ambient = (look.ambient ?? 0.55).toFixed(3);
  withWorldPos(
    mat,
    uniforms,
    (fs) =>
      fs.replace(
        '#include <opaque_fragment>',
        `{
          vec3 N = normalize(vWorldNormal) * (gl_FrontFacing ? 1.0 : -1.0);
          vec3 L = normalize(vec3(-0.35, 0.75, 0.55));
          outgoingLight *= ${ambient} + (1.0 - ${ambient}) * 1.25 * max(dot(N, L), 0.0);
        }
        #include <opaque_fragment>`,
      ),
    `backdrop-painted-${ambient}`,
  );
  return mat;
}

/** Emissive slot: palette colour × intensity (HDR), pulsing; `additive` for alpha-masked glyph decals. */
export function emissiveMaterial(uniforms: BackdropUniforms, map: Texture | null, look: SlotLook): MeshBasicMaterial {
  const mat = new MeshBasicMaterial({
    color: hdr(look.color ?? '#2EE6D6', look.intensity ?? 1.5),
    map,
    transparent: !!look.additive,
    blending: look.additive ? AdditiveBlending : NormalBlending,
    depthWrite: !look.additive,
    side: look.additive ? DoubleSide : FrontSide,
    // display-range palette colours: saturated without bloom; the bloom pass (threshold ≥ 1)
    // picks up intensities above 1 once WP-RENDER's post stack is in
    toneMapped: false,
  });
  const pulse = (look.pulse ?? 0).toFixed(3);
  const speed = (look.speed ?? 0.5).toFixed(3);
  withWorldPos(mat, uniforms, (fs) =>
    fs.replace(
      '#include <opaque_fragment>',
      `outgoingLight *= 1.0 - ${pulse} * 0.5 + ${pulse} * 0.5 * sin(6.2831 * (uTime * ${speed} * uMotion + vWorldPos.x * 0.05 + vWorldPos.z * 0.04));
      #include <opaque_fragment>`,
    ),
  `backdrop-emissive-${look.additive ? 'add' : 'opaque'}-${pulse}-${speed}`);
  return mat;
}

/** Replaces every mesh material under `root` via `pick(slot, original)`; returns the new materials (dispose them on unmount). */
export type GltfMaterial = Material & { map?: Texture | null };

export function applyBackdropMaterials(root: Object3D, pick: (slot: string, original: GltfMaterial) => Material | null): Material[] {
  const created = new Map<Material, Material>();
  root.traverse((obj) => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh) return;
    const swap = (m: Material): Material => {
      let next = created.get(m);
      if (!next) {
        next = pick(slotOf(m), m as GltfMaterial) ?? m;
        created.set(m, next);
      }
      return next;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
  const originals = new Set(created.keys());
  return [...new Set(created.values())].filter((m) => !originals.has(m));
}
