import type { Action, ActionError, GameConfig, PlayerId } from '../game/types';
import type { PlayerView } from '../game/view';
import type { DealAudit } from './fairness';
import type { RoomStats } from './stats';

export type PathKind = 'self' | 'direct' | 'relay' | null;

export interface LobbyPlayer {
  id: PlayerId;
  name: string;
  online: boolean;
  path: PathKind;
}

export interface LobbyInfo {
  roomId: string;
  config: GameConfig;
  hostId: PlayerId;
  phase: 'lobby' | 'dealing' | 'playing' | 'finished';
  /** Номер партии: 0 до первой раздачи. */
  game: number;
  /** В порядке мест (порядок входа). */
  players: LobbyPlayer[];
  /** Статистика партий в этой комнате (ведёт ведущий). Нет в старых снимках. */
  stats?: RoomStats;
}

export type DeniedReason = 'full' | 'started' | 'bad-token';

export type ClientMsg =
  | { t: 'hello'; playerId: PlayerId; token: string; name: string }
  | { t: 'action'; aid: string; action: Action }
  | { t: 'commit'; game: number; hash: string }
  | { t: 'reveal'; game: number; secret: string };

export type HostMsg =
  | { t: 'lobby'; lobby: LobbyInfo }
  | { t: 'denied'; reason: DeniedReason }
  | { t: 'commit-req'; game: number }
  | { t: 'reveal-req'; game: number; commits: Record<PlayerId, string> }
  /** `aid` — только автору действия, которое породило этот view. */
  | { t: 'view'; view: PlayerView; aid?: string }
  | { t: 'reject'; aid: string; error: ActionError }
  | { t: 'audit'; audit: DealAudit };

export const MAX_NAME_LEN = 32;

export function cleanName(name: unknown): string {
  return typeof name === 'string' ? name.trim().slice(0, MAX_NAME_LEN) : '';
}

export function isMsg(m: unknown): m is { t: string } & Record<string, unknown> {
  return typeof m === 'object' && m !== null && typeof (m as { t?: unknown }).t === 'string';
}
