/**
 * Coloured inverted-hull outlines (style bible §1.4, ARCHITECTURE §6.6): the hull is drawn with
 * back faces only and every vertex is pushed along its projected NORMAL in clip space, so the
 * line has a near-constant on-screen width: 1.5–2.5 px at 1080p (scaled with the drawing-buffer
 * height, so 4K and phones look the same). `thickness` (world units) picks where in that range
 * an object sits: near, big pieces get the thick end, far, small ones the thin end.
 *
 * The hull must have ONE normal per position, or it tears open at hard edges. GLB hulls
 * (`<prefix>__<part>__outline`, docs/ASSETS.md §9) are welded with averaged normals by the
 * pipeline; `attachOutline` builds such a hull for code-made meshes (`smoothNormalsGeometry`).
 *
 * Use only on chunky meshes (token frame, hero medallion, cards, props): never on art planes,
 * gem text or the board (style bible risk 5).
 */
import { BackSide, BufferAttribute, BufferGeometry, Color, Mesh, ShaderMaterial, type ColorRepresentation, type Object3D } from 'three';
import { STAGE } from './stage';

export interface OutlineOptions {
  /** Max on-screen width in px at 1080p (default 2.5). */
  maxPx?: number;
  /** Min on-screen width in px at 1080p (default 1.5). */
  minPx?: number;
}

/** Default world thickness (≈ a token's gilded edge). */
export const OUTLINE_THICKNESS = 0.035;
export const OUTLINE_MIN_PX = 1.5;
export const OUTLINE_MAX_PX = 2.5;

const outlineCache = new Map<string, ShaderMaterial>();

