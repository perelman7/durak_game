export type PeerId = string;

export interface Transport {
  readonly selfId: PeerId;
  /** Best effort: может терять, дублировать, переупорядочивать. */
  send(to: PeerId, data: Uint8Array): void;
  onMessage(cb: (from: PeerId, data: Uint8Array) => void): () => void;
  onPeer(cb: (peer: PeerId, event: 'join' | 'leave') => void): () => void;
  peers(): PeerId[];
  close(): void;
  /** Диагностика для ?debug=net (необязательно). */
  diag?(): Promise<NetDiag>;
}

/** Состояние одного реле пути B. */
export interface RelayHealth {
  url: string;
  state: 'ok' | 'reconnecting';
  /** Секунды с последнего своего эха; null — эха ещё не было. */
  echoAgoSec: number | null;
}

export interface NetDiag {
  /** Тип выбранной пары ICE по пирам пути A: «локальный/удалённый», например `srflx/relay`. */
  ice?: Record<PeerId, string>;
  relays?: RelayHealth[];
}

export interface LinkOptions {
  drop?: number;
  duplicate?: number;
  delayMs?: number;
  reorder?: boolean;
  down?: boolean;
}

class MemoryTransport implements Transport {
  closed = false;
  private readonly msgCbs = new Set<(from: PeerId, data: Uint8Array) => void>();
  private readonly peerCbs = new Set<(peer: PeerId, event: 'join' | 'leave') => void>();

  constructor(
    private readonly net: MemoryNetwork,
    readonly selfId: PeerId,
  ) {}

  send(to: PeerId, data: Uint8Array): void {
    if (!this.closed) this.net._send(this.selfId, to, data);
  }

  onMessage(cb: (from: PeerId, data: Uint8Array) => void): () => void {
    this.msgCbs.add(cb);
    return () => void this.msgCbs.delete(cb);
  }

  onPeer(cb: (peer: PeerId, event: 'join' | 'leave') => void): () => void {
    this.peerCbs.add(cb);
    return () => void this.peerCbs.delete(cb);
  }

  peers(): PeerId[] {
    return this.closed ? [] : this.net._peersOf(this.selfId);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.net._remove(this);
  }

  _deliver(from: PeerId, data: Uint8Array): void {
    if (this.closed) return;
    for (const cb of [...this.msgCbs]) cb(from, data);
  }

  _peerEvent(peer: PeerId, event: 'join' | 'leave'): void {
    if (this.closed) return;
    for (const cb of [...this.peerCbs]) cb(peer, event);
  }
}

const pairKey = (a: PeerId, b: PeerId) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);
const dirKey = (from: PeerId, to: PeerId) => `${from}\u0000>${to}`;

/**
 * Сеть в памяти для тестов. Без `delayMs` доставка синхронная и без таймеров;
 * `reorder` без `delayMs` реализован придержкой одного кадра на направление.
 */
export class MemoryNetwork {
  random: () => number = Math.random;
  private readonly nodes = new Map<PeerId, MemoryTransport>();
  private readonly links = new Map<string, LinkOptions>();
  private readonly held = new Map<string, { from: PeerId; to: PeerId; data: Uint8Array }>();

  createTransport(id: PeerId): Transport {
    if (this.nodes.has(id)) throw new Error(`transport "${id}" already exists`);
    const t = new MemoryTransport(this, id);
    const others = this._peersOf(id);
    this.nodes.set(id, t);
    for (const o of others) this.nodes.get(o)?._peerEvent(id, 'join');
    return t;
  }

  /** Параметры связи в обе стороны; сливаются с уже заданными. */
  setLink(a: PeerId, b: PeerId, opts: LinkOptions): void {
    const prev = this.link(a, b);
    const next = { ...prev, ...opts };
    this.links.set(pairKey(a, b), next);

    if (next.down) {
      this.held.delete(dirKey(a, b));
      this.held.delete(dirKey(b, a));
    } else if (!next.reorder) {
      this.release(dirKey(a, b));
      this.release(dirKey(b, a));
    }

    if (!!prev.down !== !!next.down) {
      const ta = this.nodes.get(a);
      const tb = this.nodes.get(b);
      if (ta && tb) {
        const ev = next.down ? 'leave' : 'join';
        ta._peerEvent(b, ev);
        tb._peerEvent(a, ev);
      }
    }
  }

  private link(a: PeerId, b: PeerId): LinkOptions {
    return this.links.get(pairKey(a, b)) ?? {};
  }

  _peersOf(id: PeerId): PeerId[] {
    const out: PeerId[] = [];
    for (const other of this.nodes.keys()) {
      if (other !== id && !this.link(id, other).down) out.push(other);
    }
    return out;
  }

  _remove(t: MemoryTransport): void {
    if (this.nodes.get(t.selfId) !== t) return;
    this.nodes.delete(t.selfId);
    for (const [k, h] of [...this.held]) {
      if (h.from === t.selfId || h.to === t.selfId) this.held.delete(k);
    }
    for (const o of this._peersOf(t.selfId)) this.nodes.get(o)?._peerEvent(t.selfId, 'leave');
  }

  _send(from: PeerId, to: PeerId, data: Uint8Array): void {
    const link = this.link(from, to);
    if (!this.nodes.has(to) || link.down) return;
    if (link.drop && this.random() < link.drop) return;
    const copies = link.duplicate && this.random() < link.duplicate ? 2 : 1;
    for (let i = 0; i < copies; i++) this.schedule(from, to, data.slice(), link);
  }

  private schedule(from: PeerId, to: PeerId, data: Uint8Array, link: LinkOptions): void {
    if (link.delayMs !== undefined) {
      const d = link.reorder ? this.random() * 2 * link.delayMs : link.delayMs;
      setTimeout(() => this.deliver(from, to, data), d);
      return;
    }
    if (!link.reorder) {
      this.deliver(from, to, data);
      return;
    }
    const key = dirKey(from, to);
    const prev = this.held.get(key);
    if (this.random() < 0.5) {
      this.held.set(key, { from, to, data });
      if (prev) this.deliver(prev.from, prev.to, prev.data);
    } else {
      this.held.delete(key);
      this.deliver(from, to, data);
      if (prev) this.deliver(prev.from, prev.to, prev.data);
    }
  }

  private release(key: string): void {
    const h = this.held.get(key);
    if (!h) return;
    this.held.delete(key);
    this.deliver(h.from, h.to, h.data);
  }

  private deliver(from: PeerId, to: PeerId, data: Uint8Array): void {
    if (this.link(from, to).down) return;
    this.nodes.get(to)?._deliver(from, data);
  }
}
