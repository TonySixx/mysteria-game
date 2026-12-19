// @vitest-environment node
import { DataTexture } from 'three';
import { describe, expect, it } from 'vitest';
import { createParticleSpawn, ParticleSystem } from './ParticleSystem';

const tex = () => new DataTexture(new Uint8Array(4), 1, 1);

describe('ParticleSystem', () => {
  it('writes consecutive spawns into consecutive ring slots and wraps', () => {
    const ps = new ParticleSystem(64, { sprites: tex(), noise: tex(), ramps: tex() });
    const data = (ps as unknown as { data: Float32Array }).data;
    const stride = data.length / ps.size;
    const p = createParticleSpawn();
    for (let i = 0; i < 70; i += 1) {
      p.x = i;
      ps.spawn(p);
    }
    // Slots 0…5 were overwritten by spawns 64…69, slot 6 still holds spawn 6.
    expect(data[0]).toBe(64);
    expect(data[5 * stride]).toBe(69);
    expect(data[6 * stride]).toBe(6);
    expect(ps.frameRoom).toBe(0);
    ps.update(1 / 60);
    expect(ps.frameRoom).toBe(64);
    ps.dispose();
  });
});
