/** Stable 0…1 phase seed from a whole id (FNV-1a), so neighbours never pulse in lockstep (review L1). */
export function idPhase(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 0x100000000;
}
