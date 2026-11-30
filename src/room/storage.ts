import type { PlayerId } from '../game/types';
import { toHex } from '../net/crypto';
import type { HostSnapshot } from './host';

export interface Identity {
  playerId: PlayerId;
  token: string;
  isHost: boolean;
}

const NAME_KEY = 'durak:name';
const idKey = (roomId: string) => `durak:id:${roomId}`;
const hostKey = (roomId: string) => `durak:host:${roomId}`;

function store(s?: Storage): Storage | null {
  if (s) return s;
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function read(key: string, s?: Storage): string | null {
  try {
    return store(s)?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(key: string, value: string, s?: Storage): void {
  try {
    store(s)?.setItem(key, value);
  } catch {
    // переполнение / запрет — молча игнорируем
  }
}

function readJson(key: string, s?: Storage): unknown {
  const raw = read(key, s);
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function randomHex(bytes: number): string {
  return toHex(globalThis.crypto.getRandomValues(new Uint8Array(bytes)));
}

export function getName(s?: Storage): string {
  return read(NAME_KEY, s) ?? '';
}

export function setName(name: string, s?: Storage): void {
  write(NAME_KEY, name, s);
}

const LAST_KEY = 'durak:last';

/** Последняя комната, в которую входили (кнопка «Вернуться в игру» на главной). */
export function getLastRoom(s?: Storage): string | null {
  return read(LAST_KEY, s);
}

export function setLastRoom(roomId: string, s?: Storage): void {
  write(LAST_KEY, roomId, s);
}

export function getIdentity(roomId: string, s?: Storage): Identity | null {
  const v = readJson(idKey(roomId), s) as Partial<Identity> | null;
  if (!v || typeof v.playerId !== 'string' || typeof v.token !== 'string' || typeof v.isHost !== 'boolean') {
    return null;
  }
  return { playerId: v.playerId, token: v.token, isHost: v.isHost };
}

export function createIdentity(roomId: string, isHost: boolean, s?: Storage): Identity {
  const id: Identity = { playerId: randomHex(8), token: randomHex(16), isHost };
  write(idKey(roomId), JSON.stringify(id), s);
  return id;
}

export function saveHostSnapshot(roomId: string, snap: HostSnapshot, s?: Storage): void {
  write(hostKey(roomId), JSON.stringify(snap), s);
}

export function loadHostSnapshot(roomId: string, s?: Storage): HostSnapshot | null {
  const v = readJson(hostKey(roomId), s) as HostSnapshot | null;
  if (!v || typeof v !== 'object' || !v.lobby || !v.tokens) return null;
  return v;
}
