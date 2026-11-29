import { deriveKey } from './crypto';
import { createEmptyTransport, createHybridTransport, type HybridTransport } from './hybridTransport';
import { createLocalTransport, randomPeerId } from './localTransport';
import { createNostrTransport } from './nostrTransport';
import { createTrysteroTransport } from './trysteroTransport';

export type NetMode = 'auto' | 'direct' | 'relay' | 'local';
const MODES: readonly NetMode[] = ['auto', 'direct', 'relay', 'local'];

export function netModeFromUrl(search: string): NetMode {
  const v = new URLSearchParams(search).get('net');
  return MODES.includes(v as NetMode) ? (v as NetMode) : 'auto';
}

export async function connectRoom(roomId: string, mode: NetMode): Promise<HybridTransport> {
  switch (mode) {
    case 'local': {
      const local = createLocalTransport(roomId);
      return createHybridTransport(local, createEmptyTransport(local.selfId));
    }
    case 'relay': {
      const selfId = randomPeerId();
      const nostr = createNostrTransport({ roomId, selfId, key: await deriveKey(roomId) });
      // Прямого пути нет — ждать его fallbackMs незачем.
      return createHybridTransport(createEmptyTransport(selfId), nostr, { fallbackMs: 0 });
    }
    case 'direct': {
      const direct = await createTrysteroTransport(roomId);
      return createHybridTransport(direct, createEmptyTransport(direct.selfId));
    }
    case 'auto': {
      const [direct, key] = await Promise.all([createTrysteroTransport(roomId), deriveKey(roomId)]);
      // B создаётся с selfId транспорта A — у пира один id на обоих путях.
      const nostr = createNostrTransport({ roomId, selfId: direct.selfId, key });
      return createHybridTransport(direct, nostr);
    }
  }
}
