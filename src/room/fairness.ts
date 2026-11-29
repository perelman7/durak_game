import { cardId, sameCard, type Card } from '../game/cards';
import { createGame } from '../game/setup';
import type { GameConfig, PlayerId } from '../game/types';
import { fromHex, sha256, toHex } from '../net/crypto';

const SECRET_LEN = 32;

export interface DealAudit {
  game: number;
  players: PlayerId[];
  config: GameConfig;
  prevFool: PlayerId | null;
  reveals: Record<PlayerId, string>; // hex
}

export function newSecret(): string {
  return toHex(globalThis.crypto.getRandomValues(new Uint8Array(SECRET_LEN)));
}

export async function commitOf(secretHex: string): Promise<string> {
  return toHex(await sha256(fromHex(secretHex)));
}

export async function verifyReveal(secretHex: string, commit: string): Promise<boolean> {
  try {
    return (await commitOf(secretHex)) === commit.toLowerCase();
  } catch {
    return false;
  }
}

// Сортировка по code units (не localeCompare) — одинакова на всех клиентах.
export async function combineSeed(reveals: Record<PlayerId, string>): Promise<Uint8Array> {
  const ids = Object.keys(reveals).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const parts = ids.map((id) => fromHex(reveals[id]!));
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) {
    all.set(p, off);
    off += p.length;
  }
  return sha256(all);
}

export async function auditDeal(
  audit: DealAudit,
  me: PlayerId,
  myInitialHand: Card[],
  trumpCard: Card,
  myCommit: string,
): Promise<boolean> {
  try {
    const { players, reveals } = audit;
    const keys = Object.keys(reveals);
    if (keys.length !== players.length || !players.every((p) => Object.hasOwn(reveals, p))) return false;
    if (!players.includes(me)) return false;
    if (!(await verifyReveal(reveals[me]!, myCommit))) return false;

    const state = createGame(audit.config, players, await combineSeed(reveals), audit.prevFool);
    if (!sameCard(state.trumpCard, trumpCard)) return false;

    const expected = state.hands[me]!.map(cardId).sort();
    const actual = myInitialHand.map(cardId).sort();
    return expected.length === actual.length && expected.every((id, i) => id === actual[i]);
  } catch {
    return false;
  }
}
