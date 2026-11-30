import type { GameConfig, PlayerId } from '../game/types';

export interface PlayerStats {
  name: string;
  played: number;
  /** Не остался дураком (и не ничья). */
  wins: number;
  fools: number;
  draws: number;
}

export type RoomStats = Record<PlayerId, PlayerStats>;

/** Сколько партий учитывается на игрока; дальше его счёт замирает. */
export const MAX_GAMES = 1024;
/** Сколько игроков помнит статистика комнаты — максимум игроков, который можно выбрать при создании. */
export const MAX_STATS_PLAYERS: GameConfig['maxPlayers'] = 6;
/** Сколько записей разбираем из чужих данных, прежде чем обрезать до MAX_STATS_PLAYERS. */
const MAX_PARSE = 64;
const MAX_NAME = 40;
const PLAYER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const validId = (id: string) => PLAYER_ID_RE.test(id) && !(id in Object.prototype);

/** Оставить не больше MAX_STATS_PLAYERS: сначала текущие игроки, затем сыгравшие больше. */
function cap(stats: RoomStats, keep: PlayerId[] = []): RoomStats {
  const ids = Object.keys(stats);
  if (ids.length <= MAX_STATS_PLAYERS) return stats;
  const pinned = new Set(keep);
  ids.sort((a, b) => Number(pinned.has(b)) - Number(pinned.has(a)) || stats[b]!.played - stats[a]!.played);
  const out: RoomStats = {};
  for (const id of ids.slice(0, MAX_STATS_PLAYERS)) out[id] = stats[id]!;
  return out;
}

/** Учесть итог партии. Не мутирует stats. fool === null — ничья. */
export function addResult(
  stats: RoomStats,
  players: PlayerId[],
  fool: PlayerId | null,
  names: Record<PlayerId, string>,
): RoomStats {
  const out: RoomStats = { ...stats };
  for (const id of players) {
    if (!validId(id)) continue;
    const prev = out[id] ?? { name: '', played: 0, wins: 0, fools: 0, draws: 0 };
    if (prev.played >= MAX_GAMES) continue;
    out[id] = {
      name: names[id] || prev.name || 'Игрок',
      played: prev.played + 1,
      wins: prev.wins + (fool !== null && fool !== id ? 1 : 0),
      fools: prev.fools + (fool === id ? 1 : 0),
      draws: prev.draws + (fool === null ? 1 : 0),
    };
  }
  return cap(out, players);
}

const count = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(Math.floor(v), MAX_GAMES) : 0;

/** Статистика пришла от ведущего (или из снимка) — форму не доверяем. */
export function sanitizeStats(raw: unknown): RoomStats {
  const out: RoomStats = {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
  for (const [id, v] of Object.entries(raw)) {
    if (Object.keys(out).length >= MAX_PARSE) break;
    if (!validId(id) || typeof v !== 'object' || v === null) continue;
    const r = v as Record<string, unknown>;
    const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, MAX_NAME) : 'Игрок';
    out[id] = { name, played: count(r.played), wins: count(r.wins), fools: count(r.fools), draws: count(r.draws) };
  }
  return cap(out);
}

/** Для таблицы: больше побед выше, при равенстве — меньше раз дураком. */
export function sortedStats(stats: RoomStats): (PlayerStats & { id: PlayerId })[] {
  return Object.entries(stats)
    .map(([id, s]) => ({ id, ...s }))
    .sort((a, b) => b.wins - a.wins || a.fools - b.fools || a.name.localeCompare(b.name));
}
