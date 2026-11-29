import type { GameConfig } from '../game/types';
import { connectRoom, netModeFromUrl } from '../net/connect';
import { ReliableChannel } from '../net/reliable';
import { createClient } from '../room/client';
import { createHost } from '../room/host';
import type { RoomSession } from '../room/session';
import { createIdentity, getIdentity, loadHostSnapshot } from '../room/storage';

const DEFAULT_CONFIG: GameConfig = { deckSize: 36, maxPlayers: 4, mode: 'podkidnoy' };

// Входы строго по очереди: в одну комнату Trystero нельзя войти, пока прошлый вход не закрыт.
let queue: Promise<unknown> = Promise.resolve();

export async function bootRoom(roomId: string, name: string, createConfig: GameConfig | null): Promise<RoomSession> {
  const mode = netModeFromUrl(location.search);
  // ?net=local — несколько вкладок одного браузера: у каждой своя личность (sessionStorage переживает перезагрузку).
  const st = mode === 'local' ? sessionStorage : undefined;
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
