import type { IconName } from '../../ui/components/Icon';
import type { OnlinePlayer, PresenceStatus } from './sessionTypes';

/** PARITY 15: the 1.x status words. */
export const PRESENCE_LABELS: Readonly<Record<PresenceStatus, string>> = { online: 'Online', searching: 'Searching for game', inGame: 'In game' };
export const PRESENCE_ICONS: Readonly<Record<PresenceStatus, IconName>> = { online: 'user', searching: 'search', inGame: 'sword' };
const ORDER: Readonly<Record<PresenceStatus, number>> = { searching: 0, online: 1, inGame: 2 };

/** Rows shown before "Show all" (the list can hold hundreds of players). */
export const PLAYERS_PAGE = 50;

/** You first, then players looking for a game, then the rest; each by rank. */
export function sortPlayers(players: readonly OnlinePlayer[]): OnlinePlayer[] {
  return [...players].sort((a, b) => Number(b.isSelf) - Number(a.isSelf) || ORDER[a.status] - ORDER[b.status] || b.rank - a.rank || a.username.localeCompare(b.username));
}
