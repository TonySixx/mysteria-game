import type { ModelDef } from '../modelRegistry';
import menuSanctum from '../../../assets/models/menu/menu-sanctum.glb';
import menuSanctumLod1 from '../../../assets/models/menu/menu-sanctum-lod1.glb';

/**
 * Menu sanctum backdrop (WP-ASSET-MENU-PACK, built by tools/blender/menu/make_menu_sanctum.py).
 * Rendered by `src/scene/backdrops/menu/MenuBackdrop.tsx`; lod1 is the `environmentLod: 'lod1'`
 * variant (coarser baked light, same node names). Loaded after first paint, never preloaded.
 */
export const models: ModelDef[] = [
  { id: 'menu.sanctum', url: menuSanctum, triangles: 64000 },
  { id: 'menu.sanctum.lod1', url: menuSanctumLod1, triangles: 50000 },
];
