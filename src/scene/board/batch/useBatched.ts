import { createContext, useContext, useEffect } from 'react';
import type { Object3D } from 'three';
import { useBoardUi } from '../hooks';
import type { BatchOwner } from './meshBatcher';

/** The batch owner of the piece being rendered (a token provides one; see MeshBatcher). */
export const BatchOwnerContext = createContext<BatchOwner | null>(null);

/** Draws the shareable meshes of `tree` through the board's batches while mounted. */
export function useBatched(tree: Object3D): void {
  const owner = useContext(BatchOwnerContext);
  const ui = useBoardUi();
  useEffect(() => (owner ? ui.batcher.register(owner, tree) : undefined), [owner, ui, tree]);
}
