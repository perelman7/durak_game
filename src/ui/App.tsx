import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { GameConfig } from '../game/types';
import { newRoomId, parseHash } from '../net/roomId';
import type { RoomSession } from '../room/session';
import { setName } from '../room/storage';
import { NetDebug } from './NetDebug';
import { watchResume } from './resume';
import { bootRoom, lastRoom as savedLastRoom, rememberRoom as saveLastRoom, hasSeat as savedSeat } from './roomBoot';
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

/** Повторы переподключения: 2 → 4 → 8 … ≤ 30 с. */
export const REJOIN_BACKOFF_START_MS = 2000;
export const REJOIN_BACKOFF_MAX_MS = 30_000;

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
  /** Подписка на «вкладка вернулась» (iOS обрывает связь в фоне). */
  onResume?: (cb: () => void) => () => void;
  /** Последняя комната (кнопка «Вернуться в игру»). */
  lastRoom?: () => string | null;
  rememberRoom?: (roomId: string) => void;
}

export function App({
  boot = bootRoom,
  hasSeat = savedSeat,
  onResume = watchResume,
  lastRoom = savedLastRoom,
  rememberRoom = saveLastRoom,
}: AppProps = {}) {
  if (new URLSearchParams(location.search).get('debug') === 'net') return <NetDebug />;
  return <Rooms boot={boot} hasSeat={hasSeat} onResume={onResume} lastRoom={lastRoom} rememberRoom={rememberRoom} />;
}

function Rooms({ boot, hasSeat, onResume, lastRoom, rememberRoom }: Required<AppProps>) {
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
        rememberRoom(id);
      } catch {
        setError('Не удалось подключиться');
      } finally {
        setBusy(false);
      }
    },
    [boot, rememberRoom],
  );

  // Возврат на вкладку: старая связь, скорее всего, мертва — закрываем сессию и входим заново.
  // Место и снимок ведущего уже в хранилище, поэтому createConfig не нужен. Пока входим —
  // на экране последний снимок старой сессии и плашка, ходы заблокированы.
  const [reconnecting, setReconnecting] = useState(false);
  const activeRef = useRef(active);
  activeRef.current = active;
  const rejoining = useRef(false);
  useEffect(() => {
    let disposed = false;
    let wake: (() => void) | null = null;
    const sleep = (ms: number) =>
      new Promise<void>((r) => {
        const t = setTimeout(r, ms);
        wake = () => {
          clearTimeout(t);
          r();
        };
      });
    const rejoin = async () => {
      const cur = activeRef.current;
      if (!cur || rejoining.current) return;
      rejoining.current = true;
      setReconnecting(true);
      cur.session.close();
      const stillHere = () => !disposed && parseHash(location.hash) === cur.roomId && activeRef.current === cur;
      let delay = REJOIN_BACKOFF_START_MS;
      try {
        while (stillHere()) {
          try {
            const session = await boot(cur.roomId, '', null);
            if (!stillHere()) {
              session.close();
              return;
            }
            setActive({ roomId: cur.roomId, session });
            return;
          } catch {
            await sleep(delay);
            delay = Math.min(delay * 2, REJOIN_BACKOFF_MAX_MS);
          }
        }
      } finally {
        rejoining.current = false;
        if (!disposed) setReconnecting(false);
      }
    };
    const stop = onResume(() => void rejoin());
    return () => {
      disposed = true;
      wake?.();
      stop();
    };
  }, [boot, onResume]);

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
    // Чтобы «Вернуться в игру» снова вошло в ту же комнату по сохранённому месту.
    rejoined.current = null;
    location.hash = '';
  }, [active]);

  if (roomId && active?.roomId === roomId && snap) {
    if (snap.denied) return <Denied reason={snap.denied} onHome={goHome} />;
    const banner = reconnecting && (
      <div className="reconnect-overlay" role="status">
        <div className="reconnect-banner">Переподключение…</div>
      </div>
    );
    if (snap.view) {
      return (
        <>
          <Table key={active.roomId} session={active.session} snapshot={snap} onMenu={goHome} />
          {snap.view.phase === 'finished' && <GameOver session={active.session} snapshot={snap} onMenu={goHome} />}
          {banner}
        </>
      );
    }
    return (
      <>
        <Lobby session={active.session} snapshot={snap} onMenu={goHome} />
        {banner}
      </>
    );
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
  const last = lastRoom();
  return <Home onCreate={() => setCreate('form')} resumeRoom={last && hasSeat(last) ? last : null} />;
}
