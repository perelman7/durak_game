import { joinRoom } from 'trystero';
import { iceServers } from './iceServers';
import { SIGNAL_RELAYS } from './relays';
import type { PeerId, Transport } from './transport';

interface StatRow {
  type: string;
  selectedCandidatePairId?: string;
  selected?: boolean;
  nominated?: boolean;
  state?: string;
  localCandidateId?: string;
  remoteCandidateId?: string;
  candidateType?: string;
}

/** Тип выбранной пары ICE-кандидатов: `local/remote` (host / srflx / prflx / relay). */
export async function selectedCandidatePair(pc: RTCPeerConnection): Promise<string> {
  const stats = await pc.getStats();
  const rows: StatRow[] = [];
  stats.forEach((r: StatRow) => rows.push(r));
  const byId = (id?: string) => (id ? (stats.get(id) as StatRow | undefined) : undefined);
  const pairId = rows.find((r) => r.type === 'transport' && r.selectedCandidatePairId)?.selectedCandidatePairId;
  // Firefox не заполняет transport.selectedCandidatePairId — ищем пару с selected/nominated.
  const pair =
    byId(pairId) ??
    rows.find((r) => r.type === 'candidate-pair' && (r.selected || (r.nominated && r.state === 'succeeded')));
  if (!pair) return '—';
  const type = (id?: string) => byId(id)?.candidateType ?? '?';
  return `${type(pair.localCandidateId)}/${type(pair.remoteCandidateId)}`;
}

export const APP_ID = 'durak-p2p-v1';

// Trystero не даёт войти в комнату повторно, пока не завершился leave() прошлого входа.
const leaving = new Map<string, Promise<void>>();

/**
 * Транспорт A: WebRTC через Trystero (сигналинг — его стратегия nostr).
 * В Trystero ≥ 0.27 selfId выводится из ключа идентичности асинхронно,
 * поэтому фабрика возвращает Promise.
 */
export async function createTrysteroTransport(roomId: string): Promise<Transport> {
  await leaving.get(roomId);
  const room = joinRoom(
    {
      appId: APP_ID,
      password: roomId,
      // Без постоянной идентичности: соседние вкладки — разные пиры.
      identity: 'none',
      rtcConfig: { iceServers: iceServers() },
      // Явный список: дефолтные реле Trystero частично не открываются из России.
      relayConfig: { urls: SIGNAL_RELAYS },
    },
    roomId,
  );
  const { peerId: selfId } = await room.getSelf();
  const action = room.makeAction<Uint8Array>('m');

  const msgCbs = new Set<(from: PeerId, data: Uint8Array) => void>();
  const peerCbs = new Set<(peer: PeerId, event: 'join' | 'leave') => void>();
  const peers = new Set<PeerId>();
  let closed = false;

  const emit = (peer: PeerId, ev: 'join' | 'leave') => {
    for (const cb of [...peerCbs]) cb(peer, ev);
  };

  const unsubs = [
    room.onPeerJoin(({ peerId }) => {
      if (closed || peers.has(peerId)) return;
      peers.add(peerId);
      emit(peerId, 'join');
    }),
    room.onPeerLeave(({ peerId }) => {
      if (closed || !peers.delete(peerId)) return;
      emit(peerId, 'leave');
    }),
    action.onMessage((raw, { peerId }) => {
      if (closed) return;
      // На проводе может прийти любой ArrayBufferView или ArrayBuffer.
      const data = raw as unknown as ArrayBufferView | ArrayBuffer;
      const bytes =
        data instanceof Uint8Array
          ? data
          : ArrayBuffer.isView(data)
            ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
            : new Uint8Array(data as ArrayBuffer);
      for (const cb of [...msgCbs]) cb(peerId, bytes);
    }),
  ];

  return {
    selfId,
    send(to, data) {
      if (closed || !peers.has(to)) return;
      action.send(data, { target: to }).catch(() => {});
    },
    onMessage(cb) {
      msgCbs.add(cb);
      return () => void msgCbs.delete(cb);
    },
    onPeer(cb) {
      peerCbs.add(cb);
      return () => void peerCbs.delete(cb);
    },
    peers: () => (closed ? [] : [...peers]),
    async diag() {
      const ice: Record<PeerId, string> = {};
      const info = closed ? {} : room.getPeers();
      await Promise.all(
        Object.entries(info).map(async ([id, p]) => {
          ice[id] = p.connection ? await selectedCandidatePair(p.connection).catch(() => 'ошибка') : 'нет соединения';
        }),
      );
      return { ice };
    },
    close() {
      if (closed) return;
      closed = true;
      for (const u of unsubs) u();
      peers.clear();
      const p = room.leave().catch(() => {});
      leaving.set(roomId, p);
      void p.then(() => {
        if (leaving.get(roomId) === p) leaving.delete(roomId);
      });
    },
  };
}
