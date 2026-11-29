import type { Card } from '../game/cards';
import type { Action, ActionError } from '../game/types';
import type { PlayerView } from '../game/view';
import type { ReliableChannel } from '../net/reliable';
import type { PeerId } from '../net/transport';
import { auditDeal, commitOf, newSecret, type DealAudit } from './fairness';
import { cleanName, isMsg, type ClientMsg, type DeniedReason, type LobbyInfo } from './protocol';
import { SnapshotStore, type RoomSession } from './session';
import type { Identity } from './storage';

export interface ClientOptions {
  channel: ReliableChannel;
  roomId: string;
  me: Identity;
  name: string;
  storage?: Storage;
}

interface DealSecret {
  secret: string;
  commit: Promise<string>;
}

export function createClient(opts: ClientOptions): RoomSession {
  const { channel, roomId } = opts;
  const me = opts.me.playerId;
  const hello: ClientMsg = { t: 'hello', playerId: me, token: opts.me.token, name: cleanName(opts.name) };

  const store = new SnapshotStore({
    me,
    isHost: false,
    lobby: null,
    view: null,
    denied: null,
    hostOnline: false,
    audit: null,
  });

  let hostId: string | null = null;
  let hostPeer: PeerId | null = null;
  let closed = false;
  /** Партия, для которой пришёл последний commit-req. */
  let dealGame = 0;
  const secrets = new Map<number, DealSecret>();
  /** Стартовая рука партии — первый view с version 0. */
  let initial: { game: number; hand: Card[]; trumpCard: Card } | null = null;
  const pending = new Map<string, (r: ActionError | null) => void>();

  function send(peer: PeerId, msg: ClientMsg): void {
    if (!closed) channel.send(peer, msg);
  }

  function sendHello(peer: PeerId): void {
    if (store.get().denied === null) send(peer, hello);
  }

  function onLobby(from: PeerId, lobby: LobbyInfo): void {
    if (typeof lobby !== 'object' || lobby === null || lobby.roomId !== roomId) return;
    if (hostId !== null && lobby.hostId !== hostId) return; // lobby не от ведущего
    hostId = lobby.hostId;
    hostPeer = from;
    store.update({ lobby, hostOnline: channel.isOnline(from) });
    // Ведущий не знает нас (например, восстановился из снимка) — представимся заново.
    const mine = lobby.players.find((p) => p.id === me);
    if (!mine || !mine.online) sendHello(from);
  }

  function onCommitReq(game: number): void {
    if (game > dealGame) {
      dealGame = game;
      initial = null;
      store.update({ view: null, audit: null });
    }
    let s = secrets.get(game);
    if (!s) {
      const secret = newSecret();
      s = { secret, commit: commitOf(secret) };
      secrets.set(game, s);
    }
    const peer = hostPeer;
    void s.commit.then((hash) => peer !== null && send(peer, { t: 'commit', game, hash }));
  }

  function onRevealReq(game: number, commits: Record<string, string>): void {
    const s = secrets.get(game);
    if (!s || typeof commits !== 'object' || commits === null) return;
    const peer = hostPeer;
    void s.commit.then((mine) => {
      if (peer !== null && commits[me] === mine) send(peer, { t: 'reveal', game, secret: s.secret });
    });
  }

  function onView(view: PlayerView, aid: unknown): void {
    if (typeof view !== 'object' || view === null) return;
    const game = store.get().lobby?.game ?? dealGame;
    if (view.version === 0 && (!initial || initial.game !== game)) {
      initial = { game, hand: [...view.hand], trumpCard: view.trumpCard };
    }
    store.update({ view });
    if (typeof aid === 'string') {
      pending.get(aid)?.(null);
      pending.delete(aid);
    }
  }

  function onAudit(audit: DealAudit): void {
    const s = secrets.get(audit?.game);
    const init = initial;
    if (!s || !init || init.game !== audit.game) return;
    void s.commit
      .then((commit) => auditDeal(audit, me, init.hand, init.trumpCard, commit))
      .then((ok) => {
        if (!closed && initial === init) store.update({ audit: ok ? 'ok' : 'mismatch' });
      });
  }

  function onMessage(from: PeerId, msg: unknown): void {
    if (closed || !isMsg(msg)) return;
    if (msg.t === 'lobby') {
      onLobby(from, msg.lobby as LobbyInfo);
      return;
    }
    if (msg.t === 'denied') {
      if (hostPeer !== null && from !== hostPeer) return;
      store.update({ denied: msg.reason as DeniedReason });
      return;
    }
    if (from !== hostPeer) return;
    switch (msg.t) {
      case 'commit-req':
        if (typeof msg.game === 'number') onCommitReq(msg.game);
        break;
      case 'reveal-req':
        if (typeof msg.game === 'number') onRevealReq(msg.game, msg.commits as Record<string, string>);
        break;
      case 'view':
        onView(msg.view as PlayerView, msg.aid);
        break;
      case 'reject':
        if (typeof msg.aid === 'string') {
          pending.get(msg.aid)?.(msg.error as ActionError);
          pending.delete(msg.aid);
        }
        break;
      case 'audit':
        onAudit(msg.audit as DealAudit);
        break;
    }
  }

  const unsubs = [
    channel.onMessage((from, msg) => {
      try {
        onMessage(from, msg);
      } catch (e) {
        console.error('client: bad message', e);
      }
    }),
    channel.onStatus((peer, online) => {
      if (closed) return;
      if (peer === hostPeer) store.update({ hostOnline: online });
      // hello каждому новому пиру: ответит только ведущий
      if (online) sendHello(peer);
    }),
  ];

  // Сразу при старте — всем, кто уже есть (на следующем тике, как и heartbeat канала).
  const startTimer = setTimeout(() => {
    if (!closed && store.get().denied === null) channel.broadcast(hello);
  }, 0);

  return {
    getSnapshot: () => store.get(),
    subscribe: (cb) => store.subscribe(cb),
    act(action: Action): Promise<ActionError | null> {
      if (closed) return Promise.resolve('game-over');
      if (hostPeer === null) return Promise.resolve('not-your-turn');
      const aid = crypto.randomUUID();
      const peer = hostPeer;
      return new Promise((resolve) => {
        pending.set(aid, resolve);
        send(peer, { t: 'action', aid, action });
      });
    },
    startGame() {},
    nextGame() {},
    close() {
      if (closed) return;
      closed = true;
      clearTimeout(startTimer);
      for (const u of unsubs) u();
      channel.close();
    },
  };
}
