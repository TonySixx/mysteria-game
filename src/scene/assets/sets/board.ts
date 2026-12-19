import type { ModelDef } from '../modelRegistry';
import floorLod0 from '../../../assets/models/board/board.glb';
import floorLod1 from '../../../assets/models/board/board-lod1.glb';
import ruinsLod0 from '../../../assets/models/board/board-ruins.glb';
import ruinsLod1 from '../../../assets/models/board/board-ruins-lod1.glb';
import shards from '../../../assets/models/board/board-shards.glb';

/**
 * Arcane Sanctum battlefield (WP-ASSET-BATTLEFIELD), built by tools/blender/board/make_*.py.
 * `board.floor.*`: play floor + ley seam; `board.ruins.*`: rim, ruins, crystal spires;
 * `board.shards`: floating rocks/crystals instanced in the void. Mounted by
 * `src/scene/environment/BattlefieldEnvironment.tsx` (lod by quality tier).
 */
export const BOARD_MODELS = {
  floor: { lod0: 'board.floor.lod0', lod1: 'board.floor.lod1' },
  ruins: { lod0: 'board.ruins.lod0', lod1: 'board.ruins.lod1' },
  shards: 'board.shards',
} as const;

export const models: ModelDef[] = [
  // literal ids: `npm run assets:check` reads them from this file
  { id: 'board.floor.lod0', url: floorLod0, triangles: 1000 },
  { id: 'board.floor.lod1', url: floorLod1, triangles: 1000 },
  { id: 'board.ruins.lod0', url: ruinsLod0, triangles: 20000 },
  { id: 'board.ruins.lod1', url: ruinsLod1, triangles: 8000 },
  { id: 'board.shards', url: shards, triangles: 1000 },
];
