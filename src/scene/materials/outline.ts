/**
 * Coloured inverted-hull outlines (style bible §1.4): the mesh is drawn again with back faces
 * only, pushed out along SMOOTH normals. Thickness is given in world units (0.035 ≈ a token's
 * edge) and clamped on screen to 1–3 px at 1080p (scaled with the drawing buffer), so outlines
 * stay thin and even on near hand cards, far tokens, phones and 4K alike.
 *
 * Use only on chunky meshes (token frame, hero medallion, cards, props) — never on art planes,
 * gem text or the board (style bible risk 5).
 */
import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  Mesh,
  ShaderMaterial,
  type ColorRepresentation,
  type Object3D,
} from 'three';
import { STAGE } from './stage';

export interface OutlineOptions {
  /** Max on-screen width in px at 1080p (default 2.6). */
  maxPx?: number;
  /** Min on-screen width in px at 1080p (default 1.2). */
  minPx?: number;
}

const outlineCache = new Map<string, ShaderMaterial>();

/** Inverted-hull outline material. Shared per (colour, thickness, limits): do not mutate. */
export function createOutlineMaterial(color: ColorRepresentation = '#1A1240', thickness = 0.035, opts: OutlineOptions = {}): ShaderMaterial {
  const c = new Color(color);
  const key = `${c.getHexString()}:${thickness}:${opts.minPx ?? ''}:${opts.maxPx ?? ''}`;
  const cached = outlineCache.get(key);
  if (cached) return cached;
  const material = new ShaderMaterial({
    name: `outline:${c.getHexString()}`,
    side: BackSide,
    uniforms: {
      uColor: { value: c },
      uThickness: { value: thickness },
      uMinPx: { value: opts.minPx ?? 1.2 },
      uMaxPx: { value: opts.maxPx ?? 2.6 },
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
        vec3 n = normalize( transformedNormal );
        vec4 clipB = projectionMatrix * ( mvPosition + vec4( n * uThickness, 0.0 ) );
        vec2 ndcA = gl_Position.xy / gl_Position.w;
        vec2 ndcB = clipB.xy / clipB.w;
        vec2 dPx = ( ndcB - ndcA ) * 0.5 * uResolution;
        float len = length( dPx );
        float scale = uResolution.y / 1080.0;
        float widthPx = clamp( len, uMinPx * scale, uMaxPx * scale );
        vec2 dir = len > 1e-5 ? dPx / len : vec2( 0.0 );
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
 * Copy of `geometry` (sharing its position/index buffers) whose normals are averaged over all
 * vertices at the same position, so the hull does not split open at hard edges.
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
  out.boundingSphere = geometry.boundingSphere;
  out.boundingBox = geometry.boundingBox;
  smoothCache.set(geometry, out);
  return out;
}

/** Tag on outline meshes (so passes and raycasts can skip them). */
export const OUTLINE_TAG = 'arcaneOutline';

/**
 * Adds an outline hull child to `mesh` (generated smooth normals). Returns the hull, or null
 * when the mesh has no normals. Raycasting ignores the hull.
 */
export function attachOutline(mesh: Mesh, color: ColorRepresentation = '#1A1240', thickness = 0.035, opts?: OutlineOptions): Mesh | null {
  if (!mesh.geometry.getAttribute('normal')) return null;
  const hull = new Mesh(smoothNormalsGeometry(mesh.geometry), createOutlineMaterial(color, thickness, opts));
  hull.name = `${mesh.name}__outline`;
  hull.userData[OUTLINE_TAG] = true;
  hull.renderOrder = mesh.renderOrder;
  hull.raycast = () => undefined;
  mesh.add(hull);
  return hull;
}

/** Shows or hides every outline hull under `root` (quality tier toggle). */
export function setOutlinesVisible(root: Object3D, visible: boolean): void {
  root.traverse((o) => {
    if (o.userData[OUTLINE_TAG]) o.visible = visible;
  });
}
