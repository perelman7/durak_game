import { describe, expect, it } from 'vitest';
import { cardId } from '../../src/game/cards';
import { legalActionsFromView } from '../../src/game/legal';
import { viewFor } from '../../src/game/view';
import { buttonsFor, playableCards } from '../../src/ui/table/actions';
import { card, stateFrom, type StateSpec } from '../game/helpers';

const kinds = (spec: StateSpec, me: string, selected: string[] = []) =>
  buttonsFor(viewFor(stateFrom(spec), me), selected.map(card));

const base: StateSpec = {
  hands: { a: ['7H', '9C', 'KD'], b: ['8H', '10S', 'JC', '7S'], c: ['9H', '6D'] },
  trump: 'S',
  deck: ['6C', 'QS'],
};

describe('buttonsFor', () => {
  it('defender with unbeaten card gets «Беру»', () => {
    const b = kinds({ ...base, table: [['7D', null]] }, 'b');
    const take = b.find((x) => x.kind === 'take');
    expect(take?.label).toBe('Беру');
    expect(take?.action).toEqual({ type: 'take' });
  });

  it('attacker with everything beaten gets «Бито»', () => {
    const b = kinds({ ...base, table: [['7D', '8D']] }, 'a');
    const bito = b.find((x) => x.kind === 'bito');
    expect(bito?.label).toBe('Бито');
    expect(bito?.action).toEqual({ type: 'pass' });
    expect(b.some((x) => x.kind === 'take')).toBe(false);
  });

  it('third player while defender is taking gets «Пас»', () => {
    const b = kinds({ ...base, table: [['7D', null]], taking: true }, 'c');
    const pass = b.find((x) => x.kind === 'pass');
    expect(pass?.label).toBe('Пас');
    expect(pass?.action).toEqual({ type: 'pass' });
  });

  it('perevodnoy: defender selected same rank, nothing beaten → «Перевести»', () => {
    const spec: StateSpec = { ...base, config: { mode: 'perevodnoy' }, table: [['7D', null]] };
    const b = kinds(spec, 'b', ['7S']);
    const tr = b.find((x) => x.kind === 'transfer');
    expect(tr?.label).toBe('Перевести');
    expect(tr?.action?.type).toBe('transfer');
    expect(tr?.action).toEqual({ type: 'transfer', cards: [card('7S')] });
  });

  it('podkidnoy: no «Перевести»', () => {
    const b = kinds({ ...base, table: [['7D', null]] }, 'b', ['7S']);
    expect(b.some((x) => x.kind === 'transfer')).toBe(false);
  });

  it('attacker with selected cards gets attack button', () => {
    const b = kinds(base, 'a', ['7H']);
    const at = b.find((x) => x.kind === 'attack');
    expect(at?.action).toEqual({ type: 'attack', cards: [card('7H')] });
  });

  it('attack with mixed ranks on empty table is not offered', () => {
    const b = kinds(base, 'a', ['7H', '9C']);
    expect(b.some((x) => x.kind === 'attack')).toBe(false);
  });
});

describe('playableCards', () => {
  const specs: [StateSpec, string][] = [
    [base, 'a'],
    [base, 'b'],
    [{ ...base, table: [['7D', null]] }, 'b'],
    [{ ...base, table: [['7D', null]] }, 'c'],
    [{ ...base, config: { mode: 'perevodnoy' }, table: [['7D', null]] }, 'b'],
    [{ ...base, table: [['9D', '10D']] }, 'a'],
  ];
  it.each(specs)('matches legalActionsFromView (%#)', (spec, me) => {
    const v = viewFor(stateFrom(spec), me);
    const expected = new Set<string>();
    for (const a of legalActionsFromView(v)) {
      if (a.type === 'attack' || a.type === 'transfer') a.cards.forEach((c) => expected.add(cardId(c)));
      if (a.type === 'defend') expected.add(cardId(a.card));
    }
    expect(playableCards(v)).toEqual(expected);
  });
});
