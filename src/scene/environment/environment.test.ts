import { AdditiveBlending, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, ShaderMaterial, Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { BOARD } from '../layout/dimensions';
import { applyEnvironmentMaterials, createEnvironmentClock, environmentMaterial, slotOf } from './environmentMaterials';
import { PLATFORM, SHARD_COUNTS, shardPlacements, wispPlacements } from './environmentLayout';

describe('environment layout', () => {
  it('derives finite extents and placements from the layout constants', () => {
    for (const v of Object.values(PLATFORM)) expect(Number.isFinite(v)).toBe(true);
    for (const s of shardPlacements(SHARD_COUNTS.high)) expect(s.position.every(Number.isFinite)).toBe(true);
  });

  it('places shards deterministically', () => {
    expect(shardPlacements(12)).toEqual(shardPlacements(12));
    expect(shardPlacements(SHARD_COUNTS.high)).toHaveLength(SHARD_COUNTS.high);
  });

  it('keeps the composition when a lower tier drops shards', () => {
    const low = shardPlacements(SHARD_COUNTS.low);
    const high = shardPlacements(SHARD_COUNTS.high);
    expect(high.slice(0, low.length)).toEqual(low);
  });

  it('never floats a shard above the play floor', () => {
    for (const s of shardPlacements(SHARD_COUNTS.high)) {
      const [x, y, z] = s.position;
      const overFloor = Math.abs(x) < BOARD.halfWidth + 1 && z > PLATFORM.back && z < PLATFORM.front;
      if (overFloor) expect(y).toBeLessThan(-1);
    }
  });

  it('puts the nebula wisps below the platform', () => {
    for (const w of wispPlacements(10)) expect(w.position[1]).toBeLessThan(-4);
  });
});

describe('environment materials', () => {
  it('strips variant and duplicate suffixes from slot names', () => {
    expect(slotOf('M_Unlit.floor')).toBe('M_Unlit');
    expect(slotOf('M_Stone.001')).toBe('M_Stone');
    expect(slotOf('M_Glow')).toBe('M_Glow');
  });

  it('maps the environment slots', () => {
    const clock = createEnvironmentClock();
    const named = (name: string, map?: Texture) => {
      const m = new MeshStandardMaterial({ map: map ?? null });
      m.name = name;
      return m;
    };
    const tex = new Texture();
    const unlit = environmentMaterial(named('M_Unlit.floor', tex), clock) as MeshBasicMaterial;
    expect(unlit).toBeInstanceOf(MeshBasicMaterial);
    expect(unlit.map).toBe(tex);
    expect(unlit.toneMapped).toBe(false);
    const ley = environmentMaterial(named('M_Ley_Self'), clock) as ShaderMaterial;
    expect(ley.blending).toBe(AdditiveBlending);
    expect(ley.uniforms.time).toBe(clock.time);
    expect(environmentMaterial(named('M_Crystal_Teal'), clock)).toBeInstanceOf(MeshStandardMaterial);
    const other = named('M_Frame');
    expect(environmentMaterial(other, clock)).toBe(other);
  });

  it('swaps materials on a clone and draws additive strips after the floor', () => {
    const clock = createEnvironmentClock();
    const root = new Object3D();
    const floorMat = new MeshStandardMaterial();
    floorMat.name = 'M_Unlit.floor';
    const leyMat = new MeshStandardMaterial();
    leyMat.name = 'M_Ley_Opponent';
    const floor = new Mesh(new PlaneGeometry(), floorMat);
    const ley = new Mesh(new PlaneGeometry(), leyMat);
    root.add(floor, ley);
    const dispose = applyEnvironmentMaterials(root, clock);
    expect(floor.material).toBeInstanceOf(MeshBasicMaterial);
    expect(ley.renderOrder).toBe(10);
    dispose();
  });
});
