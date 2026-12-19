/**
 * The packs bought in one go and how far the player has seen each of them. Kept in memory and
 * mirrored to sessionStorage (`mysteria.packs.v1`: this tab only, deleted once the last summary
 * was shown) so a reload or crash in the middle of an opening loses nothing — the cards are owned
 * the moment `buyPack` returned; coming back shows the summary.
 *
 * Only what `buyPack` returned plus the reveal progress is stored. A record is read back only
 * for the user who wrote it and only if its shape is valid; anything else is deleted.
 */
import { create } from 'zustand';
import type { CardBackRef, CardBackRarity, CardPack, PackCard, PackPurchase } from '../../data';
import type { CardType, Rarity } from '../../domain/types';
import { initialOpeningState, openingReducer, restoreOpeningState, type OpeningEvent, type OpeningPhase, type OpeningState } from './openingMachine';
import { packVariant, type PackVariant } from './packVariant';

export const OPENING_STORAGE_KEY = 'mysteria.packs.v1';

export interface OpeningPack {
  /** Unique within the session (React keys, scene remounts). */
  key: string;
  packId: number;
  packName: string;
  variant: PackVariant;
  /** Price paid per pack (for "buy another"), when known. */
  price: number | null;
  /** As returned by `buyPack`, in the server's order. */
  cards: PackCard[];
  goldBalance: number | null;
  cardBack: CardBackRef | null;
  state: OpeningState;
}

export interface OpeningSessionRecord {
  v: 1;
  userId: string;
  createdAt: number;
  packs: OpeningPack[];
  /** The pack on the stage. */
  index: number;
}

export interface BoughtPack {
  pack: Pick<CardPack, 'id' | 'name' | 'image' | 'price'>;
  purchase: PackPurchase;
}

// ---- storage ----------------------------------------------------------------------------------

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function storage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null; // blocked storage (privacy modes): memory only
  }
}

const RARITIES: readonly Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
const BACK_RARITIES: readonly CardBackRarity[] = ['common', 'rare', 'epic', 'legendary'];
const TYPES: readonly CardType[] = ['unit', 'spell', 'secret'];
const PHASES: readonly OpeningPhase[] = ['sealed', 'tearing', 'opening', 'revealing', 'backDrop', 'summary'];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isNumOrNull = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isFinite(v));
const isStr = (v: unknown): v is string => typeof v === 'string';

function validCard(v: unknown): v is PackCard {
  if (!isObj(v)) return false;
  return (
    isInt(v.id) &&
    isStr(v.name) &&
    TYPES.includes(v.type as CardType) &&
    (v.rarity === null || RARITIES.includes(v.rarity as Rarity)) &&
    isInt(v.manaCost) &&
    isNumOrNull(v.attack) &&
    isNumOrNull(v.health) &&
    isStr(v.effect) &&
    isStr(v.image) &&
    typeof v.isNew === 'boolean' &&
    isInt(v.owned)
  );
}

function validBack(v: unknown): v is CardBackRef | null {
  return v === null || (isObj(v) && isInt(v.id) && isStr(v.slug) && isStr(v.name) && BACK_RARITIES.includes(v.rarity as CardBackRarity));
}

function validState(v: unknown, cards: number): v is OpeningState {
  return (
    isObj(v) &&
    PHASES.includes(v.phase as OpeningPhase) &&
    typeof v.tear === 'number' &&
    Array.isArray(v.revealed) &&
    v.revealed.length === cards &&
    v.revealed.every((r) => typeof r === 'boolean') &&
    typeof v.hasBack === 'boolean' &&
    typeof v.backRevealed === 'boolean' &&
    typeof v.skipped === 'boolean'
  );
}

function validPack(v: unknown): v is OpeningPack {
  return (
    isObj(v) &&
    isStr(v.key) &&
    isInt(v.packId) &&
    isStr(v.packName) &&
    (v.variant === 'basic' || v.variant === 'premium') &&
    isNumOrNull(v.price) &&
    Array.isArray(v.cards) &&
    v.cards.length > 0 &&
    v.cards.length <= 10 &&
    v.cards.every(validCard) &&
    isNumOrNull(v.goldBalance) &&
    validBack(v.cardBack) &&
    validState(v.state, v.cards.length)
  );
}

/** Parses a stored record; `null` for anything malformed. */
export function parseOpeningRecord(raw: string | null): OpeningSessionRecord | null {
  if (!raw) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(v) || v.v !== 1 || !isStr(v.userId) || !v.userId || !isInt(v.createdAt) || !Array.isArray(v.packs) || !isInt(v.index)) return null;
  if (v.packs.length === 0 || v.packs.length > 20 || !v.packs.every(validPack)) return null;
  if (v.index < 0 || v.index >= v.packs.length) return null;
  return v as unknown as OpeningSessionRecord;
}

