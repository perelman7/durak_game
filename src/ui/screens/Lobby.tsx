import { useState } from 'react';
import type { GameConfig } from '../../game/types';
import { roomLink } from '../../net/roomId';
import type { PathKind } from '../../room/protocol';
import type { RoomSession, RoomSnapshot } from '../../room/session';
import { MenuButton } from '../MenuButton';
import { StatsTable } from '../StatsTable';

const PATH_TEXT: Record<Exclude<PathKind, null>, string> = {
  self: 'вы',
  direct: 'напрямую',
  relay: 'через реле',
};

export function configLine(c: GameConfig): string {
  return `${c.deckSize} карт · до ${c.maxPlayers} игроков · ${c.mode === 'podkidnoy' ? 'подкидной' : 'переводной'}`;
}

export function Lobby({ session, snapshot, onMenu }: { session: RoomSession; snapshot: RoomSnapshot; onMenu?: () => void }) {
  const [copied, setCopied] = useState(false);
  const { lobby } = snapshot;
  const menu = onMenu && <MenuButton onLeave={onMenu} className="corner" />;

  if (!lobby || !snapshot.hostOnline) {
    return (
      <main className="screen">
        {menu}
        <h2>Ищем ведущего…</h2>
        <p className="muted">Ведущий должен быть на странице комнаты</p>
      </main>
    );
  }

  const online = lobby.players.filter((p) => p.online).length;
  // Пути в lobby — с точки зрения ведущего. Мой путь к ведущему = путь моей записи.
  const myPath = lobby.players.find((p) => p.id === snapshot.me)?.path ?? null;
  const pathOf = (id: string, path: PathKind): PathKind =>
    id === snapshot.me ? 'self' : id === lobby.hostId && !snapshot.isHost ? myPath : path;

  async function copy() {
    try {
      await navigator.clipboard.writeText(roomLink(lobby!.roomId, location.href));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <main className="screen">
      {menu}
      <div className="panel">
        <span className="muted">Комната</span>
        <div className="room-id">{lobby.roomId}</div>
        <button className="btn" onClick={copy}>
          {copied ? 'Скопировано' : 'Скопировать ссылку'}
        </button>
        <div className="muted">{configLine(lobby.config)}</div>
        <ul className="players">
          {lobby.players.map((p) => (
            <li key={p.id}>
              <span className={'dot' + (p.online ? ' on' : '')} aria-label={p.online ? 'online' : 'offline'} />
              <span className="name">{p.name}</span>
              {p.id === lobby.hostId && <span className="host-mark">ведущий</span>}
              {pathOf(p.id, p.path) && <span className="path">{PATH_TEXT[pathOf(p.id, p.path)!]}</span>}
            </li>
          ))}
        </ul>
        <StatsTable stats={lobby.stats} me={snapshot.me} />
        {lobby.phase === 'dealing' ? (
          <p className="muted">Тасуем колоду…</p>
        ) : snapshot.isHost ? (
          <button className="btn primary" disabled={online < 2} onClick={() => session.startGame()}>
            Начать
          </button>
        ) : (
          <p className="muted">Ждём, пока ведущий начнёт…</p>
        )}
      </div>
    </main>
  );
}
