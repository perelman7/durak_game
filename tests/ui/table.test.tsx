// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { viewFor, type PlayerView } from '../../src/game/view';
import type { LobbyInfo } from '../../src/room/protocol';
import { SnapshotStore, type RoomSession, type RoomSnapshot } from '../../src/room/session';
import { GameOver } from '../../src/ui/table/GameOver';
import { Table } from '../../src/ui/table/Table';
import { TableArea } from '../../src/ui/table/TableArea';
import { card, stateFrom, type StateSpec } from '../game/helpers';

function fakeSession(snap: RoomSnapshot): RoomSession {
  const store = new SnapshotStore(snap);
  return {
    getSnapshot: () => store.get(),
    subscribe: (cb) => store.subscribe(cb),
    act: vi.fn(async () => null),
    startGame: vi.fn(),
    nextGame: vi.fn(),
    close: vi.fn(),
  };
}

const lobby: LobbyInfo = {
  roomId: 'abcd-efgh-jk',
  config: { deckSize: 36, maxPlayers: 4, mode: 'podkidnoy' },
  hostId: 'a',
  phase: 'playing',
  game: 1,
  players: [
    { id: 'a', name: 'Аня', online: true, path: 'self' },
    { id: 'b', name: 'Борис', online: true, path: 'direct' },
    { id: 'c', name: 'Вера', online: true, path: 'relay' },
  ],
};

const spec: StateSpec = {
  hands: { a: ['7H', '9C', 'KD'], b: ['8H', '10S', 'JC', '7S'], c: ['9H', '6D'] },
  trump: 'S',
  deck: ['6C', 'QS'],
  table: [['7D', null]],
  version: 5,
};

function snapOf(view: PlayerView, me = view.me): RoomSnapshot {
  return { me, isHost: me === 'a', lobby, view, denied: null, hostOnline: true, audit: null };
}

function renderTable(view: PlayerView) {
  const snap = snapOf(view);
  return render(<Table session={fakeSession(snap)} snapshot={snap} />);
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Table', () => {
  it('table renders crown', () => {
    const view = viewFor(stateFrom(spec), 'a');
    expect(view.crown).toBe('b');
    renderTable(view);
    expect(within(screen.getByTestId('seat-b')).getByTestId('crown')).toBeTruthy();
    expect(within(screen.getByTestId('seat-a')).queryByTestId('crown')).toBeNull();
    expect(within(screen.getByTestId('seat-c')).queryByTestId('crown')).toBeNull();
    expect(screen.getByText('Борис')).toBeTruthy();
  });

  it('crown is shown for me too', () => {
    const view = viewFor(stateFrom({ ...spec, table: [] }), 'a');
    expect(view.crown).toBe('a');
    renderTable(view);
    expect(within(screen.getByTestId('seat-a')).getByTestId('crown')).toBeTruthy();
  });

  it('trump reveal shows', () => {
    vi.useFakeTimers();
    const view = viewFor(
      stateFrom({
        ...spec,
        table: [],
        version: 0,
        firstRound: true,
        events: [{ type: 'deal' }, { type: 'reveal-trump', player: 'b', card: card('7S') }],
      }),
      'a',
    );
    view.firstMove = { player: 'b', card: card('7S') };
    renderTable(view);
    expect(screen.getByText(/Борис ходит первым — младший козырь/)).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(2100);
    });
    expect(screen.queryByText(/ходит первым/)).toBeNull();
  });

  it('menu button asks before leaving', () => {
    const onMenu = vi.fn();
    const snap = snapOf(viewFor(stateFrom(spec), 'a'));
    render(<Table session={fakeSession(snap)} snapshot={snap} onMenu={onMenu} />);
    act(() => screen.getByRole('button', { name: 'Меню' }).click());
    act(() => screen.getByRole('button', { name: 'Остаться' }).click());
    expect(onMenu).not.toHaveBeenCalled();
    act(() => screen.getByRole('button', { name: 'Меню' }).click());
    act(() => screen.getByRole('button', { name: 'Выйти' }).click());
    expect(onMenu).toHaveBeenCalledOnce();
  });

  it('TableArea highlights only target pairs; tap on any open pair goes to onPair', () => {
    const onPair = vi.fn();
    const table = [
      { attack: card('7D'), defense: null },
      { attack: card('9H'), defense: null },
      { attack: card('8C'), defense: card('9C') },
    ];
    render(
      <TableArea
        table={table}
        placedBy={new Map()}
        targets={new Set([1])}
        pairClickable
        canDrop={false}
        hoverPair={null}
        onPair={onPair}
        onTable={() => {}}
      />,
    );
    const targeted = [0, 1, 2].filter((i) => screen.getByTestId(`table-pair-${i}`).classList.contains('target'));
    expect(targeted).toEqual([1]);
    fireEvent.click(screen.getByTestId('table-pair-0'));
    expect(onPair).toHaveBeenCalledWith(0);
    fireEvent.click(screen.getByTestId('table-pair-2'));
    expect(onPair).toHaveBeenCalledTimes(1);
  });

  it('defender sees «Беру»', () => {
    renderTable(viewFor(stateFrom(spec), 'b'));
    expect(screen.getByRole('button', { name: 'Беру' })).toBeTruthy();
  });
});

