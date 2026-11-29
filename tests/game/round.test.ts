import { describe, expect, it } from 'vitest';
import { cardId } from '../../src/game/cards';
import { applyAction } from '../../src/game/round';
import type { Action, ActionResult, GameState, PlayerId } from '../../src/game/types';
import { card, cards, stateFrom } from './helpers';

const atk = (...ids: string[]): Action => ({ type: 'attack', cards: cards(ids) });
const def = (attackIndex: number, id: string): Action => ({ type: 'defend', attackIndex, card: card(id) });
const TAKE: Action = { type: 'take' };
const PASS: Action = { type: 'pass' };

function ok(r: ActionResult): GameState {
  if (!r.ok) throw new Error(`expected ok, got ${r.error}`);
  return r.state;
}
function err(r: ActionResult): string {
  if (r.ok) throw new Error('expected error');
  return r.error;
}
/** Применяет цепочку действий, каждое должно быть ok. */
function play(s: GameState, steps: [PlayerId, Action][]): GameState {
  for (const [p, a] of steps) s = ok(applyAction(s, p, a));
  return s;
}
const ids = (s: GameState, p: PlayerId): string[] => s.hands[p]!.map(cardId);

describe('applyAction: attack', () => {
  it('attacker opens with same rank pair', () => {
    const s = stateFrom({ hands: { a: ['7H', '7S', '8H'], b: ['6D', '6C'] }, trump: 'D' });
    const r = ok(applyAction(s, 'a', atk('7H', '7S')));
    expect(r.table).toEqual([
      { attack: card('7H'), defense: null },
      { attack: card('7S'), defense: null },
    ]);
    expect(ids(r, 'a')).toEqual(['8H']);
    expect(r.version).toBe(1);
    expect(r.events).toEqual([{ type: 'attack', player: 'a', cards: cards(['7H', '7S']) }]);
    expect(err(applyAction(s, 'a', atk('7H', '8H')))).toBe('bad-rank');
  });

  it('non-attacker cannot open', () => {
    const s = stateFrom({ hands: { a: ['7H'], b: ['6D'], c: ['7S'] } });
    expect(err(applyAction(s, 'c', atk('7S')))).toBe('not-your-turn');
    expect(err(applyAction(s, 'b', atk('6D')))).toBe('not-your-turn');
  });

  it('common checks', () => {
    const s = stateFrom({ hands: { a: ['7H', '7S'], b: ['6D'], c: ['7C'] }, out: ['c'] });
    expect(err(applyAction(s, 'a', atk('7D')))).toBe('not-in-hand');
    expect(err(applyAction(s, 'a', atk('7H', '7H')))).toBe('not-in-hand');
    expect(err(applyAction(s, 'c', atk('7C')))).toBe('not-your-turn');
    expect(err(applyAction(s, 'zzz', PASS))).toBe('not-your-turn');
    expect(err(applyAction({ ...s, phase: 'finished' }, 'a', atk('7H')))).toBe('game-over');
    expect(err(applyAction(s, 'a', { type: 'transfer', cards: cards(['7H']) }))).toBe(
      'transfer-not-allowed',
    );
  });

  it('throw in matching rank from third player', () => {
    const s = stateFrom({
      hands: { a: ['6S'], b: ['6D', '6C'], c: ['9C', '8C'] },
      table: [['7H', '9H']],
      trump: 'D',
    });
    const r = ok(applyAction(s, 'c', atk('9C')));
    expect(r.table).toHaveLength(2);
    expect(ids(r, 'c')).toEqual(['8C']);
    expect(err(applyAction(s, 'c', atk('8C')))).toBe('bad-rank');
  });

  it('limit uses defender hand at round start', () => {
    const s = stateFrom({
      hands: { a: ['7H', '7S', '7D'], b: ['6D', '6C'] },
      roundLimit: 2,
      trump: 'C',
    });
    expect(err(applyAction(s, 'a', atk('7H', '7S', '7D')))).toBe('limit');
    const r = ok(applyAction(s, 'a', atk('7H', '7S')));
    expect(err(applyAction(r, 'a', atk('7D')))).toBe('limit');
  });

  it('first round limit 5', () => {
    const s = stateFrom({
      hands: { a: ['7H', '7S', '7D', '7C', '8S', '8D'], b: ['8H', 'JH', 'QH', 'KH', 'AH', '6H'] },
      roundLimit: 5,
      firstRound: true,
      trump: 'H',
    });
    const r = play(s, [
      ['a', atk('7H', '7S', '7D', '7C')],
      ['b', def(0, '8H')],
      ['a', atk('8S')],
    ]);
    expect(r.table).toHaveLength(5);
    expect(err(applyAction(r, 'a', atk('8D')))).toBe('limit');
  });

  it('concurrent attacks over limit', () => {
    const s = stateFrom({
      players: ['a', 'x', 'b', 'c'],
      hands: { a: ['6S'], x: ['AC'], b: ['7D'], c: ['7C', '6C'] },
      attacker: 'a',
      defender: 'x',
      roundLimit: 3,
      table: [
        ['7H', '8H'],
        ['7S', null],
      ],
      trump: 'D',
    });
    const r = ok(applyAction(s, 'b', atk('7D')));
    expect(r.table).toHaveLength(3);
    expect(err(applyAction(r, 'c', atk('7C')))).toBe('limit');
    expect(ids(r, 'c')).toEqual(['7C', '6C']);
  });

  it('attack allowed while taking (follow-up)', () => {
    const s = stateFrom({
      hands: { a: ['7S', '6C'], b: ['6D'], c: ['9C'] },
      table: [['7H', null]],
      taking: true,
      trump: 'D',
    });
    const r = ok(applyAction(s, 'a', atk('7S')));
    expect(r.table).toHaveLength(2);
    expect(r.taking).toBe(true);
  });
});

