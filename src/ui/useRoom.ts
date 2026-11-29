import { useCallback, useSyncExternalStore } from 'react';
import type { RoomSession, RoomSnapshot } from '../room/session';

const noop = () => () => {};

export function useRoom(session: RoomSession | null): RoomSnapshot | null {
  const subscribe = useCallback((cb: () => void) => (session ? session.subscribe(cb) : noop()), [session]);
  const get = useCallback(() => (session ? session.getSnapshot() : null), [session]);
  return useSyncExternalStore(subscribe, get, get);
}
