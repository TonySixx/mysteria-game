import { describe, expect, it } from 'vitest';
import { BOARD } from '../layout/dimensions';
import { slotOf } from '../materials/slots';
import { createEnvironmentClock } from './environmentClock';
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

describe('environment slots', () => {
  it('uses only slots the renderer knows', () => {
    // Material names in board.glb, board-ruins.glb and board-shards.glb (variants export bare).
    for (const name of ['M_Unlit', 'M_Rock', 'M_Crystal_Teal', 'M_Crystal_Violet', 'M_Ley_Self', 'M_Ley_Opponent', 'M_Glow']) {
      expect(slotOf(name), name).not.toBeNull();
    }
  });

  it('keeps a monotonic environment clock', () => {
    const clock = createEnvironmentClock();
    clock.advance(0.5);
    clock.advance(0.25);
    expect(clock.time.value).toBeCloseTo(0.75);
  });
});
