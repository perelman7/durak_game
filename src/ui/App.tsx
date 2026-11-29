import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { GameConfig } from '../game/types';
import { newRoomId, parseHash } from '../net/roomId';
import type { RoomSession } from '../room/session';
import { setName } from '../room/storage';
import { NetDebug } from './NetDebug';
import { bootRoom, hasSeat as savedSeat } from './roomBoot';
import { CreateRoom } from './screens/CreateRoom';
import { Denied } from './screens/Denied';
import { Home } from './screens/Home';
import { Lobby } from './screens/Lobby';
import { NameEntry } from './screens/NameEntry';
import { GameOver } from './table/GameOver';
import { Table } from './table/Table';
import './theme.css';
import { useRoom } from './useRoom';

type Boot = typeof bootRoom;

function subscribeHash(cb: () => void) {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
}
const getHash = () => location.hash;

function useHashRoom(): string | null {
  return parseHash(useSyncExternalStore(subscribeHash, getHash, getHash));
}

interface AppProps {
  boot?: Boot;
  /** Есть ли сохранённое место в комнате — тогда вход сразу, без ввода имени. */
  hasSeat?: (roomId: string) => boolean;
}

export function App({ boot = bootRoom, hasSeat = savedSeat }: AppProps = {}) {
  if (new URLSearchParams(location.search).get('debug') === 'net') return <NetDebug />;
  return <Rooms boot={boot} hasSeat={hasSeat} />;
}

function Rooms({ boot, hasSeat }: Required<AppProps>) {
  const roomId = useHashRoom();
  const [create, setCreate] = useState<'form' | GameConfig | null>(null);
  const [active, setActive] = useState<{ roomId: string; session: RoomSession } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const snap = useRoom(active?.session ?? null);

  // Ушли из комнаты (другой hash) — закрываем сессию.
  useEffect(() => {
    if (active && active.roomId !== roomId) {
      active.session.close();
      setActive(null);
    }
  }, [active, roomId]);

  const enter = useCallback(
    async (id: string, name: string, config: GameConfig | null) => {
      if (name) setName(name);
      setBusy(true);
      setError(null);
      try {
        const session = await boot(id, name, config);
        if (parseHash(location.hash) !== id) {
          session.close();
          return;
        }
        setActive({ roomId: id, session });
        setCreate(null);
      } catch {
        setError('Не удалось подключиться');
      } finally {
        setBusy(false);
      }
    },
    [boot],
  );

  // Перезагрузка вкладки: место за нами — входим сразу. Пустое имя: ведущий оставит прежнее.
  const rejoined = useRef<string | null>(null);
  useEffect(() => {
    if (!roomId || active || busy || create !== null || rejoined.current === roomId) return;
    if (!hasSeat(roomId)) return;
    rejoined.current = roomId;
    void enter(roomId, '', null);
  }, [roomId, active, busy, create, hasSeat, enter]);

  const goHome = useCallback(() => {
    active?.session.close();
    setActive(null);
    setCreate(null);
    setError(null);
    location.hash = '';
  }, [active]);

  if (roomId && active?.roomId === roomId && snap) {
    if (snap.denied) return <Denied reason={snap.denied} onHome={goHome} />;
    if (snap.view) {
      return (
        <>
          <Table key={active.roomId} session={active.session} snapshot={snap} />
          {snap.view.phase === 'finished' && <GameOver session={active.session} snapshot={snap} />}
        </>
      );
    }
    return <Lobby session={active.session} snapshot={snap} />;
  }

  if (roomId && create === null) {
    return <NameEntry busy={busy} error={error} onBack={goHome} onSubmit={(name) => void enter(roomId, name, null)} />;
  }

  if (create !== null && create !== 'form') {
    const config = create;
    return (
      <NameEntry
        busy={busy}
        error={error}
        onBack={() => setCreate('form')}
        onSubmit={(name) => {
          const id = newRoomId();
          location.hash = '#room=' + id;
          void enter(id, name, config);
        }}
      />
    );
  }

  if (create === 'form') return <CreateRoom onNext={setCreate} onBack={() => setCreate(null)} />;
  return <Home onCreate={() => setCreate('form')} />;
}
