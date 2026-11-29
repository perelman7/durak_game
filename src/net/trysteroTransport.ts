import { joinRoom } from 'trystero';
import type { PeerId, Transport } from './transport';

export const APP_ID = 'durak-p2p-v1';
const STUN = 'stun:stun.l.google.com:19302';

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
      rtcConfig: { iceServers: [{ urls: STUN }] },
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
