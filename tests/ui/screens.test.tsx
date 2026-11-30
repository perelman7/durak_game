// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LobbyInfo, LobbyPlayer } from '../../src/room/protocol';
import { SnapshotStore, type RoomSession, type RoomSnapshot } from '../../src/room/session';
import { App } from '../../src/ui/App';
import { CreateRoom } from '../../src/ui/screens/CreateRoom';
import { Denied } from '../../src/ui/screens/Denied';
import { Lobby } from '../../src/ui/screens/Lobby';

function fakeSession(snap: RoomSnapshot): RoomSession & { store: SnapshotStore; startGame: ReturnType<typeof vi.fn<() => void>> } {
  const store = new SnapshotStore(snap);
  return {
    store,
    getSnapshot: () => store.get(),
    subscribe: (cb) => store.subscribe(cb),
    act: vi.fn(async () => null),
    startGame: vi.fn<() => void>(),
    nextGame: vi.fn(),
    close: vi.fn(),
  };
}

const player = (id: string, online: boolean, path: LobbyPlayer['path']): LobbyPlayer => ({
  id,
  name: `Игрок ${id}`,
  online,
  path,
});

function lobbyOf(players: LobbyPlayer[]): LobbyInfo {
  return {
    roomId: 'abcd-efgh-jk',
    config: { deckSize: 36, maxPlayers: 4, mode: 'podkidnoy' },
    hostId: 'h',
    phase: 'lobby',
    game: 0,
    players,
  };
}

function hostSnap(players: LobbyPlayer[]): RoomSnapshot {
  return {
    me: 'h',
    isHost: true,
    lobby: lobbyOf(players),
    view: null,
    denied: null,
    hostOnline: true,
    audit: null,
  };
}

beforeEach(() => {
  location.hash = '';
});
afterEach(() => {
  cleanup();
  location.hash = '';
});

describe('home', () => {
  it('home shows two buttons', () => {
    render(<App />);
    expect(screen.getByRole('button', { name: 'Создать комнату' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Подключиться' })).toBeTruthy();
  });

  it('join accepts link', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Подключиться' }));
    fireEvent.change(screen.getByLabelText('ID комнаты или ссылка'), {
      target: { value: 'https://a.b/#room=ABCD-EFGH-JK' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }));
    expect(location.hash).toBe('#room=abcd-efgh-jk');
  });

  it('join rejects garbage', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Подключиться' }));
    fireEvent.change(screen.getByLabelText('ID комнаты или ссылка'), { target: { value: 'zz' } });
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }));
    expect(screen.getByText('Неверный ID')).toBeTruthy();
    expect(location.hash).toBe('');
  });
});

