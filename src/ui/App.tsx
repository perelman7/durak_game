import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { GameConfig } from '../game/types';
import { newRoomId, parseHash } from '../net/roomId';
import type { RoomSession } from '../room/session';
import { setName } from '../room/storage';
import { NetDebug } from './NetDebug';
import { bootRoom } from './roomBoot';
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

export function App({ boot = bootRoom }: { boot?: Boot } = {}) {
  if (new URLSearchParams(location.search).get('debug') === 'net') return <NetDebug />;
  return <Rooms boot={boot} />;
}

function Rooms({ boot }: { boot: Boot }) {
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
      setName(name);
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
