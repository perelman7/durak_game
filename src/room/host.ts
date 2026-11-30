import type { Card } from '../game/cards';
import { applyAction } from '../game/round';
import { createGame } from '../game/setup';
import type { Action, ActionError, ActionResult, GameConfig, GameState, PlayerId } from '../game/types';
import { viewFor } from '../game/view';
import type { ReliableChannel } from '../net/reliable';
import type { PeerId } from '../net/transport';
import { auditDeal, combineSeed, commitOf, newSecret, verifyReveal, type DealAudit } from './fairness';
import { cleanName, isMsg, type HostMsg, type LobbyInfo, type LobbyPlayer, type PathKind } from './protocol';
import { SnapshotStore, type RoomSession } from './session';
import { addResult, sanitizeStats } from './stats';
import { saveHostSnapshot, type Identity } from './storage';

export interface HostSnapshot {
  lobby: LobbyInfo;
  tokens: Record<PlayerId, string>;
  state: GameState | null;
  prevFool: PlayerId | null;
  /** Коммиты и reveal текущей раздачи; живёт до следующей раздачи (нужен для аудита). */
  dealing: { commits: Record<PlayerId, string>; reveals: Record<PlayerId, string> } | null;
  lastAudit: DealAudit | null;
  /** Номер последней учтённой в статистике партии (чтобы не посчитать дважды). */
  statsGame?: number;
}

export interface HostOptions {
  channel: ReliableChannel;
  roomId: string;
  config: GameConfig;
  me: Identity;
  name: string;
  storage?: Storage;
  pathOf?: (peer: PeerId) => PathKind;
  restore?: HostSnapshot | null;
}

const PLAYER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const HASH_RE = /^[0-9a-f]{64}$/i;
const PATH_POLL_MS = 1000;
/** Сколько игрок лобби должен быть не в сети, чтобы новичок мог занять его место. */
export const LOBBY_SEAT_GRACE_MS = 30_000;

const validPlayerId = (p: unknown): p is PlayerId =>
  typeof p === 'string' && PLAYER_ID_RE.test(p) && !(p in Object.prototype);

