import type { GameConfig } from '../game/types';
import { connectRoom, netModeFromUrl } from '../net/connect';
import { ReliableChannel } from '../net/reliable';
import { createClient } from '../room/client';
import { createHost } from '../room/host';
import type { RoomSession } from '../room/session';
import { createIdentity, getIdentity, getLastRoom, loadHostSnapshot, setLastRoom } from '../room/storage';

const DEFAULT_CONFIG: GameConfig = { deckSize: 36, maxPlayers: 4, mode: 'podkidnoy' };

// Входы строго по очереди: в одну комнату Trystero нельзя войти, пока прошлый вход не закрыт.
let queue: Promise<unknown> = Promise.resolve();

/** ?net=local — несколько вкладок одного браузера: у каждой своя личность (sessionStorage переживает перезагрузку). */
function seatStorage(): Storage | undefined {
  return netModeFromUrl(location.search) === 'local' ? sessionStorage : undefined;
}

/** Есть ли у этого браузера место в комнате (перезагрузка вкладки) — тогда вход без ввода имени. */
export function hasSeat(roomId: string): boolean {
  return getIdentity(roomId, seatStorage()) !== null;
}

/** Последняя комната этого браузера (вкладки — в режиме local). */
export function lastRoom(): string | null {
  return getLastRoom(seatStorage());
}

export function rememberRoom(roomId: string): void {
  setLastRoom(roomId, seatStorage());
}

export async function bootRoom(roomId: string, name: string, createConfig: GameConfig | null): Promise<RoomSession> {
  const mode = netModeFromUrl(location.search);
  const st = seatStorage();
  const p = queue.then(() => connectRoom(roomId, mode));
  queue = p.catch(() => {});
  const transport = await p;
  const channel = new ReliableChannel(transport);
  const pathOf = (peer: string) => transport.pathOf(peer);

  if (createConfig) {
    const me = createIdentity(roomId, true, st);
    return createHost({ channel, roomId, config: createConfig, me, name, pathOf, storage: st });
  }
  const saved = getIdentity(roomId, st);
  if (saved?.isHost) {
    const restore = loadHostSnapshot(roomId, st);
    const config = restore?.lobby.config ?? DEFAULT_CONFIG;
    return createHost({ channel, roomId, config, me: saved, name, pathOf, restore, storage: st });
  }
  const me = saved ?? createIdentity(roomId, false, st);
  return createClient({ channel, roomId, me, name });
}
