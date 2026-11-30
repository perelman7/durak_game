import type { NetDiag, PeerId, Transport } from './transport';

export type Path = 'direct' | 'relay' | null;

export interface HybridTransport extends Transport {
  pathOf(peer: PeerId): Path;
  onPathChange(cb: (peer: PeerId, path: Path) => void): () => void;
}

interface PeerState {
  path: Path;
  /** Пир хоть раз был в direct — при пропаже оттуда сразу переходим на relay. */
  hadDirect: boolean;
  /** В relay прошло ≥ fallbackMs с первого появления. */
  relayReady: boolean;
  relayTimer?: ReturnType<typeof setTimeout>;
}

/** Транспорт без пиров — заглушка для режимов с одним путём. */
export function createEmptyTransport(selfId: PeerId): Transport {
  return {
    selfId,
    send() {},
    onMessage: () => () => {},
    onPeer: () => () => {},
    peers: () => [],
    close() {},
  };
}

export function createHybridTransport(
  direct: Transport,
  relay: Transport,
  opts: { fallbackMs?: number } = {},
): HybridTransport {
  const fallbackMs = opts.fallbackMs ?? 4000;
  const selfId = direct.selfId;
  const states = new Map<PeerId, PeerState>();
  const msgCbs = new Set<(from: PeerId, data: Uint8Array) => void>();
  const peerCbs = new Set<(peer: PeerId, event: 'join' | 'leave') => void>();
  const pathCbs = new Set<(peer: PeerId, path: Path) => void>();
  let closed = false;

  const has = (t: Transport, p: PeerId) => t.peers().includes(p);

  function update(peer: PeerId): void {
    if (closed || peer === selfId) return;
    const inDirect = has(direct, peer);
    const inRelay = has(relay, peer);
    let s = states.get(peer);

    if (!inDirect && !inRelay) {
      if (!s) return;
      clearTimeout(s.relayTimer);
      states.delete(peer);
      if (s.path === null) return;
      for (const cb of [...pathCbs]) cb(peer, null);
      for (const cb of [...peerCbs]) cb(peer, 'leave');
      return;
    }

    if (!s) {
      s = { path: null, hadDirect: false, relayReady: false };
      states.set(peer, s);
    }
    if (inDirect) s.hadDirect = true;
    if (inRelay && !s.relayReady && s.relayTimer === undefined) {
      s.relayTimer = setTimeout(() => {
        const cur = states.get(peer);
        if (!cur) return;
        cur.relayReady = true;
        update(peer);
      }, fallbackMs);
    }

    const next: Path = inDirect ? 'direct' : inRelay && (s.relayReady || s.hadDirect) ? 'relay' : null;
    if (next === s.path) return;
    const wasNull = s.path === null;
    s.path = next;
    // Однажды ставший не-null путь не возвращается в null, пока пир есть хоть в одном транспорте.
    if (next !== null && wasNull) {
      for (const cb of [...peerCbs]) cb(peer, 'join');
    }
    for (const cb of [...pathCbs]) cb(peer, next);
  }

  const onMsg = (from: PeerId, data: Uint8Array) => {
    if (closed) return;
    for (const cb of [...msgCbs]) cb(from, data);
  };

  const unsubs = [
    direct.onMessage(onMsg),
    relay.onMessage(onMsg),
    direct.onPeer((p) => update(p)),
    relay.onPeer((p) => update(p)),
  ];
  for (const p of new Set([...direct.peers(), ...relay.peers()])) update(p);

  return {
    selfId,
    send(to, data) {
      if (closed) return;
      const path = states.get(to)?.path ?? null;
      if (path === 'direct') direct.send(to, data);
      else if (path === 'relay') relay.send(to, data);
    },
    onMessage(cb) {
      msgCbs.add(cb);
      return () => void msgCbs.delete(cb);
    },
    onPeer(cb) {
      peerCbs.add(cb);
      return () => void peerCbs.delete(cb);
    },
    onPathChange(cb) {
      pathCbs.add(cb);
      return () => void pathCbs.delete(cb);
    },
    pathOf: (peer) => states.get(peer)?.path ?? null,
    async diag(): Promise<NetDiag> {
      const [a, b] = await Promise.all([direct.diag?.(), relay.diag?.()]);
      return { ice: a?.ice, relays: b?.relays };
    },
    peers: () => [...states].filter(([, s]) => s.path !== null).map(([p]) => p),
    close() {
      if (closed) return;
      closed = true;
      for (const u of unsubs) u();
      for (const s of states.values()) clearTimeout(s.relayTimer);
      states.clear();
      direct.close();
      relay.close();
    },
  };
}
