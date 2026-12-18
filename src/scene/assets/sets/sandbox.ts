import type { ModelDef } from '../modelRegistry';
import sandboxGem from '../../../assets/models/sandbox-gem.glb';

/** Pipeline check model from the 3D sandbox (Blender → GLB → registry → useModel). */
export const models: ModelDef[] = [{ id: 'sandbox.gem', url: sandboxGem, triangles: 200 }];
