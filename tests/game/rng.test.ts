import { describe, expect, it } from 'vitest';
import { rngFromSeed, shuffle } from '../../src/game/rng';

const seed = (first: number): Uint8Array => {
  const s = new Uint8Array(32);
  s[0] = first;
  return s;
};

describe('shuffle', () => {
  const items = Array.from({ length: 36 }, (_, i) => i);

  it('детерминирован по сиду', () => {
    expect(shuffle(items, seed(1))).toEqual(shuffle(items, seed(1)));
  });

  it('разные сиды — разные порядки', () => {
    expect(shuffle(items, seed(1))).not.toEqual(shuffle(items, seed(2)));
  });

  it('не меняет исходный массив и даёт перестановку', () => {
    const copy = [...items];
    const out = shuffle(items, seed(1));
    expect(items).toEqual(copy);
    expect(out).not.toBe(items);
    expect([...out].sort((a, b) => a - b)).toEqual(copy);
  });

  it('короткий сид дополняется нулями', () => {
    expect(shuffle(items, new Uint8Array([7]))).toEqual(shuffle(items, new Uint8Array([7, 0, 0, 0])));
  });
});

describe('rngFromSeed', () => {
  it('10 000 значений в [0,1)', () => {
    const rng = rngFromSeed(seed(42));
    for (let i = 0; i < 10_000; i++) {
      const v = rng();
      expect(v >= 0 && v < 1).toBe(true);
    }
  });
});
