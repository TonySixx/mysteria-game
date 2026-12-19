import type { ModelDef } from '../modelRegistry';
import packPremium from '../../../assets/models/pack/pack-premium.glb';
import packBasic from '../../../assets/models/pack/pack-basic.glb';
import packStage from '../../../assets/models/pack/pack-stage.glb';

/**
 * Pack opening (WP-ASSET-MENU-PACK, built by tools/blender/pack/make_pack.py and make_pack_stage.py).
 *
 * `pack.premium` / `pack.basic`: the card tome, node prefix `pack` (pack__back, pack__pages,
 * pack__coverL / pack__coverR with origins on the hinges, pack__seal, pack__ribbon0..3,
 * pack__glow); anchors cardEmit, seal, hingeL, hingeR, fx. Front = +Z, top = +Y, 2.2 × 2.1 m.
 * `pack.stage`: the modelled rune platform, parked dev-only (`?dev=backdrops&scene=pack-3d`); the
 * game shows the painted stage (split_stage.py → assets/models/pack/painted/, PaintedStage.tsx).
 * Runtime contract and choreography hooks: `src/scene/backdrops/pack/packSpec.ts`. Loaded on
 * demand (store), never preloaded.
 */
export const models: ModelDef[] = [
  { id: 'pack.premium', url: packPremium, triangles: 1100 },
  { id: 'pack.basic', url: packBasic, triangles: 1100 },
  { id: 'pack.stage', url: packStage, triangles: 17000 },
];
