import { describe, expect, it } from 'vitest';
import { cardId } from '../../src/game/cards';
import { finishRound, isActive, nextActive, throwers } from '../../src/game/end';
import { stateFrom } from './helpers';

describe('end helpers', () => {
  it('isActive / nextActive skip out players', () => {
    const s = stateFrom({ hands: { a: ['6H'], b: [], c: ['7H'], d: ['8H'] }, out: ['b'] });
    expect(isActive(s, 'a')).toBe(true);
    expect(isActive(s, 'b')).toBe(false);
    expect(nextActive(s, 'a')).toBe('c');
    expect(nextActive(s, 'b')).toBe('c');
    expect(nextActive(s, 'd')).toBe('a');
  });

  it('throwers: active non-defenders with cards', () => {
    const s = stateFrom({
      hands: { a: ['6H'], b: ['7H'], c: [], d: ['8H'], e: ['9H'] },
      out: ['e'],
    });
    expect(throwers(s)).toEqual(['a', 'd']);
  });

  it('finishRound is pure and starts new round', () => {
    const s = stateFrom({
      hands: { a: ['6H'], b: ['7H'], c: ['8H'] },
      deck: ['9C', '10C'],
      table: [['JC', 'QC']],
      passed: ['a'],
      taking: true,
      firstRound: true,
    });
    const before = structuredClone(s);
    const r = finishRound(s, 'c');
    expect(s).toEqual(before);
    expect(r.attacker).toBe('c');
    expect(r.defender).toBe('a');
    expect(r.table).toEqual([]);
    expect(r.passed).toEqual([]);
    expect(r.taking).toBe(false);
    expect(r.firstRound).toBe(false);
    expect(r.hands.a!.map(cardId)).toEqual(['6H', '9C', '10C']);
    expect(r.roundLimit).toBe(3);
  });

  it('finishRound: nextAttacker out → next active', () => {
    const s = stateFrom({ hands: { a: ['6H'], b: [], c: ['8H'] } });
    const r = finishRound(s, 'b');
    expect(r.out).toEqual(['b']);
    expect(r.attacker).toBe('c');
    expect(r.defender).toBe('a');
  });
});