describe('applyAction: defend', () => {
  const s = stateFrom({
    hands: { a: ['6C'], b: ['6H', '8C', '6S', 'JC'] },
    table: [
      ['7H', null],
      ['9H', '10H'],
    ],
    trump: 'S',
  });

  it('defend rules', () => {
    expect(err(applyAction(s, 'b', def(0, '6H')))).toBe('cannot-beat');
    expect(err(applyAction(s, 'b', def(0, '8C')))).toBe('cannot-beat');
    expect(err(applyAction(s, 'b', def(1, 'JC')))).toBe('bad-target');
    expect(err(applyAction(s, 'b', def(5, 'JC')))).toBe('bad-target');
    expect(err(applyAction(s, 'b', def(0, 'AS')))).toBe('not-in-hand');
    expect(err(applyAction(s, 'a', def(0, '6C')))).toBe('not-your-turn');
    const r = ok(applyAction(s, 'b', def(0, '6S')));
    expect(r.table[0]!.defense).toEqual(card('6S'));
    expect(ids(r, 'b')).toEqual(['6H', '8C', 'JC']);
    expect(r.events).toEqual([{ type: 'defend', player: 'b', attack: card('7H'), defense: card('6S') }]);
  });

  it('cannot defend while taking', () => {
    expect(err(applyAction({ ...s, taking: true }, 'b', def(0, '6S')))).toBe('not-your-turn');
  });
});

describe('applyAction: take / pass', () => {
  it('take checks', () => {
    const s = stateFrom({ hands: { a: ['6C'], b: ['6H'], c: ['6D'] }, table: [['7H', '8H']] });
    expect(err(applyAction(s, 'b', TAKE))).toBe('nothing-to-take');
    expect(err(applyAction(s, 'a', TAKE))).toBe('not-your-turn');
    const s2 = stateFrom({ hands: { a: ['6C'], b: ['6H'], c: ['6D'] }, table: [['7H', null]], passed: ['c'] });
    const r = ok(applyAction(s2, 'b', TAKE));
    expect(r.taking).toBe(true);
    expect(r.passed).toEqual([]);
    expect(r.events).toEqual([{ type: 'take-declared', player: 'b' }]);
    expect(err(applyAction(r, 'b', TAKE))).toBe('not-your-turn');
  });

  it('pass checks', () => {
    const empty = stateFrom({ hands: { a: ['6C'], b: ['6H'], c: ['6D'] } });
    expect(err(applyAction(empty, 'a', PASS))).toBe('cannot-pass');
    const s = stateFrom({ hands: { a: ['6C'], b: ['6H'], c: ['6D'] }, table: [['7H', null]] });
    expect(err(applyAction(s, 'b', PASS))).toBe('cannot-pass');
    const r = ok(applyAction(s, 'a', PASS));
    expect(r.passed).toEqual(['a']);
    expect(r.events).toEqual([{ type: 'pass', player: 'a' }]);
    expect(err(applyAction(r, 'a', PASS))).toBe('cannot-pass');
  });

  it('pass resets on new attack', () => {
    const s = stateFrom({ hands: { a: ['7H', '6C'], b: ['6H', 'AD'], c: ['7S', '6D'] }, trump: 'D' });
    const r = play(s, [
      ['a', atk('7H')],
      ['a', PASS],
    ]);
    expect(r.passed).toEqual(['a']);
    const r2 = ok(applyAction(r, 'c', atk('7S')));
    expect(r2.passed).toEqual([]);
  });
});