describe('GameOver', () => {
  const finished = (fool: string | null, me: string) =>
    viewFor(stateFrom({ ...spec, table: [], phase: 'finished', fool }), me);

  it('names the fool and shows audit', () => {
    const view = finished('b', 'a');
    const snap = { ...snapOf(view), audit: 'ok' as const };
    const s = fakeSession(snap);
    render(<GameOver session={s} snapshot={snap} />);
    expect(screen.getByText('Борис — дурак!')).toBeTruthy();
    expect(screen.getByText('Колода проверена ✓')).toBeTruthy();
    screen.getByRole('button', { name: 'Ещё партию' }).click();
    expect(s.nextGame).toHaveBeenCalledOnce();
  });

  it('me as fool, mismatch audit, client waits', () => {
    const view = finished('b', 'b');
    const snap = { ...snapOf(view), audit: 'mismatch' as const };
    render(<GameOver session={fakeSession(snap)} snapshot={snap} />);
    expect(screen.getByText('Вы — дурак!')).toBeTruthy();
    expect(screen.getByText('⚠ колода подтасована')).toBeTruthy();
    expect(screen.getByText('Ждём ведущего…')).toBeTruthy();
  });

  it('shows room stats', () => {
    const view = finished('b', 'a');
    const stats = {
      a: { name: 'Аня', played: 2, wins: 2, fools: 0, draws: 0 },
      b: { name: 'Борис', played: 2, wins: 0, fools: 1, draws: 1 },
    };
    const snap = { ...snapOf(view), lobby: { ...lobby, stats } };
    render(<GameOver session={fakeSession(snap)} snapshot={snap} />);
    expect(within(screen.getByTestId('stats-a')).getByText('Аня (вы)')).toBeTruthy();
    expect(screen.getByTestId('stats-b').textContent).toBe('Борис011');
    const rows = within(screen.getByTestId('stats')).getAllByRole('row');
    expect(rows.map((r) => r.dataset.testid)).toEqual([undefined, 'stats-a', 'stats-b']);
  });

  it('«В меню» from game over', () => {
    const onMenu = vi.fn();
    const snap = snapOf(finished('b', 'b'));
    render(<GameOver session={fakeSession(snap)} snapshot={snap} onMenu={onMenu} />);
    screen.getByRole('button', { name: 'В меню' }).click();
    expect(onMenu).toHaveBeenCalledOnce();
  });

  it('draw', () => {
    const view = finished(null as unknown as string, 'a');
    const snap = snapOf(view);
    render(<GameOver session={fakeSession(snap)} snapshot={snap} />);
    expect(screen.getByText('Ничья')).toBeTruthy();
  });
});
