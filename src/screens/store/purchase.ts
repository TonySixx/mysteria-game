import type { CardPack, PackPurchase } from '../../data';
import type { BoughtPack } from '../packs/openingSession';

export interface PurchaseOutcome {
  /** Packs the server sold, in order (each is exactly one `buyPack` result). */
  bought: BoughtPack[];
  /** Why the run stopped early (a `DataError`), else null. */
  error: unknown;
  /** How many packs were asked for. */
  requested: number;
}

let inFlight = false;

/** A purchase is running somewhere in the app (buttons stay disabled, a second click is ignored). */
export function purchaseInFlight(): boolean {
  return inFlight;
}

/**
 * Buys `count` packs one after another — one `buyPack` call per pack, never in parallel, and
 * never two runs at once (PARITY B27: one confirmed click = exactly the purchases it names).
 * Stops at the first failure and returns what was bought so far; the caller opens those.
 * Returns null when another purchase is still running.
 */
export async function buyPacks(
  pack: Pick<CardPack, 'id' | 'name' | 'image' | 'price'>,
  count: number,
  buy: (packId: number) => Promise<PackPurchase>,
  onProgress?: (done: number, total: number) => void,
): Promise<PurchaseOutcome | null> {
  if (inFlight) return null;
  const total = Math.max(1, Math.floor(count));
  inFlight = true;
  const bought: BoughtPack[] = [];
  try {
    for (let i = 0; i < total; i++) {
      onProgress?.(i, total);
      try {
        const purchase = await buy(pack.id);
        bought.push({ pack, purchase });
      } catch (error) {
        return { bought, error, requested: total };
      }
    }
    onProgress?.(total, total);
    return { bought, error: null, requested: total };
  } finally {
    inFlight = false;
  }
}

/** Test hook. */
export function resetPurchaseLock(): void {
  inFlight = false;
}
