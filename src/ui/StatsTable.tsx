import type { PlayerId } from '../game/types';
import { sortedStats, type RoomStats } from '../room/stats';

/** Счёт комнаты: победа / дурак / ничья. Пусто — ничего не рисует. */
export function StatsTable({ stats, me }: { stats: RoomStats | undefined; me: PlayerId }) {
  const rows = sortedStats(stats ?? {}).filter((r) => r.played > 0);
  if (rows.length === 0) return null;
  return (
    <table className="stats" data-testid="stats">
      <thead>
        <tr>
          <th>Игрок</th>
          <th>Победа</th>
          <th>Дурак</th>
          <th>Ничья</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className={r.id === me ? 'stats-me' : undefined} data-testid={`stats-${r.id}`}>
            <td>{r.id === me ? `${r.name} (вы)` : r.name}</td>
            <td>{r.wins}</td>
            <td>{r.fools}</td>
            <td>{r.draws}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
