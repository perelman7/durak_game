import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cardId } from '../../src/game/cards';
import type { PlayerView } from '../../src/game/view';
import { ReliableChannel } from '../../src/net/reliable';
import { createGame } from '../../src/game/setup';
import { viewFor } from '../../src/game/view';
import { combineSeed, commitOf, newSecret } from '../../src/room/fairness';
import { createClient } from '../../src/room/client';
import { LOBBY_SEAT_GRACE_MS, type HostSnapshot } from '../../src/room/host';
import { createIdentity } from '../../src/room/storage';
import { stateFrom } from '../game/helpers';
import { makeRoom, MemoryStorage, playSteps, playToEnd, ROOM, useRoomTimers, type Room } from './harness';

let room: Room | null = null;

beforeEach(() => useRoomTimers());
afterEach(() => {
  room?.closeAll();
  room = null;
  vi.useRealTimers();
});

const views = (r: Room) => r.sessions().map((s) => s.getSnapshot().view);

function checkConservation(v: PlayerView): void {
  const inHands = v.players.reduce((n, p) => n + p.cardCount, 0);
  const onTable = v.table.reduce((n, p) => n + (p.defense ? 2 : 1), 0);
  expect(inHands + v.deckCount + v.discardCount + onTable).toBe(v.config.deckSize);
  expect(v.players.find((p) => p.id === v.me)!.cardCount).toBe(v.hand.length);
}

async function startedRoom(n: number): Promise<Room> {
  const r = makeRoom(n);
  await r.settle();
  r.host.session.startGame();
  await r.settle();
  for (const v of views(r)) expect(v?.version).toBe(0);
  return r;
}