/** Inverted-hull outline material. Shared per (colour, thickness, limits): do not mutate. */
export function createOutlineMaterial(color: ColorRepresentation = '#1A1240', thickness = OUTLINE_THICKNESS, opts: OutlineOptions = {}): ShaderMaterial {
  const c = new Color(color);
  const minPx = opts.minPx ?? OUTLINE_MIN_PX;
  const maxPx = opts.maxPx ?? OUTLINE_MAX_PX;
  const key = `${c.getHexString()}:${thickness}:${minPx}:${maxPx}`;
  const cached = outlineCache.get(key);
  if (cached) return cached;
  const material = new ShaderMaterial({
    name: `outline:#${c.getHexString()}`,
    side: BackSide,
    uniforms: {
      uColor: { value: c },
      uThickness: { value: thickness },
      uMinPx: { value: minPx },
      uMaxPx: { value: maxPx },
      uResolution: STAGE.uResolution,
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <batching_pars_vertex>
      #include <morphtarget_pars_vertex>
      #include <skinning_pars_vertex>
      uniform float uThickness;
      uniform float uMinPx;
      uniform float uMaxPx;
      uniform vec2 uResolution;
      void main() {
        #include <batching_vertex>
        #include <beginnormal_vertex>
        #include <morphnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <defaultnormal_vertex>
        #include <begin_vertex>
        #include <morphtarget_vertex>
        #include <skinning_vertex>
        #include <project_vertex>
        // Projected normal direction in pixels; the world thickness only picks the width
        // inside [min, max] px, so the line never vanishes far away nor gets fat up close.
        // BackSide defines FLIP_SIDED, which flips transformedNormal inward: undo it, the hull
        // must grow outward.
        vec3 n = normalize( transformedNormal );
        #ifdef FLIP_SIDED
          n = -n;
        #endif
        vec4 clipB = projectionMatrix * ( mvPosition + vec4( n * uThickness, 0.0 ) );
        vec2 ndcA = gl_Position.xy / gl_Position.w;
        vec2 ndcB = clipB.xy / clipB.w;
        vec2 dPx = ( ndcB - ndcA ) * 0.5 * uResolution;
        float len = length( dPx );
        float scale = uResolution.y / 1080.0;
        float widthPx = clamp( len, uMinPx * scale, uMaxPx * scale );
        vec2 dir = len > 1e-6 ? dPx / len : vec2( 0.0 );
        gl_Position.xy += dir * widthPx / ( 0.5 * uResolution ) * gl_Position.w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4( uColor, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  outlineCache.set(key, material);
  return material;
}

const smoothCache = new WeakMap<BufferGeometry, BufferGeometry>();

/**
 * Hull geometry for `geometry`: vertices at the same position (1e-4) share one averaged normal
 * so the hull does not split open at hard edges. Shares the position/index buffers; cached.
 */
export function smoothNormalsGeometry(geometry: BufferGeometry): BufferGeometry {
  const cached = smoothCache.get(geometry);
  if (cached) return cached;
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const out = new BufferGeometry();
  out.setAttribute('position', position);
  if (geometry.index) out.setIndex(geometry.index);
  for (const name of ['skinIndex', 'skinWeight'] as const) {
    const attr = geometry.getAttribute(name);
    if (attr) out.setAttribute(name, attr);
  }
  const count = position.count;
  const smoothed = new Float32Array(count * 3);
  if (normal) {
    const groups = new Map<string, number[]>();
    const q = (v: number) => Math.round(v * 1e4);
    for (let i = 0; i < count; i += 1) {
      const key = `${q(position.getX(i))},${q(position.getY(i))},${q(position.getZ(i))}`;
      let list = groups.get(key);
      if (!list) groups.set(key, (list = []));
      list.push(i);
    }
    for (const list of groups.values()) {
      let x = 0;
      let y = 0;
      let z = 0;
      for (const i of list) {
        x += normal.getX(i);
        y += normal.getY(i);
        z += normal.getZ(i);
      }
      const len = Math.hypot(x, y, z) || 1;
      for (const i of list) {
        smoothed[i * 3] = x / len;
        smoothed[i * 3 + 1] = y / len;
        smoothed[i * 3 + 2] = z / len;
      }
    }
  }
  out.setAttribute('normal', new BufferAttribute(smoothed, 3));
  geometry.computeBoundingSphere();
  out.boundingSphere = geometry.boundingSphere?.clone() ?? null;
  if (out.boundingSphere) out.boundingSphere.radius += 0.05;
  smoothCache.set(geometry, out);
  return out;
}

/** userData flag on outline meshes (so passes, raycasts and toggles can find them). */
export const OUTLINE_TAG = 'arcaneOutline';
/** Node-name suffix of GLB outline hulls (docs/ASSETS.md §9). */
export const OUTLINE_SUFFIX = '__outline';

/** Turns `mesh` into an outline hull: outline material, tagged, not raycastable. */
export function makeOutlineHull(mesh: Mesh, color: ColorRepresentation, thickness = OUTLINE_THICKNESS, opts?: OutlineOptions): Mesh {
  mesh.material = createOutlineMaterial(color, thickness, opts);
  mesh.userData[OUTLINE_TAG] = true;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.raycast = () => undefined;
  return mesh;
}

/**
 * Adds an outline hull child to a code-made `mesh` (generated smooth normals). Returns the hull,
 * or null when the mesh has no normals.
 */
export function attachOutline(mesh: Mesh, color: ColorRepresentation = '#1A1240', thickness = OUTLINE_THICKNESS, opts?: OutlineOptions): Mesh | null {
  if (!mesh.geometry.getAttribute('normal')) return null;
  const hull = makeOutlineHull(new Mesh(smoothNormalsGeometry(mesh.geometry)), color, thickness, opts);
  hull.name = `${mesh.name}${OUTLINE_SUFFIX}`;
  hull.renderOrder = mesh.renderOrder;
  mesh.add(hull);
  return hull;
}

/** Shows or hides every outline hull under `root` (quality tier toggle). */
export function setOutlinesVisible(root: Object3D, visible: boolean): void {
  root.traverse((o) => {
    if (o.userData[OUTLINE_TAG]) o.visible = visible;
  });
}
