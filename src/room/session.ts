import type { Action, ActionError, PlayerId } from '../game/types';
import type { PlayerView } from '../game/view';
import type { DeniedReason, LobbyInfo } from './protocol';

export type AuditResult = 'ok' | 'mismatch' | null;

export interface RoomSnapshot {
  me: PlayerId;
  isHost: boolean;
  lobby: LobbyInfo | null;
  view: PlayerView | null;
  denied: DeniedReason | null;
  hostOnline: boolean;
  audit: AuditResult;
}

/** То, что видит UI; реализуют и ведущий, и клиент. */
export interface RoomSession {
  /** Стабильная ссылка, пока ничего не изменилось (для useSyncExternalStore). */
  getSnapshot(): RoomSnapshot;
  subscribe(cb: () => void): () => void;
  act(action: Action): Promise<ActionError | null>;
  /** Только ведущий; ≥ 2 игроков. */
  startGame(): void;
  /** Только ведущий, после finished. */
  nextGame(): void;
  close(): void;
}

/** Хранилище снимка с подписчиками: каждое изменение — новый объект. */
export class SnapshotStore {
  private snap: RoomSnapshot;
  private readonly cbs = new Set<() => void>();

  constructor(initial: RoomSnapshot) {
    this.snap = initial;
  }

  get(): RoomSnapshot {
    return this.snap;
  }

  update(patch: Partial<RoomSnapshot>): void {
    let changed = false;
    for (const k of Object.keys(patch) as (keyof RoomSnapshot)[]) {
      if (this.snap[k] !== patch[k]) changed = true;
    }
    if (!changed) return;
    this.snap = { ...this.snap, ...patch };
    for (const cb of [...this.cbs]) cb();
  }

  subscribe(cb: () => void): () => void {
    this.cbs.add(cb);
    return () => void this.cbs.delete(cb);
  }
}
