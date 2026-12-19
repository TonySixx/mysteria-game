import { log } from '../../core/log';
import { CARD_BACK_CATALOGUE, DEFAULT_CARD_BACK, lookupCardBackSlug, type CardBackRef } from './catalog';
import type { CardBackDef, CardBackSlug } from './types';

/**
 * Card-back registry (ARCHITECTURE §2.2): every `backs/<slug>.ts` exports `cardBack: CardBackDef`
 * and is picked up here. Pure data (texture URLs and numbers), safe for the menu entry chunk.
 */

const backs = new Map<CardBackSlug, CardBackDef>();

export function registerCardBacks(list: readonly CardBackDef[]): void {
  for (const def of list) {
    if (backs.has(def.slug)) log.warn('cardBacks', `card back "${def.slug}" registered twice`);
    backs.set(def.slug, def);
  }
}

const modules = import.meta.glob<{ cardBack?: CardBackDef }>(['./backs/*.ts', '!./backs/*.test.ts'], { eager: true });
for (const [path, mod] of Object.entries(modules)) {
  if (mod.cardBack) registerCardBacks([mod.cardBack]);
  else log.warn('cardBacks', `${path} does not export "cardBack"`);
}

/**
 * The design for a slug, DB id or the server's `{ id, slug }` object. Unknown or missing
 * references fall back to the default back (Sanctum Seal), with one warning per reference.
 */
export function getCardBack(ref: CardBackRef): CardBackDef {
  const known = lookupCardBackSlug(ref);
  const def = (known && backs.get(known)) || backs.get(DEFAULT_CARD_BACK);
  if (!def) throw new Error('card back registry is empty');
  if (ref !== null && ref !== undefined && def.slug !== known) {
    const key = JSON.stringify(ref);
    log.warnOnce('cardBacks', key, known ? `no design registered for "${known}", using ${def.slug}` : `unknown card back ${key}, using ${def.slug}`);
  }
  return def;
}

/** All registered designs in catalogue order (common → legendary). */
export function listCardBacks(): CardBackDef[] {
  return CARD_BACK_CATALOGUE.map((e) => backs.get(e.slug)).filter((d): d is CardBackDef => Boolean(d));
}
