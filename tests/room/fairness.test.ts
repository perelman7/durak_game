import { describe, expect, it } from 'vitest';
import { createGame } from '../../src/game/setup';
import type { GameConfig } from '../../src/game/types';
import {
  auditDeal,
  combineSeed,
  commitOf,
  newSecret,
  verifyReveal,
  type DealAudit,
} from '../../src/room/fairness';
import { toHex } from '../../src/net/crypto';

const config: GameConfig = { deckSize: 36, maxPlayers: 6, mode: 'podkidnoy' };
const players = ['bob', 'alice', 'carol'];

async function honest() {
  const secrets: Record<string, string> = {};
  for (const p of players) secrets[p] = newSecret();
  const audit: DealAudit = { game: 1, players, config, prevFool: null, reveals: secrets };
  const state = createGame(config, players, await combineSeed(secrets), null);
  return { audit, state, secrets };
}

describe('fairness', () => {
  it('newSecret is 32 random bytes hex', () => {
    const s = newSecret();
    expect(s).toMatch(/^[0-9a-f]{64}$/);
    expect(newSecret()).not.toBe(s);
  });

  it('commit verify', async () => {
    const s = newSecret();
    const c = await commitOf(s);
    expect(c).toMatch(/^[0-9a-f]{64}$/);
    expect(await verifyReveal(s, c)).toBe(true);
    expect(await verifyReveal(newSecret(), c)).toBe(false);
    expect(await verifyReveal('zz', c)).toBe(false);
  });

  it('combineSeed order independent', async () => {
    const a = newSecret(), b = newSecret(), c = newSecret();
    const s1 = toHex(await combineSeed({ x: a, y: b, z: c }));
    const s2 = toHex(await combineSeed({ z: c, x: a, y: b }));
    expect(s1).toBe(s2);
    const s3 = toHex(await combineSeed({ x: a, y: b, z: newSecret() }));
    expect(s3).not.toBe(s1);
  });

  it('auditDeal honest', async () => {
    const { audit, state, secrets } = await honest();
    for (const me of players) {
      const hand = [...state.hands[me]!].reverse(); // порядок не важен
      expect(await auditDeal(audit, me, hand, state.trumpCard, await commitOf(secrets[me]!))).toBe(true);
    }
  });

  it('auditDeal: substituted reveal of another player', async () => {
    const { audit, state, secrets } = await honest();
    const forged = { ...audit, reveals: { ...audit.reveals, alice: newSecret() } };
    expect(await auditDeal(forged, 'bob', state.hands.bob!, state.trumpCard, await commitOf(secrets.bob!))).toBe(false);
  });

  it('auditDeal: substituted own hand', async () => {
    const { audit, state, secrets } = await honest();
    const myCommit = await commitOf(secrets.bob!);
    const hand = [...state.hands.bob!];
    hand[0] = state.hands.alice![0]!;
    expect(await auditDeal(audit, 'bob', hand, state.trumpCard, myCommit)).toBe(false);
    expect(await auditDeal(audit, 'bob', hand.slice(1), state.trumpCard, myCommit)).toBe(false);
  });

  it('auditDeal: wrong own reveal, trump, or missing reveal', async () => {
    const { audit, state, secrets } = await honest();
    const myCommit = await commitOf(secrets.bob!);
    const otherTrump = state.deck[0]!;
    expect(await auditDeal(audit, 'bob', state.hands.bob!, otherTrump, myCommit)).toBe(false);
    expect(await auditDeal(audit, 'bob', state.hands.bob!, state.trumpCard, await commitOf(newSecret()))).toBe(false);
    const { carol: _c, ...partial } = audit.reveals;
    expect(await auditDeal({ ...audit, reveals: partial }, 'bob', state.hands.bob!, state.trumpCard, myCommit)).toBe(false);
  });
});
