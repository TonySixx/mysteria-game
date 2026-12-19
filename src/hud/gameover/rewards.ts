/**
 * The rewards of a finished game as the HUD shows them. The store holds what `net` delivered
 * (`MatchRewards`, extended by protocol v2 with rank, unlocks, "did not count" and late
 * recording); this reads it defensively so a field the server did not send never breaks the
 * result screen.
 */
export interface RankChange {
  before: number;
  after: number;
  delta: number;
}

export interface UnlockedCardBack {
  id: string;
  name: string;
  rarity: string | null;
}

export interface HudRewards {
  gold: number;
  goldBalance: number | null;
  completedChallenges: Array<{ name: string; rewardGold: number }>;
  challengeProgress: Array<{ name: string; progress: number; target: number }>;
  rank: RankChange | null;
  unlockedCardBacks: UnlockedCardBack[];
  /** false = the game did not count (see `blockedReason`). */
  counts: boolean;
  blockedReason: string | null;
  /** false = the server will record the result a bit later (a `delayed` update follows). */
  recorded: boolean;
  /** This is the late update of an earlier `recorded: false`. */
  delayed: boolean;
  message: string | null;
}

const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

export function readRewards(raw: unknown): HudRewards | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = obj(raw);
  const rank = r.rank && typeof r.rank === 'object' ? obj(r.rank) : null;
  const before = rank ? num(rank.before, NaN) : NaN;
  const after = rank ? num(rank.after, NaN) : NaN;
  return {
    gold: num(r.gold),
    goldBalance: typeof r.goldBalance === 'number' ? r.goldBalance : null,
    completedChallenges: list(r.completedChallenges)
      .map(obj)
      .flatMap((c) => (str(c.name) ? [{ name: str(c.name) as string, rewardGold: num(c.rewardGold) }] : [])),
    challengeProgress: list(r.challengeProgress)
      .map(obj)
      .flatMap((c) => (str(c.name) ? [{ name: str(c.name) as string, progress: num(c.progress), target: Math.max(1, num(c.target, 1)) }] : [])),
    rank: Number.isFinite(before) && Number.isFinite(after) ? { before, after, delta: num(rank?.delta, after - before) } : null,
    unlockedCardBacks: list(r.unlockedCardBacks)
      .map(obj)
      .flatMap((b) => {
        const name = str(b.name) ?? str(b.slug);
        return name ? [{ id: String(b.id ?? b.slug ?? name), name, rarity: str(b.rarity) }] : [];
      }),
    counts: r.countsForRewards !== false,
    blockedReason: str(r.blockedReason),
    recorded: r.recorded !== false,
    delayed: r.delayed === true,
    message: str(r.message),
  };
}

export function signed(n: number): string {
  return n > 0 ? `+${n}` : n < 0 ? `\u2212${Math.abs(n)}` : '\u00b10';
}
