/**
 * Display formatting shared by the WP-MENUS-B screens (English UI). Pure functions; the clock
 * is always passed in so screens stay deterministic in tests.
 */

const NUMBER = new Intl.NumberFormat('en-US');
const DAY_MONTH = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const DAY_MONTH_YEAR = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const TIME = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });

export function formatNumber(value: number): string {
  return NUMBER.format(value);
}

/** Signed change: "+25", "−25" (true minus), "±0". */
export function formatDelta(value: number): string {
  if (value === 0) return '±0';
  return value > 0 ? `+${NUMBER.format(value)}` : `−${NUMBER.format(Math.abs(value))}`;
}

/** 0–1 rate → "62.5%", "71.0%": always one decimal, so a column lines up (review L6). */
export function formatRate(rate: number): string {
  return `${(Math.round(rate * 1000) / 10).toFixed(1)}%`;
}

/**
 * Win rate of a profile, shown only from `minGames` games on (the server's leaderboard rule);
 * `null` below. The server's counters are the source: total games, wins.
 */
export function profileWinRate(wins: number, totalGames: number, minGames: number): number | null {
  if (totalGames < Math.max(1, minGames)) return null;
  return wins / totalGames;
}

/** Match length: "8:05" (m:ss) or "1:02:09". */
export function formatDuration(seconds: number | null | undefined): string | null {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return null;
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** "Today, 2:05 PM" / "Yesterday, 9:12 AM" / "Dec 17" / "Dec 17, 2025" (other year). */
export function formatWhen(iso: string, now: number): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date(now);
  // Calendar days, not 24 h: a DST day has 23 or 25 hours (review L5).
  const day = (offset: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset).getTime();
  const t = date.getTime();
  if (t >= day(0) && t < day(1)) return `Today, ${TIME.format(date)}`;
  if (t >= day(-1) && t < day(0)) return `Yesterday, ${TIME.format(date)}`;
  return date.getFullYear() === today.getFullYear() ? DAY_MONTH.format(date) : DAY_MONTH_YEAR.format(date);
}

/** "Dec 19, 2026". */
export function formatDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : DAY_MONTH_YEAR.format(date);
}

/**
 * Time left until `target`: "3d 4h", "5h 12m", "12m 30s", "45s"; `null` when it has passed.
 */
export function formatCountdown(targetIso: string, now: number): string | null {
  const target = Date.parse(targetIso);
  if (Number.isNaN(target)) return null;
  const left = Math.ceil((target - now) / 1000);
  if (left <= 0) return null;
  const d = Math.floor(left / 86_400);
  const h = Math.floor((left % 86_400) / 3600);
  const m = Math.floor((left % 3600) / 60);
  const s = left % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

/** "1 game" / "3 games". */
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${formatNumber(count)} ${count === 1 ? one : many}`;
}
