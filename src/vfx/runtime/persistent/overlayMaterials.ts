import {
  BufferGeometry,
  CircleGeometry,
  Color,
  CustomBlending,
  CylinderGeometry,
  DoubleSide,
  FrontSide,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  SphereGeometry,
  type ColorRepresentation,
} from 'three';
import { TOKEN } from '../../../scene/layout/dimensions';
import { glsl } from '../shaders';
import vert from '../shaders/overlay.vert.glsl?raw';
import frag from '../shaders/overlay.frag.glsl?raw';

/**
 * Persistent token overlays (ARCHITECTURE §7: the board owns the meshes and their life, the
 * VFX runtime owns the look). Every material has the same surface, so the board animates them
 * all alike:
 *
 * - `uAmount` 0…1 grows / collapses the overlay (the board springs it to 1 when the keyword
 *   comes, to 0 when it goes quietly); 1…2 is the **pop** (shield broken, ice shattered, stealth
 *   revealed, silence lifted): animate 1 → 2 over ~0.35 s, then hide the mesh;
 * - `uTime` seconds (any clock); `uHit` 0…1 hit ripple (set 1, let it decay ~6/s);
 * - `uColor` main colour (linear; set with `Color.set('#RRGGBB')`).
 *
 * Geometry: `overlayGeometry(kind)` (shared, never dispose) is sized for a token (radius
 * `TOKEN.diameter / 2`); scale it for heroes. Render order 40–41 (overlays band). The runtime's
 * `overlay` layers only notify the board (`VfxHost.overlay`), they never touch these meshes.
 *
 * Shaders follow the scene/materials recipe (toneMapped, linear HDR, tone-mapping + colour-space
 * chunks). Bodies are painted at ≤ 1; only edges, fronts, hit ripples and pops are hot (bloom).
 */
export type OverlayMaterial = ShaderMaterial & {
  uniforms: {
    uAmount: { value: number };
    uTime: { value: number };
    uHit: { value: number };
    uColor: { value: Color };
    uDir: { value: number };
    uHeight: { value: number };
  };
};

export type OverlayGeometryKind = 'shield' | 'shell' | 'veil' | 'seal' | 'aura';

const KIND = { divineShield: 0, frostShell: 1, stealth: 2, silence: 3, aura: 4 } as const;
type Kind = keyof typeof KIND;

const R = TOKEN.diameter / 2;
/** Heights of the geometries below (object units), for the 0…1 height the shaders use. */
const HEIGHT: Record<OverlayGeometryKind, number> = {
  shield: R * 1.16 * 0.72 * (1 - Math.cos(Math.PI * 0.62)),
  shell: R * 1.04 * 0.5,
  veil: R * 1.1 * 0.8 * (1 - Math.cos(Math.PI * 0.55)),
  seal: 1,
  aura: 1.1,
};

function create(kind: Kind, color: ColorRepresentation, height: number, opts: { doubleSide?: boolean; dir?: number } = {}): OverlayMaterial {
  const material = new ShaderMaterial({
    name: `vfx.overlay.${kind}`,
    defines: { OVERLAY_KIND: KIND[kind] },
    vertexShader: vert,
    fragmentShader: glsl(frag),
    uniforms: {
      uAmount: { value: 0 },
      uTime: { value: 0 },
      uHit: { value: 0 },
      uColor: { value: new Color(color) },
      uDir: { value: opts.dir ?? 1 },
      uHeight: { value: height },
    },
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneMinusSrcAlphaFactor,
    side: opts.doubleSide ? DoubleSide : FrontSide,
    toneMapped: true,
  });
  return material as OverlayMaterial;
}

/** Golden hex-honeycomb bubble; grows from the base, ripples when hit, breaks cell by cell (pop). */
export function createDivineShieldMaterial(color: ColorRepresentation = '#FFC93C'): OverlayMaterial {
  return create('divineShield', color, HEIGHT.shield, { doubleSide: true });
}

/** Ice shell: frost creeps up, cracked facets whiten the art, sparkles; the pop shatters it. */
export function createFrostShellMaterial(color: ColorRepresentation = '#9BE8FF'): OverlayMaterial {
  return create('frostShell', color, HEIGHT.shell, { doubleSide: true });
}

/** Stealth: a dark smoky veil with shimmering bands; the pop reveals (dissolves) it. */
export function createStealthMaterial(color: ColorRepresentation = '#8A6BFF'): OverlayMaterial {
  return create('stealth', color, HEIGHT.veil);
}

/** Silence: a barred rune seal stamped onto the token face (use the `seal` geometry). */
export function createSilenceMaterial(color: ColorRepresentation = '#B678FF'): OverlayMaterial {
  return create('silence', color, HEIGHT.seal);
}

/**
 * Buff / debuff aura: streaks rising (`up`, buffs) or sinking (`down`, debuffs, curses) around the
 * token. Tints: buff `#FFD66B`, heal `#7CFFB2`, debuff / curse `#B26BFF`, poison `#8BE04E`.
 */
export function createAuraMaterial(color: ColorRepresentation, direction: 'up' | 'down' = 'up'): OverlayMaterial {
  return create('aura', color, HEIGHT.aura, { doubleSide: true, dir: direction === 'up' ? 1 : -1 });
}

const geometries = new Map<OverlayGeometryKind, BufferGeometry>();

/**
 * Shared overlay geometry for a token (never dispose). Base at y = 0 (the token's base):
 * `shield` dome over the token, `shell` low ice dome, `veil` stealth dome, `seal` flat disc for the
 * token face (lift it to the face height and tilt it with the token), `aura` open cylinder.
 */
export function overlayGeometry(kind: OverlayGeometryKind): BufferGeometry {
  let g = geometries.get(kind);
  if (g) return g;
  switch (kind) {
    case 'shield':
      g = new SphereGeometry(R * 1.16, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.62);
      g.scale(1, 0.72, 1);
      break;
    case 'shell':
      g = new SphereGeometry(R * 1.04, 28, 12, 0, Math.PI * 2, 0, Math.PI * 0.5);
      g.scale(1, 0.5, 1);
      break;
    case 'veil':
      g = new SphereGeometry(R * 1.1, 32, 14, 0, Math.PI * 2, 0, Math.PI * 0.55);
      g.scale(1, 0.8, 1);
      break;
    case 'seal':
      g = new CircleGeometry(R, 48);
      g.rotateX(-Math.PI / 2);
      break;
    case 'aura':
      g = new CylinderGeometry(R * 1.08, R * 1.02, HEIGHT.aura, 40, 1, true);
      g.translate(0, HEIGHT.aura / 2, 0);
      break;
  }
  // The dome geometries are centred on their sphere: move the cut to y = 0.
  if (kind === 'shield' || kind === 'shell' || kind === 'veil') {
    g.computeBoundingBox();
    const min = g.boundingBox?.min.y ?? 0;
    g.translate(0, -min, 0);
  }
  geometries.set(kind, g);
  return g;
}
