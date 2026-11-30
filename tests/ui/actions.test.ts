import { describe, expect, it } from 'vitest';
import { cardId } from '../../src/game/cards';
import { legalActionsFromView } from '../../src/game/legal';
import { viewFor } from '../../src/game/view';
import { attackOk, buttonsFor, defendTargets, playableCards } from '../../src/ui/table/actions';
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

  it('third player while defender is taking confirms with «Пусть берёт»', () => {
    const b = kinds({ ...base, table: [['7D', null]], taking: true }, 'c');
    const pass = b.find((x) => x.kind === 'pass');
    expect(pass?.label).toBe('Пусть берёт');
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

  it('non-main thrower while not taking gets «Пас»', () => {
    const b = kinds({ ...base, table: [['7D', '8D']] }, 'c');
    expect(b.find((x) => x.kind === 'pass')?.label).toBe('Пас');
  });

  it('no attack buttons: moves are made by dragging', () => {
    const b = kinds(base, 'a', ['7H']);
    expect(b).toEqual([]);
  });
});

describe('attackOk', () => {
  const v = (spec: StateSpec, me: string) => viewFor(stateFrom(spec), me);
  it('attacker may lead with one card', () => {
    expect(attackOk(v(base, 'a'), [card('7H')])).toBe(true);
  });
  it('mixed ranks on empty table are rejected', () => {
    expect(attackOk(v(base, 'a'), [card('7H'), card('9C')])).toBe(false);
  });
  it('non-attacker cannot lead', () => {
    expect(attackOk(v(base, 'c'), [card('9H')])).toBe(false);
  });
  it('thrower may add a matching rank', () => {
    expect(attackOk(v({ ...base, table: [['9D', '10D']] }, 'c'), [card('9H')])).toBe(true);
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

describe('defendTargets', () => {
  // на столе 7♠, 9♥, К♦; козырь ♣; защищается b
  const spec: StateSpec = {
    hands: { a: ['6H', '6S'], b: ['8S', 'AH', '6C', '6D', 'QC'], c: ['9D'] },
    trump: 'C',
    deck: ['7C'],
    table: [
      ['7S', null],
      ['9H', null],
      ['KD', null],
    ],
  };
  const t = (sp: StateSpec, me: string, c: string) => [...defendTargets(viewFor(stateFrom(sp), me), card(c))].sort();

  it('same suit higher', () => {
    expect(t(spec, 'b', '8S')).toEqual([0]);
    expect(t(spec, 'b', 'AH')).toEqual([1]);
  });
  it('trump beats every non-trump', () => {
    expect(t(spec, 'b', '6C')).toEqual([0, 1, 2]);
  });
  it('nothing to beat', () => {
    expect(t(spec, 'b', '6D')).toEqual([]);
  });
  it('trump vs trump: only higher', () => {
    const sp = { ...spec, table: [['10C', null], ['7S', null]] as StateSpec['table'] };
    expect(t(sp, 'b', '6C')).toEqual([1]);
    expect(t(sp, 'b', 'QC')).toEqual([0, 1]);
  });
  it('beaten pairs excluded', () => {
    const sp = { ...spec, table: [['7S', '10S'], ['9H', null]] as StateSpec['table'] };
    expect(t(sp, 'b', '6C')).toEqual([1]);
  });
  it('taking or not defender → empty', () => {
    expect(t({ ...spec, taking: true }, 'b', '6C')).toEqual([]);
    expect(t(spec, 'a', '6H')).toEqual([]);
  });
});