/** The stored record of `userId` (restored to a safe phase), else null; a foreign or broken record is deleted. */
export function loadOpeningRecord(userId: string, store: StorageLike | null = storage()): OpeningSessionRecord | null {
  if (!store) return null;
  let raw: string | null;
  try {
    raw = store.getItem(OPENING_STORAGE_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;
  const record = parseOpeningRecord(raw);
  if (!record || record.userId !== userId) {
    clearOpeningRecord(store);
    return null;
  }
  return { ...record, packs: record.packs.map((p) => ({ ...p, state: restoreOpeningState(p.state) })) };
}

export function saveOpeningRecord(record: OpeningSessionRecord, store: StorageLike | null = storage()): void {
  try {
    store?.setItem(OPENING_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // quota / blocked: the opening still works, only a reload would lose the summary
  }
}

export function clearOpeningRecord(store: StorageLike | null = storage()): void {
  try {
    store?.removeItem(OPENING_STORAGE_KEY);
  } catch {
    // ignore
  }
}

// ---- building ---------------------------------------------------------------------------------

export function openingPacksFrom(bought: readonly BoughtPack[], createdAt: number, allPacks: readonly Pick<CardPack, 'price'>[] = []): OpeningPack[] {
  return bought.map(({ pack, purchase }, i) => ({
    key: `${createdAt.toString(36)}-${i}`,
    packId: purchase.packId,
    packName: pack.name,
    variant: packVariant(pack, allPacks),
    price: pack.price,
    cards: purchase.cards,
    goldBalance: purchase.goldBalance,
    cardBack: purchase.cardBack,
    state: initialOpeningState(purchase.cards.length, purchase.cardBack !== null),
  }));
}

/** The last pack still waiting to be (fully) seen after `index`, or -1. */
export function nextUnseen(record: Pick<OpeningSessionRecord, 'packs' | 'index'>): number {
  for (let i = record.index + 1; i < record.packs.length; i++) if (record.packs[i].state.phase !== 'summary') return i;
  return -1;
}

/** Packs not opened yet, including the one on the stage while it is still sealed. */
export function packsLeft(record: Pick<OpeningSessionRecord, 'packs' | 'index'> | null): number {
  if (!record) return 0;
  return record.packs.filter((p, i) => i >= record.index && (p.state.phase === 'sealed' || p.state.phase === 'tearing')).length;
}

/** Packs bought together that still wait after the one on the stage (the "×n" counter). */
export function packsWaiting(record: Pick<OpeningSessionRecord, 'packs' | 'index'> | null): number {
  if (!record) return 0;
  return record.packs.filter((p, i) => i > record.index && p.state.phase !== 'summary').length;
}

/** An unfinished opening (the store offers "continue opening"). */
export function hasUnfinished(record: OpeningSessionRecord | null): boolean {
  return !!record && record.packs.some((p) => p.state.phase !== 'summary');
}

// ---- store ------------------------------------------------------------------------------------

interface OpeningSessionState {
  record: OpeningSessionRecord | null;
  /** Starts a new session with freshly bought packs (replaces any old one). */
  start: (userId: string, bought: readonly BoughtPack[], allPacks?: readonly Pick<CardPack, 'price'>[]) => void;
  /** Restores the stored record of this user (no-op when one is already in memory for them). */
  hydrate: (userId: string) => OpeningSessionRecord | null;
  /** Feeds the current pack's machine. */
  dispatch: (event: OpeningEvent) => void;
  /** Puts the next unseen pack on the stage; false when none is left. */
  next: () => boolean;
  /** Forgets the session (memory and storage). */
  finish: () => void;
}

/** Persist only when something survives a reload changes (not on every tear-drag frame). */
function persistable(a: OpeningState, b: OpeningState): boolean {
  const stored = (p: OpeningState['phase']) => (p === 'tearing' ? 'sealed' : p); // a drag is never restored
  return stored(a.phase) !== stored(b.phase) || a.backRevealed !== b.backRevealed || a.revealed.some((r, i) => r !== b.revealed[i]);
}

function persist(record: OpeningSessionRecord): void {
  // Once the last pack's summary is reached there is nothing left to lose: drop the copy.
  if (record.packs.every((p) => p.state.phase === 'summary')) clearOpeningRecord();
  else saveOpeningRecord(record);
}

/** What the tab stored, whoever it belongs to (screens compare the user; `hydrate` deletes foreign ones). */
function readStoredRecord(store: StorageLike | null = storage()): OpeningSessionRecord | null {
  try {
    const record = parseOpeningRecord(store?.getItem(OPENING_STORAGE_KEY) ?? null);
    return record && { ...record, packs: record.packs.map((p) => ({ ...p, state: restoreOpeningState(p.state) })) };
  } catch {
    return null;
  }
}

export const useOpeningSession = create<OpeningSessionState>()((set, get) => ({
  record: readStoredRecord(),
  start: (userId, bought, allPacks = []) => {
    const createdAt = Date.now();
    const record: OpeningSessionRecord = { v: 1, userId, createdAt, packs: openingPacksFrom(bought, createdAt, allPacks), index: 0 };
    saveOpeningRecord(record);
    set({ record });
  },
  hydrate: (userId) => {
    const current = get().record;
    if (current && current.userId === userId) return current;
    const loaded = loadOpeningRecord(userId);
    set({ record: loaded });
    return loaded;
  },
  dispatch: (event) => {
    const record = get().record;
    if (!record) return;
    const pack = record.packs[record.index];
    const state = openingReducer(pack.state, event);
    if (state === pack.state) return;
    const packs = record.packs.slice();
    packs[record.index] = { ...pack, state };
    const next = { ...record, packs };
    set({ record: next });
    if (persistable(pack.state, state)) persist(next);
  },
  next: () => {
    const record = get().record;
    if (!record) return false;
    const index = nextUnseen(record);
    if (index < 0) return false;
    const next = { ...record, index };
    set({ record: next });
    persist(next);
    return true;
  },
  finish: () => {
    clearOpeningRecord();
    set({ record: null });
  },
}));

/** The pack on the stage. */
export function currentPack(record: OpeningSessionRecord | null): OpeningPack | null {
  return record ? (record.packs[record.index] ?? null) : null;
}
