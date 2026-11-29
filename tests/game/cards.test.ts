import { describe, expect, it } from 'vitest';
import { beats, cardId, makeDeck, parseCardId, sameCard, type Card } from '../../src/game/cards';

const c = (id: string): Card => parseCardId(id);

describe('makeDeck', () => {
  it('36: длина 36, младшая 6, нет дублей', () => {
    const deck = makeDeck(36);
    expect(deck).toHaveLength(36);
    expect(Math.min(...deck.map((x) => x.rank))).toBe(6);
    expect(new Set(deck.map(cardId)).size).toBe(36);
  });

  it('52: длина 52, младшая 2', () => {
    const deck = makeDeck(52);
    expect(deck).toHaveLength(52);
    expect(Math.min(...deck.map((x) => x.rank))).toBe(2);
    expect(new Set(deck.map(cardId)).size).toBe(52);
  });

  it('порядок: по мастям SUITS, внутри по возрастанию', () => {
    const deck = makeDeck(36);
    expect(cardId(deck[0]!)).toBe('6S');
    expect(cardId(deck[8]!)).toBe('AS');
    expect(cardId(deck[9]!)).toBe('6H');
    expect(cardId(deck[35]!)).toBe('AC');
  });
});

describe('cardId', () => {
  it('roundtrip для всех карт', () => {
    for (const card of makeDeck(52)) {
      expect(parseCardId(cardId(card))).toEqual(card);
    }
  });

  it('формат', () => {
    expect(cardId({ suit: 'H', rank: 10 })).toBe('10H');
    expect(cardId({ suit: 'S', rank: 6 })).toBe('6S');
    expect(cardId({ suit: 'D', rank: 12 })).toBe('QD');
    expect(cardId({ suit: 'C', rank: 14 })).toBe('AC');
  });

  it('parseCardId бросает на мусор', () => {
    for (const bad of ['1X', '', '1S', '11S', 'ZS', '6', '6s', '10HH', 'AX']) {
      expect(() => parseCardId(bad), bad).toThrow();
    }
  });

  it('sameCard', () => {
    expect(sameCard(c('6S'), { suit: 'S', rank: 6 })).toBe(true);
    expect(sameCard(c('6S'), c('6H'))).toBe(false);
    expect(sameCard(c('6S'), c('7S'))).toBe(false);
  });
});

describe('beats', () => {
  it('старшая той же масти бьёт', () => {
    expect(beats(c('7H'), c('6H'), 'S')).toBe(true);
    expect(beats(c('6H'), c('7H'), 'S')).toBe(false);
  });
  it('козырь бьёт некозырь', () => {
    expect(beats(c('6S'), c('AH'), 'S')).toBe(true);
  });
  it('некозырь не бьёт козырь', () => {
    expect(beats(c('AH'), c('6S'), 'S')).toBe(false);
  });
  it('разные масти без козыря не бьют', () => {
    expect(beats(c('AD'), c('6H'), 'S')).toBe(false);
  });
  it('старший козырь бьёт младший', () => {
    expect(beats(c('7S'), c('6S'), 'S')).toBe(true);
  });
});
