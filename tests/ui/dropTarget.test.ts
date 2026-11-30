import { describe, expect, it } from 'vitest';
import { pickDropTarget, type Rect } from '../../src/ui/table/dropTarget';

// карта 100×140
const cardAt = (left: number, top: number): Rect => ({ left, top, right: left + 100, bottom: top + 140 });
const pairA: Rect = { left: 0, top: 0, right: 100, bottom: 140 };
const pairB: Rect = { left: 120, top: 0, right: 220, bottom: 140 };
const table: Rect = { left: -50, top: -50, right: 400, bottom: 250 };
const far = { x: 1000, y: 1000 };

describe('pickDropTarget', () => {
  it('30% overlap with pointer outside → pair', () => {
    // сдвиг по x на 70 → перекрытие 30×140 = 30%
    const r = pickDropTarget(cardAt(70 - 140, 0), far, [{ index: 0, rect: pairA, valid: true }], null);
    expect(r.pair).toBe(0);
  });

  it('10% overlap with pointer outside → nothing', () => {
    const r = pickDropTarget(cardAt(-90, 0), far, [{ index: 0, rect: pairA, valid: true }], null);
    expect(r).toEqual({ pair: null, blocked: null, table: false });
  });

  it('pointer near pair (within pad) counts even with small overlap', () => {
    const r = pickDropTarget(cardAt(-90, 0), { x: -20, y: 70 }, [{ index: 0, rect: pairA, valid: true }], null);
    expect(r.pair).toBe(0);
  });

  it('card over two pairs → larger overlap wins', () => {
    const pairs = [
      { index: 0, rect: pairA, valid: true },
      { index: 1, rect: pairB, valid: true },
    ];
    expect(pickDropTarget(cardAt(30, 0), far, pairs, null).pair).toBe(0); // 70% vs 10%
    expect(pickDropTarget(cardAt(90, 0), far, pairs, null).pair).toBe(1); // 10% vs 70%
  });

  it('invalid pair with larger overlap does not steal from a valid one', () => {
    const pairs = [
      { index: 0, rect: pairA, valid: false },
      { index: 1, rect: pairB, valid: true },
    ];
    const r = pickDropTarget(cardAt(50, 0), far, pairs, null); // A 50%, B 30%
    expect(r.pair).toBe(1);
    expect(r.blocked).toBeNull();
  });

  it('only invalid pair under the card → blocked', () => {
    const r = pickDropTarget(cardAt(10, 0), far, [{ index: 0, rect: pairA, valid: false }], null);
    expect(r.pair).toBeNull();
    expect(r.blocked).toBe(0);
  });

  it('table: 25% overlap → table', () => {
    // стол справа: перекрытие 25×140
    const t: Rect = { left: 75, top: 0, right: 500, bottom: 140 };
    expect(pickDropTarget(cardAt(0, 0), far, [], t).table).toBe(true);
    const t2: Rect = { left: 90, top: 0, right: 500, bottom: 140 };
    expect(pickDropTarget(cardAt(0, 0), far, [], t2).table).toBe(false);
    expect(pickDropTarget(cardAt(0, 0), { x: 95, y: 10 }, [], t2).table).toBe(true);
    expect(pickDropTarget(cardAt(1000, 1000), far, [], table).table).toBe(false);
  });
});
