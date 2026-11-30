import { motion } from 'motion/react';
import type { RoomSession, RoomSnapshot } from '../../room/session';
import { StatsTable } from '../StatsTable';

export function GameOver({ session, snapshot, onMenu }: { session: RoomSession; snapshot: RoomSnapshot; onMenu?: () => void }) {
  const view = snapshot.view;
  if (!view) return null;
  const nameOf = (id: string) => snapshot.lobby?.players.find((p) => p.id === id)?.name ?? 'Игрок';
  const title = view.fool === null ? 'Ничья' : view.fool === snapshot.me ? 'Вы — дурак!' : `${nameOf(view.fool)} — дурак!`;
  const audit =
    snapshot.audit === 'ok' ? 'Колода проверена ✓' : snapshot.audit === 'mismatch' ? '⚠ колода подтасована' : 'Проверяем колоду…';

  return (
    <div className="modal-backdrop">
      <motion.div
        className="panel modal"
        role="dialog"
        aria-label="Конец партии"
        data-testid="game-over"
        data-fool={view.fool ?? ''}
        initial={{ scale: 0.85, opacity: 0, y: 20 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        transition={{ type: 'spring', duration: 0.5, bounce: 0.3 }}
      >
        <h2 className="gameover-title">{title}</h2>
        <StatsTable stats={snapshot.lobby?.stats} me={snapshot.me} />
        <p className={'audit' + (snapshot.audit === 'mismatch' ? ' bad' : snapshot.audit === 'ok' ? ' good' : '')}>{audit}</p>
        {snapshot.isHost ? (
          <button className="btn primary" onClick={() => session.nextGame()}>
            Ещё партию
          </button>
        ) : (
          <p className="muted">Ждём ведущего…</p>
        )}
        {onMenu && (
          <button className="btn" onClick={onMenu}>
            В меню
          </button>
        )}
      </motion.div>
    </div>
  );
}
