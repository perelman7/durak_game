import { SimplePool } from 'nostr-tools/pool';
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure';
import { decrypt, deriveTopic, encrypt, fromB64, toB64, utf8 } from './crypto';
import type { PeerId, Transport } from './transport';

/** Ephemeral-диапазон (20000–29999): реле пересылают, но не хранят. */
export const NOSTR_KIND = 25051;
export const DEFAULT_RELAYS = ['wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.primal.net'];

export interface RelayPool {
  publish(relays: string[], event: object): void;
  subscribe(
    relays: string[],
    filter: object,
    onEvent: (ev: { content: string; tags: string[][] }) => void,
  ): { close(): void };
}

const PING_MS = 3000;
const LEAVE_MS = 12_000;
const SWEEP_MS = 1000;
const REPLY_PING_MS = 1000;

const SEEN_MAX = 2000;

/** Тег топика публичен, поэтому он выводится через PBKDF2, а не быстрым хешем ID. */
export function roomTopic(roomId: string): Promise<string> {
  return deriveTopic(roomId);
}

interface Envelope {
  from: PeerId;
  to: PeerId | '*';
  d?: string;
}

function defaultPool(): RelayPool {
  const pool = new SimplePool();
  return {
    publish(relays, event) {
      for (const p of pool.publish(relays, event as Parameters<SimplePool['publish']>[1])) p.catch(() => {});
    },
    subscribe(relays, filter, onEvent) {
      const sub = pool.subscribe(relays, filter as Parameters<SimplePool['subscribe']>[1], { onevent: onEvent });
      return { close: () => sub.close() };
    },
  };
}

const dec = new TextDecoder();

function parseEnvelope(raw: Uint8Array): Envelope | undefined {
  let v: unknown;
  try {
    v = JSON.parse(dec.decode(raw));
  } catch {
    return undefined;
  }
  if (!v || typeof v !== 'object') return undefined;
  const e = v as Record<string, unknown>;
  if (typeof e.from !== 'string' || typeof e.to !== 'string') return undefined;
  if (e.d !== undefined && typeof e.d !== 'string') return undefined;
  return e as unknown as Envelope;
}

export function createNostrTransport(opts: {
  roomId: string;
  selfId: PeerId;
  key: CryptoKey;
  relays?: string[];
  pool?: RelayPool;
}): Transport {
  const { selfId, key } = opts;
  const relays = opts.relays ?? DEFAULT_RELAYS;
  const pool = opts.pool ?? defaultPool();
  const sk = generateSecretKey();
  const msgCbs = new Set<(from: PeerId, data: Uint8Array) => void>();
  const peerCbs = new Set<(peer: PeerId, event: 'join' | 'leave') => void>();
  const lastSeen = new Map<PeerId, number>();
  const seenEvents = new Set<string>();
  let closed = false;
  let sub: { close(): void } | undefined;
  const topicP = roomTopic(opts.roomId);

  const emitPeer = (peer: PeerId, ev: 'join' | 'leave') => {
    for (const cb of [...peerCbs]) cb(peer, ev);
  };

  const ping = () => void publish({ from: selfId, to: '*' }).catch(() => {});
  // Ответ на новичка — не чаще раза в REPLY_PING_MS: поток выдуманных `from` не размножит пинги.
  let replyTimer: ReturnType<typeof setTimeout> | undefined;
  const replyPing = () => {
    if (replyTimer !== undefined || closed) return;
    ping();
    replyTimer = setTimeout(() => (replyTimer = undefined), REPLY_PING_MS);
  };

  async function publish(env: Envelope): Promise<void> {
    const topic = await topicP;
    const content = toB64(await encrypt(key, utf8(JSON.stringify(env))));
    if (closed) return;
    const event = finalizeEvent(
      { kind: NOSTR_KIND, created_at: Math.floor(Date.now() / 1000), tags: [['t', topic]], content },
      sk,
    );
    pool.publish(relays, event);
  }

  async function handle(ev: { content: string; tags: string[][]; id?: string }): Promise<void> {
    if (closed) return;
    if (ev.id) {
      if (seenEvents.has(ev.id)) return;
      seenEvents.add(ev.id);
      // Вытесняем самые старые id, а не очищаем всё: иначе свежие события можно повторить.
      if (seenEvents.size > SEEN_MAX) seenEvents.delete(seenEvents.values().next().value!);
    }
    let env: Envelope | undefined;
    try {
      env = parseEnvelope(await decrypt(key, fromB64(ev.content)));
    } catch {
      return;
    }
    if (!env || closed || env.from === selfId) return;
    if (env.to !== '*' && env.to !== selfId) return;

    const known = lastSeen.has(env.from);
    lastSeen.set(env.from, Date.now());
    if (!known) {
      emitPeer(env.from, 'join');
      replyPing(); // новичок, подписавшийся позже наших пингов, увидит нас сразу, а не через PING_MS
    }

    if (env.d !== undefined && env.to === selfId) {
      let data: Uint8Array;
      try {
        data = fromB64(env.d);
      } catch {
        return;
      }
      for (const cb of [...msgCbs]) cb(env.from, data);
    }
  }


  void topicP.then((topic) => {
    if (closed) return;
    sub = pool.subscribe(
      relays,
      { kinds: [NOSTR_KIND], '#t': [topic], since: Math.floor(Date.now() / 1000) - 10 },
      (ev) => void handle(ev),
    );
    ping();
  });

  const pingTimer = setInterval(ping, PING_MS);
  const sweepTimer = setInterval(() => {
    const now = Date.now();
    for (const [peer, t] of [...lastSeen]) {
      if (now - t >= LEAVE_MS) {
        lastSeen.delete(peer);
        emitPeer(peer, 'leave');
      }
    }
  }, SWEEP_MS);

  return {
    selfId,
    send(to, data) {
      if (closed) return;
      void publish({ from: selfId, to, d: toB64(data) }).catch(() => {});
    },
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
      closed = true;
      clearInterval(pingTimer);
      clearInterval(sweepTimer);
      clearTimeout(replyTimer);
      sub?.close();
      lastSeen.clear();
    },
  };
}