describe('create', () => {
  it('create defaults', () => {
    render(<CreateRoom onNext={() => {}} onBack={() => {}} />);
    const pressed = screen
      .getAllByRole('radio')
      .filter((b) => b.getAttribute('aria-checked') === 'true')
      .map((b) => b.textContent);
    expect(pressed).toEqual(['36', '4', 'Подкидной']);
  });

  it('create passes chosen config', () => {
    const onNext = vi.fn();
    render(<CreateRoom onNext={onNext} onBack={() => {}} />);
    fireEvent.click(screen.getByRole('radio', { name: '52' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Переводной' }));
    fireEvent.click(screen.getByRole('button', { name: 'Дальше' }));
    expect(onNext).toHaveBeenCalledWith({ deckSize: 52, maxPlayers: 4, mode: 'perevodnoy' });
  });
});

describe('lobby', () => {
  it('lobby start button', () => {
    const s = fakeSession(hostSnap([player('h', true, 'self'), player('b', false, null)]));
    render(<Lobby session={s} snapshot={s.getSnapshot()} />);
    const btn = screen.getByRole('button', { name: 'Начать' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    cleanup();

    const s2 = fakeSession(hostSnap([player('h', true, 'self'), player('b', true, 'direct')]));
    render(<Lobby session={s2} snapshot={s2.getSnapshot()} />);
    const btn2 = screen.getByRole('button', { name: 'Начать' }) as HTMLButtonElement;
    expect(btn2.disabled).toBe(false);
    fireEvent.click(btn2);
    expect(s2.startGame).toHaveBeenCalledOnce();
  });

  it('lobby path labels', () => {
    const s = fakeSession(
      hostSnap([player('h', true, 'self'), player('b', true, 'direct'), player('c', true, 'relay')]),
    );
    render(<Lobby session={s} snapshot={s.getSnapshot()} />);
    expect(screen.getByText('вы')).toBeTruthy();
    expect(screen.getByText('напрямую')).toBeTruthy();
    expect(screen.getByText('через реле')).toBeTruthy();
    expect(screen.getByText('36 карт · до 4 игроков · подкидной')).toBeTruthy();
  });

  it('client waits for host', () => {
    const s = fakeSession({ ...hostSnap([]), me: 'b', isHost: false, lobby: null, hostOnline: false });
    render(<Lobby session={s} snapshot={s.getSnapshot()} />);
    expect(screen.getByText('Ищем ведущего…')).toBeTruthy();
  });

  it('client sees waiting text and dealing', () => {
    const players = [player('h', true, 'direct'), player('b', true, 'self')];
    const snap: RoomSnapshot = { ...hostSnap(players), me: 'b', isHost: false };
    render(<Lobby session={fakeSession(snap)} snapshot={snap} />);
    expect(screen.getByText('Ждём, пока ведущий начнёт…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Начать' })).toBeNull();
    cleanup();

    const dealing: RoomSnapshot = { ...snap, lobby: { ...snap.lobby!, phase: 'dealing' } };
    render(<Lobby session={fakeSession(dealing)} snapshot={dealing} />);
    expect(screen.getByText('Тасуем колоду…')).toBeTruthy();
  });
});

describe('denied', () => {
  it('denied full', () => {
    const onHome = vi.fn();
    render(<Denied reason="full" onHome={onHome} />);
    expect(screen.getByText('Комната заполнена')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'На главную' }));
    expect(onHome).toHaveBeenCalledOnce();
  });
});

describe('app routing', () => {
  it('room hash → name entry → lobby via boot', async () => {
    localStorage.setItem('durak:name', 'Вася');
    const s = fakeSession(hostSnap([player('h', true, 'self')]));
    const boot = vi.fn(async () => s);
    location.hash = '#room=abcd-efgh-jk';
    render(<App boot={boot} />);
    const input = screen.getByLabelText('Ваше имя') as HTMLInputElement;
    expect(input.value).toBe('Вася');
    fireEvent.change(input, { target: { value: '  Петя  ' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Войти' }));
    });
    expect(boot).toHaveBeenCalledWith('abcd-efgh-jk', 'Петя', null);
    expect(localStorage.getItem('durak:name')).toBe('Петя');
    expect(screen.getByText('abcd-efgh-jk')).toBeTruthy();
    await act(async () => s.store.update({ denied: 'started' }));
    expect(screen.getByText('Партия уже идёт')).toBeTruthy();
  });

  it('reload with a saved seat rejoins without name entry', async () => {
    const s = fakeSession(hostSnap([player('h', true, 'self')]));
    const boot = vi.fn(async () => s);
    location.hash = '#room=abcd-efgh-jk';
    await act(async () => {
      render(<App boot={boot} hasSeat={(id) => id === 'abcd-efgh-jk'} />);
    });
    expect(boot).toHaveBeenCalledExactlyOnceWith('abcd-efgh-jk', '', null);
    expect(screen.getByText('abcd-efgh-jk')).toBeTruthy();
  });

  it('resume closes the session and rejoins; banner until boot resolves', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      let resume!: () => void;
      const onResume = (cb: () => void) => {
        resume = cb;
        return () => {};
      };
      const s1 = fakeSession(hostSnap([player('h', true, 'self')]));
      const s2 = fakeSession(hostSnap([player('h', true, 'self')]));
      let release!: (s: RoomSession) => void;
      let calls = 0;
      const boot = vi.fn(() => {
        calls++;
        if (calls === 1) return Promise.resolve(s1);
        if (calls === 2) return Promise.reject(new Error('offline'));
        return new Promise<RoomSession>((r) => (release = r));
      });
      location.hash = '#room=abcd-efgh-jk';
      await act(async () => {
        render(<App boot={boot} hasSeat={() => true} onResume={onResume} />);
      });
      expect(boot).toHaveBeenCalledTimes(1);

      await act(async () => resume());
      expect(s1.close).toHaveBeenCalledOnce();
      expect(boot).toHaveBeenCalledTimes(2);
      expect(boot).toHaveBeenLastCalledWith('abcd-efgh-jk', '', null);
      expect(screen.getByText('Переподключение…')).toBeTruthy();
      expect(screen.getByText('abcd-efgh-jk')).toBeTruthy(); // старый снимок на экране

      // Второй resume во время переподключения — не дублирует.
      await act(async () => resume());
      expect(boot).toHaveBeenCalledTimes(2);

      // Упал → повтор через 2 с.
      await act(async () => vi.advanceTimersByTime(1900));
      expect(boot).toHaveBeenCalledTimes(2);
      await act(async () => vi.advanceTimersByTime(200));
      expect(boot).toHaveBeenCalledTimes(3);
      expect(screen.getByText('Переподключение…')).toBeTruthy();

      await act(async () => release(s2));
      expect(screen.queryByText('Переподключение…')).toBeNull();
      await act(async () => s2.store.update({ denied: 'started' }));
      expect(screen.getByText('Партия уже идёт')).toBeTruthy(); // показывается новая сессия
    } finally {
      vi.useRealTimers();
    }
  });

  it('menu from lobby → home → resume last room without name entry', async () => {
    const s1 = fakeSession(hostSnap([player('h', true, 'self')]));
    const s2 = fakeSession(hostSnap([player('h', true, 'self')]));
    const boot = vi.fn().mockResolvedValueOnce(s1).mockResolvedValueOnce(s2);
    location.hash = '#room=abcd-efgh-jk';
    await act(async () => {
      render(<App boot={boot} hasSeat={(id) => id === 'abcd-efgh-jk'} />);
    });
    expect(boot).toHaveBeenCalledTimes(1);

    // «Остаться» — ничего не меняется
    fireEvent.click(screen.getByRole('button', { name: 'Меню' }));
    fireEvent.click(screen.getByRole('button', { name: 'Остаться' }));
    expect(s1.close).not.toHaveBeenCalled();
    expect(location.hash).toBe('#room=abcd-efgh-jk');

    fireEvent.click(screen.getByRole('button', { name: 'Меню' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Выйти' }));
    });
    expect(s1.close).toHaveBeenCalledOnce();
    expect(location.hash).toBe('');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Вернуться в игру' }));
      await new Promise((r) => setTimeout(r, 0)); // hashchange в jsdom — отдельной задачей
    });
    expect(boot).toHaveBeenCalledTimes(2);
    expect(boot).toHaveBeenLastCalledWith('abcd-efgh-jk', '', null);
    expect(screen.getByText('abcd-efgh-jk')).toBeTruthy();
  });

  it('no resume button when last room has no seat', async () => {
    localStorage.setItem('durak:last', 'abcd-efgh-jk');
    render(<App hasSeat={() => false} />);
    expect(screen.queryByRole('button', { name: 'Вернуться в игру' })).toBeNull();
    cleanup();
    render(<App hasSeat={() => true} />);
    expect(screen.getByRole('button', { name: 'Вернуться в игру' })).toBeTruthy();
    localStorage.removeItem('durak:last');
  });

  it('create flow makes room id after name', async () => {
    const s = fakeSession(hostSnap([player('h', true, 'self')]));
    const boot = vi.fn(async () => s);
    render(<App boot={boot} />);
    fireEvent.click(screen.getByRole('button', { name: 'Создать комнату' }));
    fireEvent.click(screen.getByRole('button', { name: 'Дальше' }));
    expect(location.hash).toBe('');
    fireEvent.change(screen.getByLabelText('Ваше имя'), { target: { value: 'Ведущий' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Войти' }));
    });
    expect(location.hash).toMatch(/^#room=[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{2}$/);
    expect(boot).toHaveBeenCalledWith(location.hash.slice(6), 'Ведущий', {
      deckSize: 36,
      maxPlayers: 4,
      mode: 'podkidnoy',
    });
  });
});