describe('round closing', () => {
  it('bito: discard, defender attacks next, draw order', () => {
    const s = stateFrom({
      hands: {
        a: ['7H', '6C'],
        b: ['8H', '6D'],
        c: ['9S', '10S', 'JS', 'QS'],
      },
      deck: ['6S', '7S', '8S', '9C', '10C', 'JC', 'QC', 'KC', 'AC', '7D', '8D', '9D'],
      discardCount: 4,
    });
    const r = play(s, [
      ['a', atk('7H')],
      ['b', def(0, '8H')],
      ['c', PASS],
      ['a', PASS],
    ]);
    expect(r.table).toEqual([]);
    expect(r.discardCount).toBe(6);
    expect(r.attacker).toBe('b');
    expect(r.defender).toBe('c');
    expect(r.deck).toEqual([]);
    expect(ids(r, 'a')).toEqual(['6C', '6S', '7S', '8S', '9C', '10C']);
    expect(ids(r, 'c')).toEqual(['9S', '10S', 'JS', 'QS', 'JC', 'QC']);
    expect(ids(r, 'b')).toEqual(['6D', 'KC', 'AC', '7D', '8D', '9D']);
    expect(r.events).toEqual([
      { type: 'pass', player: 'a' },
      { type: 'bito', cards: cards(['7H', '8H']) },
      { type: 'draw', counts: { a: 5, c: 2, b: 5 } },
    ]);
    const draw = r.events.find((e) => e.type === 'draw');
    expect(draw && Object.keys(draw.counts)).toEqual(['a', 'c', 'b']);
    expect(r.roundLimit).toBe(6);
    expect(r.firstRound).toBe(false);
    expect(r.version).toBe(4);
  });

  it('take with follow-up', () => {
    const s = stateFrom({
      hands: { a: ['7H', '7S', '6C'], b: ['6D'], c: ['9C'] },
      trump: 'D',
    });
    const r = play(s, [
      ['a', atk('7H')],
      ['b', TAKE],
      ['a', atk('7S')],
      ['c', PASS],
      ['a', PASS],
    ]);
    expect(ids(r, 'b')).toEqual(['6D', '7H', '7S']);
    expect(r.table).toEqual([]);
    expect(r.discardCount).toBe(0);
    expect(r.attacker).toBe('c');
    expect(r.defender).toBe('a');
    expect(r.roundLimit).toBe(1);
    expect(r.events).toContainEqual({ type: 'taken', player: 'b', cards: cards(['7H', '7S']) });
  });

  it('taken includes defense cards', () => {
    const s = stateFrom({
      hands: { a: ['7S', '6C'], b: ['6D'], c: ['9C'] },
      table: [
        ['7H', '8H'],
        ['7C', null],
      ],
      taking: true,
      passed: ['c'],
      trump: 'D',
    });
    const r = ok(applyAction(s, 'a', PASS));
    expect(r.events).toContainEqual({ type: 'taken', player: 'b', cards: cards(['7H', '8H', '7C']) });
    expect(ids(r, 'b')).toEqual(['6D', '7H', '8H', '7C']);
  });

  it('auto-close at limit', () => {
    const s = stateFrom({
      hands: { a: ['7H', '7S', '6C'], b: ['8H', '8S', 'AD'], c: ['9C'] },
      roundLimit: 2,
      trump: 'D',
    });
    const r = play(s, [
      ['a', atk('7H', '7S')],
      ['b', def(0, '8H')],
      ['b', def(1, '8S')],
    ]);
    expect(r.table).toEqual([]);
    expect(r.discardCount).toBe(4);
    expect(r.attacker).toBe('b');
    expect(r.events.map((e) => e.type)).toEqual(['defend', 'bito']);
  });

  it('defender runs out of cards', () => {
    const s = stateFrom({
      hands: { a: ['7H', '6C'], b: ['8H'], c: ['9C', 'JD'] },
      roundLimit: 1,
      trump: 'D',
    });
    const r = play(s, [
      ['a', atk('7H')],
      ['b', def(0, '8H')],
    ]);
    expect(r.out).toEqual(['b']);
    expect(r.events).toContainEqual({ type: 'player-out', player: 'b' });
    expect(r.phase).toBe('playing');
    expect(r.attacker).toBe('c');
    expect(r.defender).toBe('a');
    expect(r.roundLimit).toBe(1);
    for (const id of ids(r, 'c')) ok(applyAction(r, 'c', atk(id)));
  });

  it('fool detected', () => {
    const s = stateFrom({ hands: { a: ['7H'], b: ['8H', '6C'] }, trump: 'D' });
    const r = play(s, [
      ['a', atk('7H')],
      ['b', def(0, '8H')],
    ]);
    expect(r.phase).toBe('finished');
    expect(r.fool).toBe('b');
    expect(r.out).toEqual(['a']);
    expect(r.events.at(-1)).toEqual({ type: 'game-over', fool: 'b' });
    expect(err(applyAction(r, 'b', atk('6C')))).toBe('game-over');
  });

  it('draw game', () => {
    const s = stateFrom({ hands: { a: ['7H'], b: ['8H'] }, roundLimit: 1, trump: 'D' });
    const r = play(s, [
      ['a', atk('7H')],
      ['b', def(0, '8H')],
    ]);
    expect(r.phase).toBe('finished');
    expect(r.fool).toBeNull();
    expect(r.out).toEqual(['a', 'b']);
    expect(r.events.at(-1)).toEqual({ type: 'game-over', fool: null });
  });

  it('immutability', () => {
    const s = stateFrom({
      hands: { a: ['7H', '6C'], b: ['8H', '6D'], c: ['9S'] },
      deck: ['6S', '7S', '8S', '9C', '10C', 'JC'],
      table: [['7C', '8C']],
      passed: ['c'],
    });
    const before = structuredClone(s);
    ok(applyAction(s, 'a', atk('7H')));
    ok(applyAction(s, 'a', PASS));
    expect(s).toEqual(before);
  });
});
