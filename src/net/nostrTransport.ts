import { SimplePool } from 'nostr-tools/pool';
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { decrypt, deriveTopic, encrypt, fromB64, toB64, utf8 } from './crypto';
import { DATA_RELAYS } from './relays';
import type { NetDiag, PeerId, RelayHealth, Transport } from './transport';

/** Ephemeral-диапазон (20000–29999): реле пересылают, но не хранят. */
export const NOSTR_KIND = 25051;

export interface RelayEvent {
  content: string;
  tags: string[][];
  id?: string;
  pubkey?: string;
  created_at?: number;
}

export interface RelayPool {
  publish(relays: string[], event: object): void;
  subscribe(
    relays: string[],
    filter: object,
    onEvent: (ev: RelayEvent) => void,
  ): { close(): void };
  /** Закрыть соединения с этими реле (следующая subscribe откроет новое). */
  close(relays: string[]): void;
}

export const PING_MS = 5000;
export const LEAVE_MS = 20_000;
/** Нет своего эха дольше — реле считаем «замёрзшим» (ТСПУ может молча остановить WebSocket). */
export const STALL_MS = 15_000;
export const BACKOFF_START_MS = 1000;
export const BACKOFF_MAX_MS = 30_000;
/** После возврата на вкладку: сколько ждать своё эхо, прежде чем переподключить реле. */
export const PROBE_MS = 3000;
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
    close(relays) {
      pool.close(relays);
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
  /** Источник visibilitychange; по умолчанию document (если он есть). */
  doc?: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
}): Transport {
  const { selfId, key } = opts;
  const pool = opts.pool ?? defaultPool();
  const sk = generateSecretKey();
  const pubkey = getPublicKey(sk);
  const msgCbs = new Set<(from: PeerId, data: Uint8Array) => void>();
  const peerCbs = new Set<(peer: PeerId, event: 'join' | 'leave') => void>();
  const lastSeen = new Map<PeerId, number>();
  const seenEvents = new Set<string>();
  let closed = false;
  let topic: string | undefined;
  const topicP = roomTopic(opts.roomId);

  /** Сторожевой таймер по каждому реле: своё событие, вернувшееся через подписку, — «эхо». */
  interface RelayState {
    url: string;
    sub?: { close(): void };
    /** Отсчёт застоя: время последнего эха или (пере)подписки. */
    aliveAt: number;
    /** Время последнего эха (для диагностики). */
    echoAt: number | null;
    retryTimer?: ReturnType<typeof setTimeout>;
    /** Номер следующей попытки переподписки (для backoff), сбрасывается эхом. */
    attempt: number;
  }
  const relayStates: RelayState[] = [...new Set(opts.relays ?? DATA_RELAYS)].map((url) => ({
    url,
    aliveAt: Date.now(),
    echoAt: null,
    attempt: 0,
  }));
  const reconnecting = (r: RelayState) => r.retryTimer !== undefined;

  function subscribeRelay(r: RelayState): void {
    if (closed || topic === undefined) return;
    r.aliveAt = Date.now();
    r.sub = pool.subscribe(
      [r.url],
      { kinds: [NOSTR_KIND], '#t': [topic], since: Math.floor(Date.now() / 1000) - 10 },
      (ev) => {
        if (closed) return;
        if (ev.pubkey === pubkey) {
          // Живым считаем только свежее эхо: старое событие, отданное заново, о связи не говорит.
          const ageMs = Date.now() - (ev.created_at ?? 0) * 1000;
          if (ageMs > STALL_MS) return;
          r.aliveAt = r.echoAt = Date.now();
          r.attempt = 0;
          return; // свои события обрабатывать не нужно
        }
        void handle(ev);
      },
    );
  }

  function restartRelay(r: RelayState): void {
    if (reconnecting(r) || r.sub === undefined) return;
    r.sub.close();
    r.sub = undefined;
    pool.close([r.url]);
    const delay = Math.min(BACKOFF_START_MS * 2 ** r.attempt, BACKOFF_MAX_MS);
    r.attempt++;
    r.retryTimer = setTimeout(() => {
      r.retryTimer = undefined;
      subscribeRelay(r);
      ping(); // не ждать PING_MS: эхо покажет, ожило ли реле
    }, delay);
  }

  function checkStalls(): void {
    const now = Date.now();
    for (const r of relayStates) if (now - r.aliveAt >= STALL_MS) restartRelay(r);
  }

  // Возврат на вкладку: iOS мог убить WebSocket в фоне — проверяем эхо сразу, не ждём STALL_MS.
  let probeTimer: ReturnType<typeof setTimeout> | undefined;
  const doc = opts.doc ?? (typeof document === 'undefined' ? undefined : document);
  const onVisibility = () => {
    if (closed || doc?.visibilityState !== 'visible' || topic === undefined) return;
    const since = Date.now();
    clearTimeout(probeTimer);
    ping();
    probeTimer = setTimeout(() => {
      for (const r of relayStates) if (r.echoAt === null || r.echoAt < since) restartRelay(r);
    }, PROBE_MS);
  };
  doc?.addEventListener('visibilitychange', onVisibility);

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
    const t = await topicP;
    const content = toB64(await encrypt(key, utf8(JSON.stringify(env))));
    if (closed) return;
    const event = finalizeEvent(
      { kind: NOSTR_KIND, created_at: Math.floor(Date.now() / 1000), tags: [['t', t]], content },
      sk,
    );
    const targets = relayStates.filter((r) => !reconnecting(r)).map((r) => r.url);
    if (targets.length) pool.publish(targets, event);
  }

  async function handle(ev: RelayEvent): Promise<void> {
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


  void topicP.then((t) => {
    if (closed) return;
    topic = t;
    for (const r of relayStates) subscribeRelay(r);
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
    checkStalls();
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
    async diag(): Promise<NetDiag> {
      const now = Date.now();
      const relays: RelayHealth[] = relayStates.map((r) => ({
        url: r.url,
        state: reconnecting(r) ? 'reconnecting' : 'ok',
        echoAgoSec: r.echoAt === null ? null : Math.round((now - r.echoAt) / 1000),
      }));
      return { relays };
    },
    close() {
      if (closed) return;
      closed = true;
      clearInterval(pingTimer);
      clearInterval(sweepTimer);
      clearTimeout(replyTimer);
      clearTimeout(probeTimer);
      doc?.removeEventListener('visibilitychange', onVisibility);
      for (const r of relayStates) {
        clearTimeout(r.retryTimer);
        r.sub?.close();
      }
      lastSeen.clear();
    },
  };
}
