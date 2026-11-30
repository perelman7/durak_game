import { toHex } from './crypto';
import type { PeerId, Transport } from './transport';

export interface ReliableOptions {
  resendMs?: number;
  heartbeatMs?: number;
  offlineAfterMs?: number;
}

/**
 * Кадры. `e` — всегда epoch отправителя кадра. `r` — epoch получателя, каким его
 * знает отправитель (нет, если ещё не знает): по нему отсекаются кадры,
 * адресованные прошлому экземпляру получателя.
 */
type Frame =
  | { k: 'd'; e: string; r?: string; s: number; m: unknown }
  | { k: 'a'; e: string; r: string; s: number }
  | { k: 'h'; e: string };

interface PeerState {
  /** Текущий epoch пира (из его кадров). */
  epoch: string | undefined;
  /** Прошлые epoch пира: их кадры — запоздавшие дубли, игнорируются. */
  retired: Set<string>;
  nextSeq: number;
  /** Неподтверждённые исходящие, по возрастанию seq. */
  unacked: Map<number, unknown>;
  delivered: number;
  buffer: Map<number, unknown>;
  online: boolean;
  offlineTimer: ReturnType<typeof setTimeout> | undefined;
}

/** Сколько кадров вперёд от `delivered` получатель готов буферизовать. */
const MAX_WINDOW = 1024;
/** Сколько прошлых epoch пира помнить. */
const MAX_RETIRED = 32;

const enc = new TextEncoder();
const dec = new TextDecoder();

function newEpoch(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(8)));
}

function parseFrame(data: Uint8Array): Frame | undefined {
  let f: unknown;
  try {
    f = JSON.parse(dec.decode(data));
  } catch {
    return undefined;
  }
  if (typeof f !== 'object' || f === null) return undefined;
  const o = f as Record<string, unknown>;
  if (typeof o.e !== 'string') return undefined;
  if (o.k === 'h') return o as Frame;
  if ((o.k === 'd' || o.k === 'a') && Number.isSafeInteger(o.s)) {
    if (o.k === 'a' && typeof o.r !== 'string') return undefined;
    if (o.k === 'd' && o.r !== undefined && typeof o.r !== 'string') return undefined;
    return o as Frame;
  }
  return undefined;
}

/** Доставка ровно один раз и по порядку поверх ненадёжного Transport. */
export class ReliableChannel {
  readonly selfId: PeerId;
  private readonly epoch = newEpoch();
  private readonly resendMs: number;
  private readonly offlineAfterMs: number;
  private readonly states = new Map<PeerId, PeerState>();
  private readonly msgCbs = new Set<(from: PeerId, msg: unknown) => void>();
  private readonly statusCbs = new Set<(peer: PeerId, online: boolean) => void>();
  private readonly inbox: [PeerId, unknown][] = [];
  private draining = false;
  private closed = false;
  private readonly unsubs: (() => void)[];
  private readonly timers: ReturnType<typeof setInterval>[];

  constructor(
    private readonly transport: Transport,
    opts: ReliableOptions = {},
  ) {
    this.selfId = transport.selfId;
    this.resendMs = opts.resendMs ?? 1000;
    this.offlineAfterMs = opts.offlineAfterMs ?? 15_000;
    const heartbeatMs = opts.heartbeatMs ?? 4000;

    this.unsubs = [
      transport.onMessage((from, data) => this.handle(from, data)),
      transport.onPeer((peer, ev) => {
        if (ev !== 'join' || this.closed) return;
        this.sendHeartbeat(peer);
        const p = this.states.get(peer);
        if (p) this.flush(peer, p);
      }),
    ];
    this.timers = [
      setInterval(() => {
        for (const [peer, p] of this.states) if (p.unacked.size) this.flush(peer, p);
      }, this.resendMs),
      setInterval(() => {
        for (const peer of transport.peers()) this.sendHeartbeat(peer);
      }, heartbeatMs),
    ];
    // Первое приветствие — на следующем тике: ответные кадры могут прийти синхронно,
    // а подписчики onMessage/onStatus появляются только после конструктора.
    this.timers.push(
      setTimeout(() => {
        for (const peer of transport.peers()) this.sendHeartbeat(peer);
      }, 0),
    );
  }

  send(to: PeerId, msg: unknown): void {
    if (this.closed) throw new Error('channel closed');
    const json = JSON.stringify(msg);
    if (json === undefined) throw new TypeError('message is not JSON-serializable');
    const m: unknown = JSON.parse(json);
    const p = this.state(to);
    const s = p.nextSeq++;
    p.unacked.set(s, m);
    this.sendData(to, p, s, m);
  }

  broadcast(msg: unknown): void {
    for (const peer of this.transport.peers()) this.send(peer, msg);
  }