export function createHost(opts: HostOptions): RoomSession {
  const { channel, roomId, storage, pathOf } = opts;
  const me = opts.me.playerId;
  const restore = opts.restore ?? null;

  let lobby: LobbyInfo = restore
    ? { ...restore.lobby, stats: sanitizeStats(restore.lobby.stats) }
    : {
        roomId,
        config: opts.config,
        hostId: me,
        phase: 'lobby',
        game: 0,
        players: [{ id: me, name: cleanName(opts.name) || 'Игрок', online: true, path: 'self' }],
        stats: {},
      };
  const config = lobby.config;
  const tokens: Record<PlayerId, string> = restore ? { ...restore.tokens } : { [me]: opts.me.token };
  let state: GameState | null = restore?.state ?? null;
  let prevFool: PlayerId | null = restore?.prevFool ?? null;
  let dealing: HostSnapshot['dealing'] = restore?.dealing ?? null;
  let lastAudit: DealAudit | null = restore?.lastAudit ?? null;
  let statsGame = typeof restore?.statsGame === 'number' ? restore.statsGame : 0;

  const peerOf = new Map<PlayerId, PeerId>();
  const playerOf = new Map<PeerId, PlayerId>();
  /** Когда игрока последний раз видели в сети; при старте/восстановлении — сейчас (даём время вернуться). */
  const lastOnline = new Map<PlayerId, number>();
  let myInitialHand: Card[] | null = null;
  let seeding = false;
  let closed = false;

  const store = new SnapshotStore({
    me,
    isHost: true,
    lobby,
    view: state ? viewFor(state, me) : null,
    denied: null,
    hostOnline: true,
    audit: null,
  });

  // ---------- helpers ----------

  function persist(): void {
    saveHostSnapshot(roomId, { lobby, tokens, state, prevFool, dealing, lastAudit, statsGame }, storage);
  }

  function send(peer: PeerId, msg: HostMsg): void {
    if (!closed) channel.send(peer, msg);
  }

  function sendTo(pid: PlayerId, msg: HostMsg): void {
    const peer = peerOf.get(pid);
    if (peer !== undefined) send(peer, msg);
  }

  function sendAll(msg: HostMsg): void {
    for (const p of lobby.players) if (p.id !== me) sendTo(p.id, msg);
  }

  function livePlayers(): LobbyPlayer[] {
    return lobby.players.map((p) => {
      if (p.id === me) return { ...p, online: true, path: 'self' };
      const peer = peerOf.get(p.id);
      const online = peer !== undefined && channel.isOnline(peer);
      if (online || !lastOnline.has(p.id)) lastOnline.set(p.id, Date.now());
      const path: PathKind = online ? (pathOf?.(peer!) ?? 'direct') : null;
      return { ...p, online, path };
    });
  }

  /** Пересчитать online/path; при изменении — разослать. Возвращает true, если разослано. */
  function refreshLobby(force = false): boolean {
    const next: LobbyInfo = { ...lobby, players: livePlayers() };
    if (!force && JSON.stringify(next) === JSON.stringify(lobby)) return false;
    lobby = next;
    store.update({ lobby });
    sendAll({ t: 'lobby', lobby });
    persist();
    return true;
  }

  function setPhase(phase: LobbyInfo['phase'], game = lobby.game): void {
    lobby = { ...lobby, phase, game };
    refreshLobby(true);
  }

  function bind(peer: PeerId, pid: PlayerId): void {
    const oldPeer = peerOf.get(pid);
    if (oldPeer !== undefined && oldPeer !== peer) playerOf.delete(oldPeer);
    const oldPid = playerOf.get(peer);
    if (oldPid !== undefined && oldPid !== pid) peerOf.delete(oldPid);
    peerOf.set(pid, peer);
    playerOf.set(peer, pid);
  }

  /**
   * Только в лобби: убрать игроков, которых нет в сети дольше `minOfflineMs`, — они не держат место
   * и не блокируют раздачу. Новичок вызывает с порогом (короткий обрыв или перезапуск ведущего
   * не стоит места), ведущий при «Начать» — без порога.
   */
  function evictOffline(minOfflineMs: number): boolean {
    if (lobby.phase !== 'lobby') return false;
    const now = Date.now();
    const gone = livePlayers()
      .filter((p) => !p.online && now - (lastOnline.get(p.id) ?? now) >= minOfflineMs)
      .map((p) => p.id);
    if (gone.length === 0) return false;
    for (const pid of gone) {
      delete tokens[pid];
      const peer = peerOf.get(pid);
      if (peer !== undefined) playerOf.delete(peer);
      peerOf.delete(pid);
      lastOnline.delete(pid);
    }
    lobby = { ...lobby, players: lobby.players.filter((p) => !gone.includes(p.id)) };
    return true;
  }

  const allCommitted = () => !!dealing && lobby.players.every((p) => Object.hasOwn(dealing!.commits, p.id));
  const allRevealed = () => !!dealing && lobby.players.every((p) => Object.hasOwn(dealing!.reveals, p.id));

  function sendViews(author?: PlayerId, aid?: string): void {
    if (!state) return;
    for (const p of state.players) {
      const view = viewFor(state, p);
      if (p === me) store.update({ view });
      else sendTo(p, aid !== undefined && p === author ? { t: 'view', view, aid } : { t: 'view', view });
    }
  }

  /** Догнать переподключившегося игрока до текущего состояния. */
  function catchUp(pid: PlayerId): void {
    if (lobby.phase === 'dealing' && dealing) {
      if (!Object.hasOwn(dealing.commits, pid)) sendTo(pid, { t: 'commit-req', game: lobby.game });
      else if (allCommitted() && !Object.hasOwn(dealing.reveals, pid)) {
        sendTo(pid, { t: 'reveal-req', game: lobby.game, commits: { ...dealing.commits } });
      }
    }
    if (state && (lobby.phase === 'playing' || lobby.phase === 'finished')) {
      sendTo(pid, { t: 'view', view: viewFor(state, pid) });
    }
    if (lobby.phase === 'finished' && lastAudit) sendTo(pid, { t: 'audit', audit: lastAudit });
  }

  // ---------- раздача ----------

  function startDeal(): void {
    dealing = { commits: {}, reveals: {} };
    state = null;
    myInitialHand = null;
    store.update({ view: null, audit: null });
    setPhase('dealing', lobby.game + 1);
    sendAll({ t: 'commit-req', game: lobby.game });
    hostCommit();
  }

  /** Ведущий коммитит тем же путём, что и клиенты, но локально. */
  function hostCommit(): void {
    const game = lobby.game;
    const secret = newSecret();
    void commitOf(secret).then((hash) => {
      if (closed || lobby.phase !== 'dealing' || lobby.game !== game || !dealing) return;
      // Свой секрет хранится сразу: он никому не уходит до аудита, а снимок переживёт перезагрузку.
      dealing.reveals[me] = secret;
      onCommit(me, game, hash);
    });
  }

  function onCommit(pid: PlayerId, game: unknown, hash: unknown): void {
    if (lobby.phase !== 'dealing' || game !== lobby.game || !dealing) return;
    if (typeof hash !== 'string' || !HASH_RE.test(hash)) return;
    if (Object.hasOwn(dealing.commits, pid)) return;
    dealing.commits[pid] = hash.toLowerCase();
    persist();
    if (allCommitted()) {
      sendAll({ t: 'reveal-req', game: lobby.game, commits: { ...dealing.commits } });
      maybeDeal();
    }
  }

  function onReveal(pid: PlayerId, game: unknown, secret: unknown): void {
    if (lobby.phase !== 'dealing' || game !== lobby.game || !dealing || !allCommitted()) return;
    if (typeof secret !== 'string' || Object.hasOwn(dealing.reveals, pid)) return;
    const commit = dealing.commits[pid]!;
    const d = dealing;
    void verifyReveal(secret, commit).then((ok) => {
      // Неверный reveal игнорируется: фаза остаётся dealing.
      if (!ok || closed || dealing !== d || lobby.phase !== 'dealing') return;
      if (Object.hasOwn(d.reveals, pid)) return;
      d.reveals[pid] = secret;
      persist();
      maybeDeal();
    });
  }

  function maybeDeal(): void {
    if (!dealing || seeding || !allCommitted() || !allRevealed()) return;
    seeding = true;
    const d = dealing;
    const reveals: Record<PlayerId, string> = {};
    for (const p of lobby.players) reveals[p.id] = d.reveals[p.id]!;
    d.reveals = reveals; // только игроки за столом, в порядке мест
    void combineSeed(reveals).then((seed) => {
      seeding = false;
      if (closed || dealing !== d || lobby.phase !== 'dealing') return;
      const players = lobby.players.map((p) => p.id);
      state = createGame(config, players, seed, prevFool);
      myInitialHand = [...state.hands[me]!];
      setPhase('playing');
      sendViews();
      persist();
    });
  }

  // ---------- действия ----------

  function handleAction(pid: PlayerId, aid: string | undefined, action: Action): ActionError | null {
    let r: ActionResult;
    if (!state || lobby.phase !== 'playing') {
      r = { ok: false, error: lobby.phase === 'finished' ? 'game-over' : 'not-your-turn' };
    } else {
      try {
        r = applyAction(state, pid, action);
      } catch {
        r = { ok: false, error: 'not-in-hand' };
      }
    }
    if (!r.ok) {
      if (pid !== me && aid !== undefined) sendTo(pid, { t: 'reject', aid, error: r.error });
      return r.error;
    }
    state = r.state;
    sendViews(pid, aid);
    if (state.phase === 'finished') finishGame();
    else persist();
    return null;
  }

  function finishGame(): void {
    if (!state) return;
    lastAudit = {
      game: lobby.game,
      players: [...state.players],
      config,
      prevFool,
      reveals: { ...(dealing?.reveals ?? {}) },
    };
    prevFool = state.fool;
    if (statsGame !== lobby.game) {
      statsGame = lobby.game;
      const names = Object.fromEntries(lobby.players.map((p) => [p.id, p.name]));
      lobby = { ...lobby, stats: addResult(lobby.stats ?? {}, state.players, state.fool, names) };
    }
    setPhase('finished');
    sendAll({ t: 'audit', audit: lastAudit });
    persist();
    void runOwnAudit();
  }

  async function runOwnAudit(): Promise<void> {
    const audit = lastAudit;
    const s = state;
    const myCommit = dealing?.commits[me];
    if (!audit || !s || !myCommit) return;
    let hand = myInitialHand;
    if (!hand) {
      // после восстановления из снимка стартовой руки в памяти нет — пересоздаём раздачу
      try {
        hand = createGame(audit.config, audit.players, await combineSeed(audit.reveals), audit.prevFool).hands[me]!;
      } catch {
        return;
      }
    }
    const ok = await auditDeal(audit, me, hand, s.trumpCard, myCommit);
    if (!closed && lastAudit === audit) store.update({ audit: ok ? 'ok' : 'mismatch' });
  }

  // ---------- входящие ----------

  function onHello(from: PeerId, m: Record<string, unknown>): void {
    const pid = m.playerId;
    const token = m.token;
    if (!validPlayerId(pid) || typeof token !== 'string' || pid === me) {
      send(from, { t: 'denied', reason: 'bad-token' });
      return;
    }
    if (Object.hasOwn(tokens, pid)) {
      if (tokens[pid] !== token) {
        send(from, { t: 'denied', reason: 'bad-token' });
        return;
      }
      bind(from, pid);
      const name = cleanName(m.name);
      if (name) lobby = { ...lobby, players: lobby.players.map((p) => (p.id === pid && p.name !== name ? { ...p, name } : p)) };
      if (!refreshLobby()) send(from, { t: 'lobby', lobby });
      catchUp(pid);
      return;
    }
    if (lobby.phase !== 'lobby') {
      send(from, { t: 'denied', reason: 'started' });
      return;
    }
    if (lobby.players.length >= config.maxPlayers && evictOffline(LOBBY_SEAT_GRACE_MS)) refreshLobby(true);
    if (lobby.players.length >= config.maxPlayers) {
      send(from, { t: 'denied', reason: 'full' });
      return;
    }
    tokens[pid] = token;
    bind(from, pid);
    const name = cleanName(m.name) || 'Игрок';
    lobby = { ...lobby, players: [...lobby.players, { id: pid, name, online: true, path: null }] };
    refreshLobby(true);
  }

  function onMessage(from: PeerId, msg: unknown): void {
    if (closed || !isMsg(msg)) return;
    if (msg.t === 'hello') {
      onHello(from, msg);
      return;
    }
    const pid = playerOf.get(from);
    if (pid === undefined) return;
    switch (msg.t) {
      case 'action':
        if (typeof msg.aid !== 'string' || typeof msg.action !== 'object' || msg.action === null) return;
        handleAction(pid, msg.aid.slice(0, 64), msg.action as Action);
        break;
      case 'commit':
        onCommit(pid, msg.game, msg.hash);
        break;
      case 'reveal':
        onReveal(pid, msg.game, msg.secret);
        break;
    }
  }

  const unsubs = [
    channel.onMessage((from, msg) => {
      try {
        onMessage(from, msg);
      } catch (e) {
        console.error('host: bad message', e);
      }
    }),
    channel.onStatus(() => {
      if (!closed) refreshLobby();
    }),
  ];
  const pathTimer = pathOf ? setInterval(() => !closed && refreshLobby(), PATH_POLL_MS) : undefined;

  // ---------- старт / восстановление ----------

  lobby = { ...lobby, players: livePlayers() };
  store.update({ lobby });
  persist();

  if (restore) {
    // Клиенты увидят себя offline и пришлют hello — тогда получат свой view.
    setTimeout(() => {
      if (closed) return;
      channel.broadcast({ t: 'lobby', lobby } satisfies HostMsg);
    }, 0);
    if (lobby.phase === 'dealing' && dealing) {
      if (!Object.hasOwn(dealing.commits, me) || !Object.hasOwn(dealing.reveals, me)) {
        delete dealing.commits[me];
        delete dealing.reveals[me];
        hostCommit();
      } else maybeDeal();
    }
    if (lobby.phase === 'finished') void runOwnAudit();
  }

  return {
    getSnapshot: () => store.get(),
    subscribe: (cb) => store.subscribe(cb),
    act: (action) => Promise.resolve(closed ? 'game-over' : handleAction(me, undefined, action)),
    startGame() {
      if (closed || lobby.phase !== 'lobby') return;
      if (livePlayers().filter((p) => p.online).length < 2) return;
      evictOffline(0);
      startDeal();
    },
    nextGame() {
      if (closed || lobby.phase !== 'finished') return;
      startDeal();
    },
    close() {
      if (closed) return;
      closed = true;
      clearInterval(pathTimer);
      for (const u of unsubs) u();
      channel.close();
    },
  };
}