describe('room host/client', () => {
  it('lobby join', async () => {
    room = makeRoom(3);
    await room.settle();
    for (const s of room.sessions()) {
      const lobby = s.getSnapshot().lobby!;
      expect(lobby.players.map((p) => p.name)).toEqual(['Host', 'P1', 'P2']);
      expect(lobby.players.map((p) => p.id)).toEqual(room.members().map((m) => m.identity.playerId));
      expect(lobby.players.every((p) => p.online)).toBe(true);
      expect(lobby.players[0]!.path).toBe('self');
      expect(lobby.phase).toBe('lobby');
      expect(s.getSnapshot().hostOnline).toBe(true);
      expect(s.getSnapshot().denied).toBeNull();
    }
  });

  it('denied when full', async () => {
    room = makeRoom(3, { deckSize: 36, maxPlayers: 2, mode: 'podkidnoy' });
    await room.settle();
    expect(room.clients[0]!.session.getSnapshot().denied).toBeNull();
    expect(room.clients[1]!.session.getSnapshot().denied).toBe('full');
    expect(room.host.session.getSnapshot().lobby!.players).toHaveLength(2);
  });

  it('briefly offline lobby player keeps the seat', async () => {
    room = makeRoom(2, { deckSize: 36, maxPlayers: 2, mode: 'podkidnoy' });
    await room.settle();
    room.clients[0]!.session.close();
    await vi.advanceTimersByTimeAsync(10_000);
    await room.settle();
    const late = room.addClient('Late');
    await room.settle();
    expect(late.session.getSnapshot().denied).toBe('full');
    expect(room.host.session.getSnapshot().lobby!.players.map((p) => p.name)).toEqual(['Host', 'P1']);
  });

  it('restored host keeps offline lobby seats for the grace period', async () => {
    room = makeRoom(2, { deckSize: 36, maxPlayers: 2, mode: 'podkidnoy' });
    await room.settle();
    room.clients[0]!.session.close();
    await vi.advanceTimersByTimeAsync(LOBBY_SEAT_GRACE_MS + 5000);
    room.restartHost();
    await room.settle();
    const late = room.addClient('Late');
    await room.settle();
    expect(late.session.getSnapshot().denied).toBe('full');
  });

  it('long offline lobby player frees the seat', async () => {
    room = makeRoom(2, { deckSize: 36, maxPlayers: 2, mode: 'podkidnoy' });
    await room.settle();
    room.clients[0]!.session.close();
    await vi.advanceTimersByTimeAsync(LOBBY_SEAT_GRACE_MS + 5000);
    await room.settle();
    const late = room.addClient('Late');
    await room.settle();
    expect(late.session.getSnapshot().denied).toBeNull();
    expect(room.host.session.getSnapshot().lobby!.players.map((p) => p.name)).toEqual(['Host', 'Late']);
  });

  it('start drops offline lobby players', async () => {
    room = makeRoom(3);
    await room.settle();
    room.clients[1]!.session.close();
    await vi.advanceTimersByTimeAsync(16_000);
    await room.settle();
    room.host.session.startGame();
    await room.settle();
    const v = room.host.session.getSnapshot().view;
    expect(v?.players.map((p) => p.id)).toEqual([room.host.identity.playerId, room.clients[0]!.identity.playerId]);
    expect(room.clients[0]!.session.getSnapshot().view?.version).toBe(0);
  });

  it('denied when started', async () => {
    room = await startedRoom(2);
    const late = room.addClient('Late');
    await room.settle();
    expect(late.session.getSnapshot().denied).toBe('started');
    expect(room.host.session.getSnapshot().lobby!.players).toHaveLength(2);
  });

  it('full game with bots', async () => {
    room = await startedRoom(3);
    const r = room;
    await playToEnd(r, {
      seed: 11,
      onStep: () => {
        for (const v of views(r)) checkConservation(v!);
      },
    });
    await r.settle();
    const fools = views(r).map((v) => v!.fool);
    expect(new Set(fools).size).toBe(1);
    for (const s of r.sessions()) {
      expect(s.getSnapshot().lobby!.phase).toBe('finished');
      expect(s.getSnapshot().audit).toBe('ok');
    }
  });

  it('reject illegal action', async () => {
    room = await startedRoom(3);
    const hostView = room.host.session.getSnapshot().view!;
    const c = room.clients.find((m) => m.identity.playerId !== hostView.attacker)!;
    const v = c.session.getSnapshot().view!;
    const res = c.session.act({ type: 'attack', cards: [v.hand[0]!] });
    await room.settle();
    expect(await res).toBe('not-your-turn');
    expect(c.session.getSnapshot().view!.version).toBe(0);
  });

  it('concurrent throw-ins', async () => {
    room = makeRoom(4);
    await room.settle();
    const [h, x, b, c] = room.members().map((m) => m.identity.playerId) as [string, string, string, string];
    const snap: HostSnapshot = {
      lobby: { ...room.host.session.getSnapshot().lobby!, phase: 'playing', game: 1 },
      tokens: Object.fromEntries(room.members().map((m) => [m.identity.playerId, m.identity.token])),
      state: stateFrom({
        players: [h, x, b, c],
        hands: { [h]: ['6S'], [x]: ['AC'], [b]: ['7D'], [c]: ['7C', '6C'] },
        attacker: h,
        defender: x,
        roundLimit: 3,
        table: [
          ['7H', '8H'],
          ['7S', null],
        ],
        trump: 'D',
      }),
      prevFool: null,
      dealing: null,
      lastAudit: null,
    };
    room.restartHost(snap);
    await room.settle();
    const sb = room.clients[1]!.session;
    const sc = room.clients[2]!.session;
    expect(sc.getSnapshot().view!.table).toHaveLength(2);

    const rb = sb.act({ type: 'attack', cards: [{ suit: 'D', rank: 7 }] });
    const rc = sc.act({ type: 'attack', cards: [{ suit: 'C', rank: 7 }] });
    await room.settle();
    expect([await rb, await rc]).toEqual([null, 'limit']);
    const hv = room.host.session.getSnapshot().view!;
    expect(hv.table).toHaveLength(3);
    expect(sc.getSnapshot().view!.hand.map(cardId).sort()).toEqual(['6C', '7C'].sort());
  });

  it('client reconnect', async () => {
    room = await startedRoom(3);
    await playSteps(room, 5);
    const before = room.clients[0]!.session.getSnapshot();
    const seat = before.lobby!.players.findIndex((p) => p.id === before.me);

    const m = room.reconnectClient(0);
    expect(m.identity.playerId).toBe(before.me);
    await room.settle();

    const after = m.session.getSnapshot();
    expect(after.denied).toBeNull();
    expect(after.view!.hand.map(cardId)).toEqual(before.view!.hand.map(cardId));
    expect(after.view!.version).toBe(room.host.session.getSnapshot().view!.version);
    expect(after.lobby!.players.findIndex((p) => p.id === after.me)).toBe(seat);
    expect(after.lobby!.players.map((p) => p.id)).toEqual(before.lobby!.players.map((p) => p.id));
    expect(room.host.session.getSnapshot().lobby!.players.every((p) => p.online)).toBe(true);

    await playToEnd(room, { seed: 5 });
  });

  for (const samePeer of [true, false]) {
    it(`host restores snapshot${samePeer ? '' : ' (new peer id)'}`, async () => {
      room = await startedRoom(3);
      await playSteps(room, 6);
      const version = room.host.session.getSnapshot().view!.version;
      const hands = views(room).map((v) => v!.hand.map(cardId));
      expect(version).toBeGreaterThan(0);

      room.restartHost(undefined, samePeer);
      await room.settle();
      expect(views(room).map((v) => v!.version)).toEqual([version, version, version]);
      expect(views(room).map((v) => v!.hand.map(cardId))).toEqual(hands);
      for (const s of room.sessions()) {
        expect(s.getSnapshot().hostOnline).toBe(true);
        expect(s.getSnapshot().lobby!.players.every((p) => p.online)).toBe(true);
      }

      await playToEnd(room, { seed: 9 });
      await room.settle();
      for (const s of room.sessions()) expect(s.getSnapshot().audit).toBe('ok');
    });
  }

  it('bad reveal ignored', async () => {
    room = makeRoom(1);
    const r = room;
    const storage = new MemoryStorage();
    const id = createIdentity(ROOM, false, storage);
    const ch = new ReliableChannel(r.net.createTransport('rogue'));
    const goodSecret = newSecret();
    let revealReq: { game: number } | null = null;
    ch.onMessage((from, msg) => {
      const m = msg as { t: string; game: number };
      if (m.t === 'commit-req') void commitOf(goodSecret).then((hash) => ch.send(from, { t: 'commit', game: m.game, hash }));
      if (m.t === 'reveal-req') {
        revealReq = m;
        ch.send(from, { t: 'reveal', game: m.game, secret: newSecret() });
      }
    });
    try {
      await r.settle();
      ch.send(r.host.peer, { t: 'hello', playerId: id.playerId, token: id.token, name: 'Rogue' });
      await r.settle();
      expect(r.host.session.getSnapshot().lobby!.players).toHaveLength(2);

      r.host.session.startGame();
      await r.settle();
      expect(revealReq).not.toBeNull();
      expect(r.host.session.getSnapshot().lobby!.phase).toBe('dealing');
      expect(r.host.session.getSnapshot().view).toBeNull();

      // правильный reveal после неверного — раздача завершается
      ch.send(r.host.peer, { t: 'reveal', game: revealReq!.game, secret: goodSecret });
      await r.settle();
      expect(r.host.session.getSnapshot().lobby!.phase).toBe('playing');
      expect(r.host.session.getSnapshot().view).not.toBeNull();
    } finally {
      ch.close();
    }
  });

  it('audit detects host swapping its own secret', async () => {
    const r = makeRoom(1);
    room = r;
    r.host.session.close(); // вместо честного ведущего — поддельный
    const config = r.config;
    const hostId = 'evilhost';
    const committed = newSecret();
    const ch = new ReliableChannel(r.net.createTransport('evil'));
    const storage = new MemoryStorage();
    const me = createIdentity(ROOM, false, storage);
    const client = createClient({ channel: new ReliableChannel(r.net.createTransport('victim')), roomId: ROOM, me, name: 'V', storage });
    const lobby = (phase: string) => ({
      t: 'lobby',
      lobby: { roomId: ROOM, config, hostId, phase, game: 1, players: [
        { id: hostId, name: 'E', online: true, path: 'self' },
        { id: me.playerId, name: 'V', online: true, path: 'direct' },
      ] },
    });
    let clientCommit = '';
    const seen = new Set<string>();
    ch.onMessage((from, msg) => {
      const m = msg as { t: string; hash: string; secret: string };
      if (seen.has(m.t)) return; // каждый шаг протокола — один раз
      seen.add(m.t);
      if (m.t === 'hello') {
        ch.send(from, lobby('dealing'));
        ch.send(from, { t: 'commit-req', game: 1 });
      }
      if (m.t === 'commit') {
        clientCommit = m.hash;
        void commitOf(committed).then((h) =>
          ch.send(from, { t: 'reveal-req', game: 1, commits: { [hostId]: h, [me.playerId]: clientCommit } }),
        );
      }
      if (m.t === 'reveal') {
        // ведущий «подбирает» другой секрет уже после чужого reveal
        const reveals = { [hostId]: newSecret(), [me.playerId]: m.secret };
        void combineSeed(reveals).then((seed) => {
          const players = [hostId, me.playerId];
          const state = createGame(config, players, seed, null);
          ch.send(from, lobby('finished'));
          ch.send(from, { t: 'view', view: viewFor(state, me.playerId) });
          ch.send(from, { t: 'audit', audit: { game: 1, players, config, prevFool: null, reveals } });
        });
      }
    });
    try {
      for (let i = 0; i < 20 && client.getSnapshot().audit === null; i++) await r.settle();
      expect(client.getSnapshot().view).not.toBeNull();
      expect(client.getSnapshot().audit).toBe('mismatch');
    } finally {
      client.close();
      ch.close();
    }
  });

  it('stats: two games counted once, same for everyone, survive host restart', async () => {
    room = await startedRoom(3);
    await playToEnd(room, { seed: 31 });
    await room.settle();
    room.host.session.nextGame();
    await room.settle();
    await playToEnd(room, { seed: 32 });
    await room.settle();

    const host = room.host.session.getSnapshot().lobby!.stats!;
    const ids = room.members().map((m) => m.identity.playerId);
    expect(Object.keys(host).sort()).toEqual([...ids].sort());
    for (const id of ids) {
      const s = host[id]!;
      expect(s.played).toBe(2);
      expect(s.wins + s.fools + s.draws).toBe(2);
    }
    const fools = ids.reduce((n, id) => n + host[id]!.fools, 0);
    const draws = ids.reduce((n, id) => n + host[id]!.draws, 0);
    expect(fools + draws / 3).toBe(2);
    expect(host[ids[0]!]!.name).toBe('Host');
    for (const s of room.sessions()) expect(s.getSnapshot().lobby!.stats).toEqual(host);

    room.restartHost(undefined, false);
    await room.settle();
    for (const s of room.sessions()) expect(s.getSnapshot().lobby!.stats).toEqual(host);
  });

  it('next game attacks fool', async () => {
    room = await startedRoom(3);
    let fool: string | null = null;
    for (let i = 0; i < 5 && fool === null; i++) {
      if (i > 0) {
        room.host.session.nextGame();
        await room.settle();
      }
      await playToEnd(room, { seed: 20 + i });
      await room.settle();
      fool = room.host.session.getSnapshot().view!.fool;
    }
    expect(fool).not.toBeNull();
    const game = room.host.session.getSnapshot().lobby!.game;

    room.host.session.nextGame();
    await room.settle();
    for (const s of room.sessions()) {
      const snap = s.getSnapshot();
      expect(snap.lobby!.game).toBe(game + 1);
      expect(snap.lobby!.phase).toBe('playing');
      expect(snap.view!.version).toBe(0);
      expect(snap.view!.defender).toBe(fool);
      expect(snap.view!.firstMove).toBeNull();
      expect(snap.audit).toBeNull();
    }
  });
});
