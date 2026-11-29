import { toHex } from './crypto';
import type { PeerId, Transport } from './transport';

const PING_MS = 1000;
const LEAVE_MS = 4000;

type LocalMsg =
  | { k: 'ping'; from: PeerId }
  | { k: 'bye'; from: PeerId }
  | { k: 'm'; from: PeerId; to: PeerId; d: Uint8Array };

export function randomPeerId(): PeerId {
  return toHex(globalThis.crypto.getRandomValues(new Uint8Array(10)));
}

/** Транспорт для e2e и отладки: соседние вкладки одного браузера через BroadcastChannel. */
export function createLocalTransport(roomId: string, selfId: PeerId = randomPeerId()): Transport {
  const ch = new BroadcastChannel('durak:' + roomId);
  const msgCbs = new Set<(from: PeerId, data: Uint8Array) => void>();
  const peerCbs = new Set<(peer: PeerId, event: 'join' | 'leave') => void>();
  const lastSeen = new Map<PeerId, number>();
  let closed = false;

  const emit = (peer: PeerId, ev: 'join' | 'leave') => {
    for (const cb of [...peerCbs]) cb(peer, ev);
  };
  const post = (m: LocalMsg) => {
    if (!closed) ch.postMessage(m);
  };

  ch.onmessage = (e: MessageEvent<LocalMsg>) => {
    const m = e.data;
    if (closed || !m || typeof m.from !== 'string' || m.from === selfId) return;
    if (m.k === 'bye') {
      if (lastSeen.delete(m.from)) emit(m.from, 'leave');
      return;
    }
    const known = lastSeen.has(m.from);
    lastSeen.set(m.from, Date.now());
    if (!known) {
      emit(m.from, 'join');
      post({ k: 'ping', from: selfId }); // чтобы новичок увидел нас сразу
    }
    if (m.k === 'm' && m.to === selfId && m.d instanceof Uint8Array) {
      for (const cb of [...msgCbs]) cb(m.from, m.d);
    }
  };

  const timer = setInterval(() => {
    post({ k: 'ping', from: selfId });
    const now = Date.now();
    for (const [peer, t] of [...lastSeen]) {
      if (now - t >= LEAVE_MS) {
        lastSeen.delete(peer);
        emit(peer, 'leave');
      }
    }
  }, PING_MS);
  post({ k: 'ping', from: selfId });

  return {
    selfId,
    send: (to, data) => post({ k: 'm', from: selfId, to, d: data.slice() }),
    onMessage(cb) {
      msgCbs.add(cb);
      return () => void msgCbs.delete(cb);
    },
    onPeer(cb) {
      peerCbs.add(cb);
      return () => void peerCbs.delete(cb);
    },
    peers: () => (closed ? [] : [...lastSeen.keys()]),
    close() {
      if (closed) return;
      post({ k: 'bye', from: selfId });
      closed = true;
      clearInterval(timer);
      lastSeen.clear();
      ch.close();
    },
  };
}
