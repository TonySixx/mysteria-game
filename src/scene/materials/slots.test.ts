import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CRYSTAL_PREFIX, EMISSIVE_PREFIX, SLOT_COLORS, SLOT_NAMES, SLOT_SPECS, slotColor, slotOf } from './slots';

describe('material slots', () => {
  it('names are unique and every name has a spec', () => {
    expect(new Set(SLOT_NAMES).size).toBe(SLOT_NAMES.length);
    for (const name of SLOT_NAMES) expect(SLOT_SPECS[name]).toBeDefined();
    expect(Object.keys(SLOT_SPECS).sort()).toEqual([...SLOT_NAMES].sort());
  });

  it('keeps the ARCHITECTURE §9 slots and the card back', () => {
    for (const name of ['M_Frame', 'M_Stone', 'M_Gem_Attack', 'M_Gem_Health', 'M_Gem_Mana', 'M_Art', 'M_Glass', 'M_CardBack']) {
      expect(SLOT_NAMES).toContain(name);
    }
  });

  it('every colour variant is spelled out', () => {
    for (const color of SLOT_COLORS) {
      expect(SLOT_NAMES).toContain(`${EMISSIVE_PREFIX}${color}`);
      expect(SLOT_NAMES).toContain(`${CRYSTAL_PREFIX}${color}`);
    }
    expect(slotColor('M_Emissive_Teal')).toBe('Teal');
    expect(slotColor('M_Crystal_Opponent')).toBe('Opponent');
    expect(slotColor('M_Stone')).toBeNull();
  });

  it('strips Blender duplicate suffixes and rejects unknown names', () => {
    expect(slotOf('M_Stone.001')).toBe('M_Stone');
    expect(slotOf('M_Frame')).toBe('M_Frame');
    expect(slotOf('Material.003')).toBeNull();
    expect(slotOf(undefined)).toBeNull();
  });

  it('every slot name is a plain literal in slots.ts (read by npm run assets:check)', () => {
    const source = readFileSync(resolve(__dirname, 'slots.ts'), 'utf8');
    const literals = new Set([...source.matchAll(/'(M_[A-Za-z0-9_]+)'/g)].map((m) => m[1]));
    for (const name of SLOT_NAMES) expect(literals.has(name)).toBe(true);
    // Nothing else that looks like a slot (apart from the two family prefixes).
    for (const literal of literals) expect([...SLOT_NAMES, EMISSIVE_PREFIX, CRYSTAL_PREFIX]).toContain(literal);
  });
});
