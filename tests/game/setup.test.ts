import { describe, expect, it } from 'vitest';
import { cardId, type Card } from '../../src/game/cards';
import { createGame } from '../../src/game/setup';
import type { GameConfig } from '../../src/game/types';

const cfg = (over: Partial<GameConfig> = {}): GameConfig => ({
  deckSize: 36,
  maxPlayers: 6,
  mode: 'podkidnoy',
  ...over,
});
const seed = (n: number): Uint8Array => new Uint8Array([n & 0xff, (n >> 8) & 0xff, 7, 42]);
const P4 = ['a', 'b', 'c', 'd'];
const P6 = ['a', 'b', 'c', 'd', 'e', 'f'];

describe('createGame', () => {
  it('deals six each', () => {
    const s = createGame(cfg(), P4, seed(1), null);
    for (const p of P4) expect(s.hands[p]).toHaveLength(6);
    expect(s.deck).toHaveLength(12);
    const all = [...P4.flatMap((p) => s.hands[p]!), ...s.deck].map(cardId);
    expect(all).toHaveLength(36);
    expect(new Set(all).size).toBe(36);
    expect(s.events[0]).toEqual({ type: 'deal' });
    expect(s.version).toBe(0);
    expect(s.phase).toBe('playing');
    expect(s.firstRound).toBe(true);
  });

  it('trump is last deck card', () => {
    const s = createGame(cfg(), P4, seed(2), null);
    expect(s.trumpCard).toEqual(s.deck.at(-1));
    expect(s.trump).toBe(s.deck.at(-1)!.suit);
  });

  it('36 cards 6 players', () => {
    const s = createGame(cfg(), P6, seed(3), null);
    expect(s.deck).toHaveLength(0);
    // по одной по кругу: последняя карта уходит последнему игроку шестой
    expect(s.hands.f![5]).toEqual(s.trumpCard);
    expect(s.trump).toBe(s.trumpCard.suit);
  });

  it('lowest trump attacks', () => {
    let checked = false;
    for (let i = 0; i < 100 && !checked; i++) {
      const s = createGame(cfg(), P4, seed(i), null);
      const owners = P4.flatMap((p) =>
        s.hands[p]!.filter((c) => c.suit === s.trump).map((c) => ({ p, c })),
      );
      if (owners.length === 0) continue;
      const min = owners.reduce((m, x) => (x.c.rank < m.c.rank ? x : m));
      expect(s.attacker).toBe(min.p);
      expect(s.firstMove).toEqual({ player: min.p, card: min.c });
      expect(s.defender).toBe(P4[(P4.indexOf(min.p) + 1) % 4]);
      expect(s.events).toContainEqual({ type: 'reveal-trump', player: min.p, card: min.c });
      checked = true;
    }
    expect(checked).toBe(true);
  });

  it('prevFool defends', () => {
    const s = createGame(cfg(), P4, seed(5), 'c');
    expect(s.defender).toBe('c');
    expect(s.attacker).toBe('b');
    expect(s.firstMove).toBeNull();
    expect(s.events.some((e) => e.type === 'reveal-trump')).toBe(false);
  });

  it('prevFool at seat 0 → attacker is last seat', () => {
    const s = createGame(cfg(), P4, seed(5), 'a');
    expect(s.attacker).toBe('d');
    expect(s.defender).toBe('a');
  });

  it('prevFool not in players → lowest trump rule', () => {
    const s = createGame(cfg(), P4, seed(5), 'zzz');
    expect(s.firstMove).not.toBeNull();
  });

  it('first round limit 5', () => {
    const s = createGame(cfg(), P4, seed(6), null);
    expect(s.roundLimit).toBe(5);
  });

  it('throws on too many players', () => {
    expect(() => createGame(cfg(), [...P6, 'g'], seed(1), null)).toThrow();
    expect(() => createGame(cfg({ maxPlayers: 4 }), ['a', 'b', 'c', 'd', 'e'], seed(1), null)).toThrow();
    expect(() => createGame(cfg(), ['a'], seed(1), null)).toThrow();
  });

  it('throws on invalid player ids', () => {
    for (const bad of ['__proto__', 'constructor', '', 'a b', 'x'.repeat(65)]) {
      expect(() => createGame(cfg(), ['a', bad], seed(1), null)).toThrow();
    }
    expect(() => createGame(cfg(), ['a', 'a'], seed(1), null)).toThrow();
  });

  it('deterministic', () => {
    expect(createGame(cfg(), P4, seed(9), null)).toEqual(createGame(cfg(), P4, seed(9), null));
    const a = createGame(cfg(), P4, seed(9), null).deck.map(cardId);
    const b = createGame(cfg(), P4, seed(10), null).deck.map(cardId);
    expect(a).not.toEqual(b);
  });

  it('52-card deck', () => {
    const s = createGame(cfg({ deckSize: 52 }), P6, seed(11), null);
    expect(s.deck).toHaveLength(16);
    const ranks = new Set<Card['rank']>(P6.flatMap((p) => s.hands[p]!).map((c) => c.rank));
    expect([...ranks].every((r) => r >= 2 && r <= 14)).toBe(true);
  });
});
