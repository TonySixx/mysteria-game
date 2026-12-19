import type { ModelDef } from '../modelRegistry';
import packPremium from '../../../assets/models/pack/pack-premium.glb';
import packBasic from '../../../assets/models/pack/pack-basic.glb';
import packStage from '../../../assets/models/pack/pack-stage.glb';

/**
 * Pack opening (WP-ASSET-MENU-PACK, built by tools/blender/pack/make_pack.py and make_pack_stage.py).
 *
 * `pack.premium` / `pack.basic`: the card tome, node prefix `pack` (pack__back, pack__pages,
 * pack__coverL / pack__coverR with origins on the hinges, pack__seal, pack__ribbon0..3,
 * pack__glow); anchors cardEmit, seal, hingeL, hingeR, fx. Front = +Z, top = +Y, 1.9 × 2.6 m.
 * `pack.stage`: the rune platform, node prefix `pack-stage` (static, runes, inlay, crystals,
 * shards); anchors pack, cardEmit, slot0..slot4, camera. Runtime contract and choreography hooks:
 * `src/scene/backdrops/pack/packSpec.ts`. Loaded on demand (store), never preloaded.
 */
export const models: ModelDef[] = [
  { id: 'pack.premium', url: packPremium, triangles: 1100 },
  { id: 'pack.basic', url: packBasic, triangles: 1100 },
  { id: 'pack.stage', url: packStage, triangles: 17000 },
];
