import { useMemo } from 'react';
import { Mesh, Object3D, type BufferGeometry, type Material } from 'three';
import { OUTLINE_TAG } from '../../materials/outline';
import { slotOf, type SlotName } from '../../materials/slots';
import { useModel } from '../../assets/useModel';
import { hullMaterial, slotMaterial, type PieceLook } from './pieceMaterials';

const OUTLINE_SUFFIX = '__outline';
const ANCHOR_PREFIX = 'anchor__';

export interface Piece {
  /** Clone of the model (shares geometry with the cached GLB). Mount with `<primitive>`. */
  root: Object3D;
  /** Meshes by node name (`token__art`, `hero__gemHealth`, …). */
  nodes: Record<string, Mesh>;
  /** Anchor empties by name without the prefix (`attackGem`, `fx`, …). */
  anchors: Record<string, Object3D>;
}

export interface PieceOptions extends PieceLook {
  /** Replaces `M_Art` (the piece's own art material). */
  art?: Material | null;
  /** Replaces `M_CardBack`. */
  cardBack?: Material | null;
  /** Outline hull thickness (world units; clamped on screen by WP-RENDER's outline). */
  outline?: number;
  /** Nodes left out of the clone (e.g. a model's own shadow when the board draws its own). */
  hide?: readonly string[];
  /** Per-slot replacements (e.g. a side-tinted well). Keep the object stable (module constant / memo). */
  overrides?: Partial<Record<SlotName, Material>> | null;
}

const noRaycast = () => undefined;

const flipped = new WeakMap<BufferGeometry, BufferGeometry>();

/**
 * glTF UVs start at the image's top-left (loaders upload with flipY off); the card-art cache
 * uploads with three's default flipY. Art windows get a v-flipped copy of their geometry (one
 * per GLB geometry, shared by every clone) so the art stands upright.
 */
function artGeometry(geometry: BufferGeometry): BufferGeometry {
  let out = flipped.get(geometry);
  if (!out) {
    out = geometry.clone();
    const uv = out.getAttribute('uv');
    if (uv) {
      for (let i = 0; i < uv.count; i += 1) uv.setY(i, 1 - uv.getY(i));
      uv.needsUpdate = true;
    }
    flipped.set(geometry, out);
  }
  return out;
}

/** Slot of the first material under a node (multi-material nodes load as a group of meshes). */
function firstSlot(node: Object3D | undefined): SlotName | null {
  let slot: SlotName | null = null;
  node?.traverse((o) => {
    if (slot || !(o instanceof Mesh)) return;
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    slot = slotOf(m?.name);
  });
  return slot;
}

/**
 * A WP-ASSET-PIECES model dressed for the board: per-use clone, board slot materials, outline
 * hulls, the caller's art / card-back materials, and lookups for its nodes and anchors. Pieces
 * never take part in picking (input goes through the board's proxy colliders), so raycasting
 * is switched off on every mesh. Suspends while the GLB loads.
 */
export function usePiece(id: string, opts: PieceOptions): Piece {
  const gltf = useModel(id);
  const { side, colorBlind, rarity, art, cardBack, outline = 0.03, hide, overrides } = opts;
  const hideKey = hide?.join('|') ?? '';
  const piece = useMemo(() => {
    const hidden = new Set(hideKey ? hideKey.split('|') : []);
    const root = gltf.scene.clone(true);
    const nodes: Record<string, Mesh> = {};
    const anchors: Record<string, Object3D> = {};
    // Slots of the outlined parts, read before their glTF materials are replaced.
    const slots = new Map<string, SlotName | null>();
    root.traverse((o) => {
      if (o.name.endsWith(OUTLINE_SUFFIX)) {
        const base = o.name.slice(0, -OUTLINE_SUFFIX.length);
        slots.set(base, firstSlot(root.getObjectByName(base)));
      }
    });
    const drop: Object3D[] = [];
    root.traverse((o) => {
      if (hidden.has(o.name) || hidden.has(o.name.replace(OUTLINE_SUFFIX, ''))) {
        drop.push(o);
        return;
      }
      if (o.name.startsWith(ANCHOR_PREFIX)) {
        anchors[o.name.slice(ANCHOR_PREFIX.length)] = o;
        return;
      }
      if (!(o instanceof Mesh)) return;
      o.raycast = noRaycast;
      if (o.name.endsWith(OUTLINE_SUFFIX)) {
        o.material = hullMaterial(slots.get(o.name.slice(0, -OUTLINE_SUFFIX.length)) ?? null, outline);
        o.userData[OUTLINE_TAG] = true;
        return;
      }
      nodes[o.name] = o;
      const vertexColors = o.geometry.getAttribute('color') !== undefined;
      const look = { side, colorBlind, rarity };
      const assign = (m: Material): Material => {
        const slot = slotOf(m.name);
        if (slot === 'M_Art') {
          if (art) o.geometry = artGeometry(o.geometry);
          return art ?? m;
        }
        if (slot === 'M_CardBack') return cardBack ?? m;
        const own = slot ? overrides?.[slot] : undefined;
        if (own) return own;
        return slotMaterial(slot, look, vertexColors);
      };
      o.material = Array.isArray(o.material) ? o.material.map(assign) : assign(o.material);
    });
    for (const o of drop) o.removeFromParent();
    return { root, nodes, anchors };
  }, [gltf, side, colorBlind, rarity, art, cardBack, outline, hideKey, overrides]);
  // Materials are shared (board cache / caller-owned) and geometry belongs to the GLB cache:
  // nothing to dispose with the clone.
  return piece;
}
