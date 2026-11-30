import { deriveKey } from './crypto';
import { createEmptyTransport, createHybridTransport, type HybridTransport } from './hybridTransport';
import { createLocalTransport, randomPeerId } from './localTransport';
import { createNostrTransport } from './nostrTransport';
import type { Transport } from './transport';
import { createTrysteroTransport } from './trysteroTransport';

export type NetMode = 'auto' | 'direct' | 'relay' | 'local';
const MODES: readonly NetMode[] = ['auto', 'direct', 'relay', 'local'];

export function netModeFromUrl(search: string): NetMode {
  const v = new URLSearchParams(search).get('net');
  return MODES.includes(v as NetMode) ? (v as NetMode) : 'auto';
}

/** Сколько ждать вход в Trystero (сигнальные реле) в режиме auto, прежде чем идти только через реле. */
export const DIRECT_JOIN_TIMEOUT_MS = 5000;

export interface ConnectDeps {
  /** По умолчанию createTrysteroTransport. */
  createDirect?: (roomId: string) => Promise<Transport>;
  directTimeoutMs?: number;
}

/** По какой ветке пошёл последний connectRoom (для ?debug=net). */
export let lastConnectBranch: string | null = null;

export async function connectRoom(roomId: string, mode: NetMode, deps: ConnectDeps = {}): Promise<HybridTransport> {
  const createDirect = deps.createDirect ?? createTrysteroTransport;
  lastConnectBranch = mode;
  switch (mode) {
    case 'local': {
      const local = createLocalTransport(roomId);
      return createHybridTransport(local, createEmptyTransport(local.selfId));
    }
    case 'relay':
      return relayOnly(roomId, await deriveKey(roomId));
    case 'direct': {
      const direct = await createDirect(roomId);
      return createHybridTransport(direct, createEmptyTransport(direct.selfId));
    }
    case 'auto': {
      const timeoutMs = deps.directTimeoutMs ?? DIRECT_JOIN_TIMEOUT_MS;
      const directP = createDirect(roomId);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<null>((r) => (timer = setTimeout(() => r(null), timeoutMs)));
      const [direct, key] = await Promise.all([
        Promise.race([directP, timeout]).catch(() => null),
        deriveKey(roomId),
      ]).finally(() => clearTimeout(timer));
      if (!direct) {
        // Trystero завис (сигнальные реле недоступны) — не держим игрока: идём только через реле.
        void directP.then((t) => t.close()).catch(() => {});
        lastConnectBranch = `auto → только relay (Trystero не ответил за ${Math.round(timeoutMs / 1000)} с)`;
        return relayOnly(roomId, key);
      }
      lastConnectBranch = 'auto (direct+relay)';
      // B создаётся с selfId транспорта A — у пира один id на обоих путях.
      const nostr = createNostrTransport({ roomId, selfId: direct.selfId, key });
      return createHybridTransport(direct, nostr);
    }
  }
}

function relayOnly(roomId: string, key: CryptoKey): HybridTransport {
  const selfId = randomPeerId();
  const nostr = createNostrTransport({ roomId, selfId, key });
  // Прямого пути нет — ждать его fallbackMs незачем.
  return createHybridTransport(createEmptyTransport(selfId), nostr, { fallbackMs: 0 });
}
