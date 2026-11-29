import { vi } from 'vitest';
import { legalActionsFromView } from '../../src/game/legal';
import type { GameConfig } from '../../src/game/types';
import { ReliableChannel } from '../../src/net/reliable';
import { MemoryNetwork, type PeerId } from '../../src/net/transport';
import { createClient } from '../../src/room/client';
import { createHost, type HostSnapshot } from '../../src/room/host';
import type { RoomSession } from '../../src/room/session';
import { createIdentity, getIdentity, loadHostSnapshot, type Identity } from '../../src/room/storage';

export const ROOM = 'testroom';
export const DEFAULT_CONFIG: GameConfig = { deckSize: 36, maxPlayers: 6, mode: 'podkidnoy' };

/** Фейковые таймеры, но setImmediate настоящий — WebCrypto резолвится через event loop. */
export function useRoomTimers(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
}

export class MemoryStorage implements Storage {
  private readonly m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const { setImmediate } = globalThis as unknown as { setImmediate: (cb: () => void) => unknown };
const realImmediate = () => new Promise<void>((r) => setImmediate(r));

/**
 * Счётчик незавершённых операций WebCrypto. Они идут в пуле потоков, и на Linux (CI)
 * могут не успеть за пару setImmediate — settle() ждёт их явно, а не «на глазок».
 */
let cryptoPending = 0;
{
  const subtle = globalThis.crypto.subtle as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
  for (const name of ['digest', 'importKey', 'deriveKey', 'deriveBits', 'encrypt', 'decrypt'] as const) {
    const orig = subtle[name]!.bind(globalThis.crypto.subtle);
    subtle[name] = (...args: unknown[]) => {
      cryptoPending++;
      return orig(...args).finally(() => cryptoPending--);
    };
  }
}
/** Дождаться всех операций WebCrypto (и их продолжений) без сдвига фейкового времени. */
async function drainCrypto(): Promise<void> {
  for (let i = 0; i < 10_000; i++) {
    await realImmediate();
    if (cryptoPending === 0) return;
  }
  throw new Error('WebCrypto operations did not finish');
}
const dec = new TextDecoder();

export interface Member {
  peer: PeerId;
  storage: MemoryStorage;
  identity: Identity;
  name: string;
  channel: ReliableChannel;
  session: RoomSession;
}

export interface Room {
  net: MemoryNetwork;
  config: GameConfig;
  host: Member;
  clients: Member[];
  /** Ведущий + клиенты (в порядке создания). */
  members(): Member[];
  sessions(): RoomSession[];
  settle(): Promise<void>;
  addClient(name?: string): Member;
  /** Закрыть транспорт клиента и подключиться заново с той же Identity. */
  reconnectClient(i: number): Member;
  /** Закрыть ведущего и поднять заново из снимка (или из переданного). */
  restartHost(snap?: HostSnapshot | null, samePeer?: boolean): Member;
  closeAll(): void;
}

export function makeRoom(n: number, config: GameConfig = DEFAULT_CONFIG): Room {
  const net = new MemoryNetwork();
  net.random = mulberry32(7);
  let activity = 0;
  let peerSeq = 0;
  const all: Member[] = [];

  // Активность = любые кадры, кроме heartbeat.
  const origSend = net._send.bind(net);
  net._send = (from, to, data) => {
    if (!dec.decode(data).startsWith('{"k":"h"')) activity++;
    origSend(from, to, data);
  };

  function watch(m: Member): Member {
    m.session.subscribe(() => activity++);
    all.push(m);
    return m;
  }

  function hostMember(peer: PeerId, storage: MemoryStorage, identity: Identity, restore: HostSnapshot | null): Member {
    const channel = new ReliableChannel(net.createTransport(peer));
    const session = createHost({ channel, roomId: ROOM, config, me: identity, name: 'Host', storage, restore });
    return watch({ peer, storage, identity, name: 'Host', channel, session });
  }

  function clientMember(peer: PeerId, storage: MemoryStorage, name: string): Member {
    const identity = getIdentity(ROOM, storage) ?? createIdentity(ROOM, false, storage);
    const channel = new ReliableChannel(net.createTransport(peer));
    const session = createClient({ channel, roomId: ROOM, me: identity, name, storage });
    return watch({ peer, storage, identity, name, channel, session });
  }

  const hostStorage = new MemoryStorage();
  const room: Room = {
    net,
    config,
    host: hostMember('host', hostStorage, createIdentity(ROOM, true, hostStorage), null),
    clients: [],
    members: () => [room.host, ...room.clients],
    sessions: () => room.members().map((m) => m.session),
    async settle() {
      let quiet = 0;
      for (let iter = 0; quiet < 4 && iter < 5000; iter++) {
        const before = activity;
        for (let i = 0; i < 3; i++) await realImmediate();
        await drainCrypto();
        await vi.advanceTimersByTimeAsync(20);
        await drainCrypto();
        quiet = activity === before ? quiet + 1 : 0;
      }
    },
    addClient(name = `P${room.clients.length + 1}`) {
      const m = clientMember(`c${++peerSeq}`, new MemoryStorage(), name);
      room.clients.push(m);
      return m;
    },
    reconnectClient(i) {
      const old = room.clients[i]!;
      old.session.close();
      const m = clientMember(`c${++peerSeq}`, old.storage, old.name);
      room.clients[i] = m;
      return m;
    },
    restartHost(snap, samePeer = true) {
      const old = room.host;
      old.session.close();
      const restore = snap === undefined ? loadHostSnapshot(ROOM, old.storage) : snap;
      room.host = hostMember(samePeer ? old.peer : `${old.peer}-${++peerSeq}`, old.storage, old.identity, restore);
      return room.host;
    },
    closeAll() {
      for (const m of all) m.session.close();
    },
  };
  for (let i = 1; i < n; i++) room.addClient();
  return room;
}

function actionsOf(s: RoomSession) {
  const v = s.getSnapshot().view;
  return v ? legalActionsFromView(v) : [];
}

/** Боты ходят случайными допустимыми ходами, пока партия не закончится. */
export async function playToEnd(
  room: Room,
  opts: { seed?: number; maxSteps?: number; onStep?: () => void } = {},
): Promise<void> {
  const rng = mulberry32(opts.seed ?? 1);
  const maxSteps = opts.maxSteps ?? 3000;
  for (let step = 0; step < maxSteps; step++) {
    const sessions = room.sessions();
    if (sessions.every((s) => s.getSnapshot().view?.phase === 'finished')) return;
    const options = sessions.map((s) => ({ s, actions: actionsOf(s) })).filter((o) => o.actions.length > 0);
    if (options.length === 0) throw new Error(`no legal actions at step ${step}`);
    const { s, actions } = options[Math.floor(rng() * options.length)]!;
    const action = actions[Math.floor(rng() * actions.length)]!;
    const res = s.act(action);
    await room.settle();
    const err = await res;
    if (err !== null) throw new Error(`legal action rejected: ${JSON.stringify(action)} → ${err}`);
    opts.onStep?.();
  }
  throw new Error('game did not finish');
}

/** Сделать `steps` случайных допустимых ходов (партия не должна закончиться). */
export async function playSteps(room: Room, steps: number, seed = 3): Promise<void> {
  const rng = mulberry32(seed);
  for (let i = 0; i < steps; i++) {
    const options = room.sessions().map((s) => ({ s, actions: actionsOf(s) })).filter((o) => o.actions.length > 0);
    if (options.length === 0) return;
    const { s, actions } = options[Math.floor(rng() * options.length)]!;
    const res = s.act(actions[Math.floor(rng() * actions.length)]!);
    await room.settle();
    const err = await res;
    if (err !== null) throw new Error(`action rejected: ${err}`);
  }
}