  onMessage(cb: (from: PeerId, msg: unknown) => void): () => void {
    this.msgCbs.add(cb);
    return () => void this.msgCbs.delete(cb);
  }

  onStatus(cb: (peer: PeerId, online: boolean) => void): () => void {
    this.statusCbs.add(cb);
    return () => void this.statusCbs.delete(cb);
  }

  isOnline(peer: PeerId): boolean {
    return this.states.get(peer)?.online ?? false;
  }

  knownPeers(): PeerId[] {
    return [...this.states.keys()];
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const t of this.timers) clearInterval(t);
    for (const p of this.states.values()) clearTimeout(p.offlineTimer);
    for (const u of this.unsubs) u();
    this.transport.close();
  }

  private state(peer: PeerId): PeerState {
    let p = this.states.get(peer);
    if (!p) {
      p = {
        epoch: undefined,
        retired: new Set(),
        nextSeq: 1,
        unacked: new Map(),
        delivered: 0,
        buffer: new Map(),
        online: false,
        offlineTimer: undefined,
      };
      this.states.set(peer, p);
    }
    return p;
  }

  private handle(from: PeerId, data: Uint8Array): void {
    if (this.closed || from === this.selfId) return;
    const f = parseFrame(data);
    if (!f) return;
    const p = this.state(from);
    if (p.retired.has(f.e)) return;

    let restarted = false;
    if (p.epoch !== f.e) {
      // Новый epoch пира: он перезапустился (или мы слышим его впервые).
      if (p.epoch !== undefined) {
        p.retired.add(p.epoch);
        if (p.retired.size > MAX_RETIRED) p.retired.delete(p.retired.values().next().value!);
        restarted = true;
        const pending = [...p.unacked.values()];
        p.unacked.clear();
        p.nextSeq = 1;
        for (const m of pending) p.unacked.set(p.nextSeq++, m);
      }
      p.epoch = f.e;
      p.delivered = 0;
      p.buffer.clear();
    }
    this.markOnline(from, p);

    if (f.k === 'd') {
      if (f.r !== undefined && f.r !== this.epoch) {
        // Кадр прошлому экземпляру нас — сообщим свой epoch.
        this.sendHeartbeat(from);
      } else {
        // Окно ограничено: кадр «из далёкого будущего» не буферизуется (отправитель переотправит).
        if (f.s > p.delivered && f.s <= p.delivered + MAX_WINDOW) p.buffer.set(f.s, f.m);
        while (p.buffer.has(p.delivered + 1)) {
          const m = p.buffer.get(p.delivered + 1);
          p.buffer.delete(++p.delivered);
          this.inbox.push([from, m]);
        }
        this.sendFrame(from, { k: 'a', e: this.epoch, r: f.e, s: p.delivered });
      }
    } else if (f.k === 'a') {
      if (f.r === this.epoch) {
        for (const s of p.unacked.keys()) {
          if (s > f.s) break;
          p.unacked.delete(s);
        }
      }
    }

    if (restarted) this.flush(from, p);
    this.drain();
  }

  private drain(): void {
    if (this.draining) return;
    this.draining = true;
    try {
      let item: [PeerId, unknown] | undefined;
      while (!this.closed && (item = this.inbox.shift())) {
        for (const cb of [...this.msgCbs]) cb(item[0], item[1]);
      }
    } finally {
      this.draining = false;
    }
  }

  private markOnline(peer: PeerId, p: PeerState): void {
    clearTimeout(p.offlineTimer);
    p.offlineTimer = setTimeout(() => {
      p.offlineTimer = undefined;
      if (!p.online || this.closed) return;
      p.online = false;
      this.emitStatus(peer, false);
    }, this.offlineAfterMs);
    if (!p.online) {
      p.online = true;
      this.emitStatus(peer, true);
    }
  }

  private emitStatus(peer: PeerId, online: boolean): void {
    for (const cb of [...this.statusCbs]) cb(peer, online);
  }

  private flush(peer: PeerId, p: PeerState): void {
    for (const [s, m] of [...p.unacked]) this.sendData(peer, p, s, m);
  }

  private sendData(peer: PeerId, p: PeerState, s: number, m: unknown): void {
    const f: Frame = { k: 'd', e: this.epoch, s, m };
    if (p.epoch !== undefined) f.r = p.epoch;
    this.sendFrame(peer, f);
  }

  private sendHeartbeat(peer: PeerId): void {
    this.sendFrame(peer, { k: 'h', e: this.epoch });
  }

  private sendFrame(peer: PeerId, f: Frame): void {
    if (!this.closed) this.transport.send(peer, enc.encode(JSON.stringify(f)));
  }
}
